"""Build a longer daily history, one row per hotspot per day.

The game uses 21 frozen days. This reads any range, May to September 2026 by
default, so you can see what hotspots did before and after a big change.
Finished days are saved, so if it stops you can run the same command again.

Three rules keep the saved days trustworthy:

1. A saved day is only used again when manifest.json (kept next to the saved
   files) says it is valid and the file still matches the checksum written there.
2. Days built from different Helium snapshots live in different folders
   ("generations") and are never mixed. A refresh starts or extends a new
   generation. The earlier ones stay on disk exactly as they were.
3. Only one build may write to the cache at a time, even from two terminals.
"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import median
from threading import Lock
import argparse
import hashlib
import io
import json
import os
import sys
import time

try:
    import fcntl                     # macOS and Linux
except ImportError:                  # pragma: no cover
    fcntl = None

import pyarrow as pa
import pyarrow.parquet as pq

import authorize
import source
from ingest import REWARDS, SCHEMA, USAGE, combine, reduce_rewards, reduce_usage, source_rows

OUT = source.CACHE / "history"
SUMMARY = Path(__file__).with_name("history.json")
USAGE_TABLE, REWARD_TABLE = "hotspots.usage_stats", "rewards.data_transfer"
TABLES = (USAGE_TABLE, REWARD_TABLE)
SIDES = ("usage", "rewards")
# Helium's catalog starts daily usage in December 2025. Payouts before
# January 29, 2025 are in a different token, so this reader never mixes them.
FIRST_USAGE = date(2025, 12, 1)
VERSION = 3      # Raise this if the manifest or the saved files change shape.
LOCK = Lock()    # Four downloads run at once. Only one may write the manifest at a time.
# The game's columns, plus two things a later study needs to know what could
# have been seen on a given morning:
#   received  when the kept usage report reached Helium. This is NOT when it
#             became public. Publication can only be later.
#   reports   every usage report for that hotspot and day, oldest first, saved
#             before the "latest one wins" rule throws the others away.
STAMP = pa.timestamp("us", tz="UTC")
DAY_SCHEMA = SCHEMA.append(pa.field("received", STAMP)).append(
    pa.field("reports", pa.list_(pa.struct([("received", STAMP), ("bytes", pa.int64())]))))


# The reserved evaluation block (research/protocol.json). Its days are only
# ever copied as sealed files by seal.py. Nothing here builds, reads or
# summarises them until the final evaluation is authorised.
RESERVED = (date(2026, 10, 5), date(2026, 12, 20))


def keep_out_of_reserved(days, authorization=None):
    """Raise if any of these days is reserved, unless `authorization` is a real
    grant from pipeline/authorize.py. Until the second review (2026-12-30) this
    took a plain True/False, which anything could pass."""
    inside = [d for d in days if RESERVED[0].isoformat() <= d <= RESERVED[1].isoformat()]
    if inside and authorization is None:
        raise ValueError(f"{inside[0]} to {inside[-1]} is inside the reserved evaluation block ({RESERVED[0]} to "
                         f"{RESERVED[1]}). Those days stay sealed until the final evaluation is authorised. "
                         f"End at {RESERVED[0] - timedelta(days=1)}, or use seal.py to copy them unopened.")
    if inside:
        authorize.require(authorization)


class Busy(RuntimeError):
    """Another process is building in this cache right now."""


def day_range(start, end, today=None):
    today = today or datetime.now(timezone.utc).date()
    if start > end:
        raise ValueError("The start date is after the end date.")
    if start < FIRST_USAGE:
        raise ValueError("Daily usage starts in December 2025. Pick a later start date.")
    if end >= today:
        raise ValueError("The last day must be finished. Pick yesterday or earlier.")
    return [(start + timedelta(days=i)).isoformat() for i in range((end - start).days + 1)]


def generation(ids):
    """The folder name for one pair of Helium snapshots."""
    parts = [str(ids[table]) for table in TABLES]
    if not all(part.isalnum() for part in parts):
        raise ValueError("Unexpected snapshot ID")
    return "u{}-r{}".format(*parts)


def empty_manifest():
    return {"version": VERSION, "current": None, "generations": {}}


def load_manifest():
    """Read the notes about the saved days. If they are missing, damaged or in
    another format, start empty. Then no saved file is trusted."""
    try:
        manifest = json.loads((OUT / "manifest.json").read_text())
        stores = manifest["generations"]
        if manifest["version"] != VERSION or not isinstance(stores, dict):
            return empty_manifest()
        for name, store in stores.items():
            pin = store["pin"]
            if not isinstance(store["days"], dict) or name != generation({t: pin[t]["id"] for t in TABLES}) \
                    or not all(pin[t]["manifest_list"] for t in TABLES):
                return empty_manifest()
        if manifest["current"] is None or manifest["current"] in stores:
            return manifest
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    return empty_manifest()


def save_manifest(manifest):
    """Write a full new copy, then swap it in. A crash leaves the old copy whole."""
    tmp = OUT / "manifest.tmp"
    tmp.write_text(json.dumps(manifest, indent=2) + "\n")
    tmp.replace(OUT / "manifest.json")


def record(manifest, notes, day, entry):
    """Note what happened to one day. One thread at a time, so no note is lost."""
    with LOCK:
        notes[day] = entry
        save_manifest(manifest)


def fingerprint(path):
    """Size and SHA-256 checksum. If one byte of the file changes, this changes."""
    data = path.read_bytes()
    return {"size": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def reusable(day, notes, folder):
    """A saved day counts only if its note says valid and the file in this
    generation's folder is still the exact one that was checked."""
    entry = notes.get(day)
    try:
        return bool(entry and entry["state"] == "valid" and entry["file"]
                    and fingerprint(OUT / folder / f"{day}.parquet") == entry["file"])
    except (OSError, KeyError, TypeError, AttributeError):
        return False


def source_mark(files, day):
    """One short code for the exact source files behind a day.

    Helium never edits a data file in place: a corrected day gets new files.
    So the same list of names and sizes means the same data, whichever
    snapshot lists it."""
    listing = [[table, sorted([path, size] for path, size in files[table][day])] for table in TABLES]
    return hashlib.sha256(json.dumps(listing).encode()).hexdigest()


@contextmanager
def cache_lock(wait=0):
    """Let one build at a time write to this cache, across processes.

    The operating system holds the lock and drops it the moment the process
    ends, however it ends. So the lock FILE proves nothing: it is still there
    after a crash, and a new run simply takes the lock. Only a live process
    holding it keeps others out. The text inside is a note for the message.
    """
    if fcntl is None:      # pragma: no cover
        raise RuntimeError("The cache lock needs macOS or Linux.")
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / ".lock", "a+") as handle:
        deadline = time.monotonic() + wait
        while True:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() >= deadline:
                    handle.seek(0)
                    note = handle.read().strip()
                    raise Busy("Another history build is using this cache" + (f" ({note})" if note else "")
                               + ". Nothing was changed. Run again when it has finished, or add --wait SECONDS.")
                time.sleep(0.1)
        handle.seek(0)
        handle.truncate()
        handle.write(f"process {os.getpid()}, started {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC")
        handle.flush()
        yield      # Leaving this block closes the file, which releases the lock.


def clear_leftovers():
    """Remove half-written files from a run that died. Safe because we hold the
    lock: nobody else can be in the middle of writing one."""
    for tmp in [*OUT.rglob("*.tmp"), SUMMARY.with_suffix(".tmp")]:
        tmp.unlink(missing_ok=True)


def problems(entry):
    """Why a day is not complete, in one line. Empty when both tables were checked."""
    return "; ".join(dict.fromkeys(entry[s]["reason"] for s in SIDES if not entry[s]["ok"]))


def read_side(day, side, files, columns, reduce):
    """Download and check one table for one day. Returns (values, None) or (None, reason).

    Reasons go into the public summary, so they are fixed phrases. An error's
    own text can hold a folder path, so only ingest.py's checks are quoted.
    """
    if not files:
        return None, f"the pinned snapshot has no {side} files for this day"
    try:
        parts = (io.BytesIO(source.get_file(*f)) for f in files)
        return reduce(source_rows(parts, columns, day)), None
    except (ValueError, OSError) as problem:
        if type(problem) is ValueError:
            return None, f"{side} files failed a check: {problem}"
        return None, f"{side} files could not be read ({type(problem).__name__})"


def usage_reports(rows):
    """The latest report per hotspot (ingest.py's rule), when it reached
    Helium, and every report that was sent. The full list is taken first, so
    a corrected report never erases the one it replaced."""
    rows = list(rows)
    amounts, _ = reduce_usage(rows)          # also refuses two amounts at one timestamp, in any row order
    seen = {}
    for key, _, _, received, amount in rows:
        seen.setdefault(key, {})[received] = amount      # the same report listed twice is one report
    reports = {key: [{"received": when, "bytes": versions[when]} for when in sorted(versions)] for key, versions in seen.items()}
    return amounts, {key: versions[-1]["received"] for key, versions in reports.items()}, reports


def publish(folder, day, rows=None, data=None):
    """Save one day under a temporary name, then rename it, so the real name
    only ever points at a complete file. Returns the file's size and checksum.
    `data` copies an already checked file byte for byte."""
    tmp = OUT / folder / f"{day}.tmp"
    try:
        if data is None:
            pq.write_table(pa.Table.from_pylist(rows, schema=DAY_SCHEMA), tmp, compression="zstd")
        else:
            tmp.write_bytes(data)
        saved = fingerprint(tmp)
        tmp.replace(OUT / folder / f"{day}.parquet")
        return saved
    finally:
        tmp.unlink(missing_ok=True)


def summarize(day, rows, usage=True, rewards=True):
    """Totals only. No hotspot keys, so this part is safe to commit.

    If one table could not be checked, its totals are None. That means unknown.
    It never means zero, and it says nothing about what the hotspots did.
    """
    used = [r["bytes"] for r in rows if r["bytes"] is not None]
    paid = [r for r in rows if r["bones"] is not None]
    both = [r for r in paid if r["bytes"] is not None]
    sent = [r.get("reports") or [] for r in rows if r["bytes"] is not None]
    totals = {"day": day, "reported": len(used), "with_traffic": sum(b > 0 for b in used),
              "rewarded": len(paid), "total_bytes": sum(used),
              "total_bones": sum(r["bones"] for r in paid),
              "median_price_raw": median(r["price_raw"] for r in paid) if paid else None,
              # The same counts as pipeline/audit.json, so the two can be compared field by field.
              "recorded_zero": sum(b == 0 for b in used),
              "duplicate_reports": sum(max(0, len(v) - 1) for v in sent),
              "revised_reports": sum(len({x["bytes"] for x in v}) > 1 for v in sent),
              "total_rewardable_bytes": sum(r["rewardable_bytes"] for r in paid),
              "both": len(both), "usage_only": len(used) - len(both), "rewards_only": len(paid) - len(both),
              "different_byte_counts": sum(r["bytes"] != r["rewardable_bytes"] for r in both)}
    joined = ["both", "usage_only", "rewards_only", "different_byte_counts"]
    unknown = ([] if usage else ["reported", "with_traffic", "total_bytes", "recorded_zero", "duplicate_reports",
                                 "revised_reports", *joined]) + \
              ([] if rewards else ["rewarded", "total_bones", "median_price_raw", "total_rewardable_bytes", *joined])
    return {**totals, **dict.fromkeys(unknown)}


WHY = {"new": "not saved yet", "changed": "changed at the source", "damaged": "the saved file no longer matches its checksum",
       "pending": "an earlier run stopped before finishing it", "invalid": "it failed a check last time"}


def load_pins(path):
    """Read a pair of snapshot pins, such as pipeline/snapshots.json. Read only."""
    pins = json.loads(Path(path).read_text())
    if set(pins) != set(TABLES) or any(set(pins[t]) != {"id", "manifest_list"} for t in TABLES):
        raise ValueError("A pin file names one snapshot ID and manifest list for each of the two tables.")
    return pins


def survey(days, manifest, refresh=False, named=None):
    """Work out what a run would do. Reads the catalog if it must. Writes nothing.

    `named` is an exact pair of snapshots to read, for example the pair the
    game was built from. Helium is then never asked for its current ones, and
    the generation a plain run reads next time is left as it was."""
    if named and refresh:
        raise ValueError("Use named pins or --refresh, not both.")
    current = manifest["generations"].get(manifest["current"])
    # Every day in one result must come from the same pair of snapshots. The
    # pair is pinned on the first build and only replaced by --refresh.
    saved_pin = named or (None if refresh or not current else current["pin"])
    if not saved_pin:
        print("Asking Helium for its current snapshots ...", flush=True)
    pin = saved_pin or {t: source.snapshot(t) for t in TABLES}
    ids = {t: pin[t]["id"] for t in TABLES}
    folder = generation(ids)
    notes = manifest["generations"].get(folder, {}).get("days", {})
    reuse = [d for d in days if reusable(d, notes, folder)]
    todo = [d for d in days if d not in set(reuse)]
    plan = {"generation": folder, "snapshots": ids, "pin": pin, "named": bool(named),
            "previous": manifest["current"],
            "known": folder in manifest["generations"], "reuse": reuse, "carry": {}, "download": {},
            "gaps": {}, "marks": {}, "files": {}, "bytes": 0, "copied": 0}
    if not todo:
        return plan
    try:
        for table in TABLES:
            print(f"Looking up {table} ...", flush=True)
            plan["files"][table] = source.index(table, pin[table], todo, allow_missing=True)
    except OSError as problem:
        if not saved_pin:
            raise
        if named:
            raise RuntimeError("EXPIRED OR UNREACHABLE: the named snapshot could not be read. Nothing was "
                               "changed. Check your connection. If it still fails, Helium has removed that "
                               "snapshot, and reading a different one is a separate decision.") from problem
        raise RuntimeError("The pinned snapshot could not be read. Check your connection. If "
                           "Helium has removed it, run again with --refresh to pin the "
                           "current data and rebuild these days.") from problem
    others = {name: store["days"] for name, store in sorted(manifest["generations"].items()) if name != folder}
    for day in todo:
        mark = plan["marks"][day] = source_mark(plan["files"], day)
        missing = [side for side, table in zip(SIDES, TABLES) if not plan["files"][table][day]]
        if missing:
            plan["gaps"][day] = missing
        # The same source files were already checked under another snapshot:
        # copy that day instead of downloading it again.
        donor = next((name for name, old in others.items()
                      if isinstance(old.get(day), dict) and old[day].get("sources") == mark and reusable(day, old, name)), None)
        if donor:
            plan["carry"][day] = donor
            plan["copied"] += others[donor][day]["file"]["size"]
            continue
        note = notes.get(day) if isinstance(notes.get(day), dict) else None
        seen_before = any(isinstance(old.get(day), dict) and old[day].get("state") == "valid" for old in others.values())
        plan["download"][day] = ("damaged" if note and note.get("state") == "valid" else note["state"] if note and note.get("state") in WHY
                                 else "changed" if seen_before else "new")
        plan["bytes"] += sum(size for table in TABLES for _, size in plan["files"][table][day])
    return plan


def describe(days, plan):
    """Say what the plan is before anything is downloaded."""
    print(f"{len(days)} days asked for, {len(plan['reuse'])} already saved.", flush=True)
    moved = plan["previous"] and plan["previous"] != plan["generation"]
    print(f"Snapshot generation {plan['generation']}" + (" (already in the cache)." if plan["known"] else " (new).")
          + (f" Generation {plan['previous']} stays on disk untouched." if moved else ""), flush=True)
    if plan["carry"]:
        print(f"Copy {len(plan['carry'])} days from an earlier generation: their source files are unchanged "
              f"(about {plan['copied'] / 1e6:,.1f} MB on disk).", flush=True)
    if plan["download"]:
        reasons = {}
        for why in plan["download"].values():
            reasons[why] = reasons.get(why, 0) + 1
        print(f"To download: about {plan['bytes'] / 1e6:,.0f} MB for {len(plan['download'])} days ("
              + "; ".join(f"{n} {WHY[why]}" for why, n in reasons.items()) + ").", flush=True)
    for day, sides in plan["gaps"].items():
        print(f"Gap at the source: {day} has no {' or '.join(sides)} files in this snapshot.", flush=True)
    if not plan["carry"] and not plan["download"]:
        print("Nothing to download.", flush=True)


def run(start, end, dry_run=False, refresh=False, wait=0, named=None, save=True, measure=None, authorization=None):
    """`measure`, if given, is a dict this run fills with what it asked the
    source for. Those numbers describe one run, so they stay out of the result."""
    days = day_range(start, end)
    if not dry_run:         # a dry run lists files and sizes only, and opens nothing
        keep_out_of_reserved(days, authorization)
    if dry_run:
        # Read-only: no lock file, no folder, nothing created or changed on disk.
        describe(days, survey(days, load_manifest(), refresh, named))
        return None
    with cache_lock(wait):
        clear_leftovers()
        manifest = load_manifest()      # Read only now, with the lock held, so it cannot be stale.
        plan = survey(days, manifest, refresh, named)
        describe(days, plan)
        if measure is not None:
            measure.update(download_bytes=plan["bytes"], downloaded_days=len(plan["download"]), reused_days=len(plan["reuse"]),
                           files=sum(len(plan["files"][t][d]) for t in plan["files"] for d in plan["files"][t]))
        return build(days, manifest, plan, save)


def build(days, manifest, plan, save=True):
    folder, ids, files = plan["generation"], plan["snapshots"], plan["files"]
    todo = [d for d in days if d in plan["carry"] or d in plan["download"]]
    store = manifest["generations"].setdefault(folder, {"pin": plan["pin"], "days": {}})
    notes = store["days"]
    adopt = not plan.get("named")       # a named side build never becomes the generation plain runs read
    if todo or (adopt and manifest["current"] != folder):
        # Before any download, mark these days as not finished. If this run
        # stops halfway, the next one will not mistake an old file for a good one.
        (OUT / folder).mkdir(parents=True, exist_ok=True)
        with LOCK:
            if adopt:
                manifest["current"] = folder
            notes.update({d: {"state": "pending", "sources": plan["marks"][d]} for d in todo})
            save_manifest(manifest)

    if todo:
        def work(day):
            donor = plan["carry"].get(day)
            if donor:
                old = manifest["generations"][donor]["days"][day]
                data = (OUT / donor / f"{day}.parquet").read_bytes()
                # Checked again at the moment of copying, in case it changed since the survey.
                if {"size": len(data), "sha256": hashlib.sha256(data).hexdigest()} == old["file"]:
                    record(manifest, notes, day, {**old, "file": publish(folder, day, data=data), "carried_from": donor})
                    return day
            usage, no_usage = read_side(day, "usage", files[USAGE_TABLE][day], USAGE, usage_reports)
            rewards, no_rewards = read_side(day, "rewards", files[REWARD_TABLE][day], REWARDS,
                                            reduce_rewards)
            why, saved = {"usage": no_usage, "rewards": no_rewards}, None
            if usage is not None or rewards is not None:
                # A table that could not be checked leaves its columns empty (null).
                amounts, arrived, reports = usage or ({}, {}, {})
                try:
                    rows = combine(day, amounts, rewards or {})
                    saved = publish(folder, day, [{**row, "received": arrived.get(row["key"]),
                                                   "reports": reports.get(row["key"])} for row in rows])
                except OSError as problem:
                    cause = f"this day's file could not be saved ({type(problem).__name__})"
                    why = {side: reason or cause for side, reason in why.items()}
            # The file is already in place, so "valid" can never point at nothing.
            record(manifest, notes, day, {
                "state": "invalid" if any(why.values()) else "valid", "sources": plan["marks"][day],
                **{side: {"ok": not reason, "reason": reason} for side, reason in why.items()},
                "file": saved})
            return day

        with ThreadPoolExecutor(4) as pool:
            for n, day in enumerate(pool.map(work, todo), 1):
                problem = problems(notes[day])
                print(f"[{n}/{len(todo)}] {day} {'SKIPPED: ' + problem if problem else 'ok'}", flush=True)

    result = {"source": "Helium Mobile", "timezone": "UTC", "start": days[0], "end": days[-1],
              "snapshots": ids, "generation": folder, "carried": sorted(d for d in days if notes[d].get("carried_from")),
              "skipped": {}, "partial": [], "days": []}
    for day in days:
        entry = notes[day]
        if entry["state"] == "valid":
            result["days"].append(summarize(day, pq.read_table(OUT / folder / f"{day}.parquet").to_pylist()))
            continue
        # Not complete. Say why, and keep whichever half was checked.
        result["skipped"][day] = problems(entry)
        covered = {side: entry[side]["ok"] for side in SIDES}
        if any(covered.values()):
            rows = pq.read_table(OUT / folder / f"{day}.parquet").to_pylist()
            result["partial"].append({**summarize(day, rows, **covered), "coverage": covered})
    if save:
        # Same safe swap as the saved days: a crash never leaves half a summary.
        tmp = SUMMARY.with_suffix(".tmp")
        tmp.write_text(json.dumps(result, indent=2) + "\n")
        tmp.replace(SUMMARY)
    print(f"Saved {len(result['days'])} complete days and {len(result['partial'])} partial. "
          f"Skipped {len(result['skipped'])}." + (" Totals are in pipeline/history.json." if save else ""))
    return result


def evidence(start, end, generation_name=None, authorization=None):
    """Rows for a study, with proof of where each day came from.

    The generation must be named. Nothing here falls back to another
    generation, so one result can never quietly blend two versions of Helium's
    data. Each day is 'complete', 'usage only', 'rewards only' or 'missing'.
    A missing day has no rows. That means unknown. It never means zero.

    This loads every day at once. For more than a few weeks use
    evidence_days(), which hands the same days over one at a time."""
    proof, stream = evidence_days(start, end, generation_name, authorization)
    return proof, {day: rows for day, rows in stream if proof["days"][day]["state"] != "missing"}


def evidence_days(start, end, generation_name=None, authorization=None):
    """The same as evidence(), one day at a time: (proof, days), where days
    yields (day, rows) in date order and a missing day yields no rows. Every
    file's checksum is verified before the first day is handed over. Only one
    day's rows are in memory at once."""
    days = day_range(start, end)
    keep_out_of_reserved(days, authorization)
    manifest = load_manifest()
    saved = ", ".join(sorted(manifest["generations"])) or "none yet"
    if not generation_name:
        raise ValueError(f"Say which snapshot generation to read. Saved: {saved}.")
    store = manifest["generations"].get(generation_name)
    if store is None:
        raise ValueError(f"No generation called {generation_name}. Saved: {saved}.")
    proof = {"generation": generation_name, "snapshots": {t: store["pin"][t]["id"] for t in TABLES},
             "manifest_version": VERSION, "days": {}}
    for day in days:
        entry = store["days"].get(day)
        entry = entry if isinstance(entry, dict) else {}
        state = "missing"
        try:
            if entry.get("file") and fingerprint(OUT / generation_name / f"{day}.parquet") == entry["file"]:
                sides = [side for side in SIDES if entry[side]["ok"]]
                state = "complete" if entry["state"] == "valid" else f"{sides[0]} only" if sides else "missing"
        except (OSError, KeyError, TypeError, IndexError):
            state = "missing"
        proof["days"][day] = {"state": state, "sha256": entry["file"]["sha256"] if state != "missing" else None,
                              "carried_from": entry.get("carried_from") if state != "missing" else None}

    def one_at_a_time():
        for day in days:
            known = proof["days"][day]["state"] != "missing"
            yield day, pq.read_table(OUT / generation_name / f"{day}.parquet").to_pylist() if known else []
    return proof, one_at_a_time()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=date.fromisoformat, default=date(2026, 5, 1))
    parser.add_argument("--end", type=date.fromisoformat, default=date(2026, 9, 30))
    parser.add_argument("--dry-run", action="store_true",
                        help="Show what would be reused, copied and downloaded, then stop. Changes nothing.")
    parser.add_argument("--refresh", action="store_true",
                        help="Pin Helium's current snapshots. Days whose source files are unchanged are "
                             "kept. The earlier generation stays on disk.")
    parser.add_argument("--wait", type=float, default=0, metavar="SECONDS",
                        help="If another build holds the cache, wait this long instead of stopping.")
    parser.add_argument("--pins", type=Path, metavar="FILE",
                        help="Read exactly the snapshots named in this file (for example pipeline/snapshots.json) "
                             "instead of Helium's current ones. The file is only read.")
    args = parser.parse_args()
    try:
        run(args.start, args.end, args.dry_run, args.refresh, args.wait, load_pins(args.pins) if args.pins else None)
    except Busy as busy:
        sys.exit(str(busy))
    except (RuntimeError, ValueError) as problem:
        sys.exit(str(problem))
