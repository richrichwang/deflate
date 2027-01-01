"""A two-day pilot before any larger history pull.

    python pipeline/pilot.py plan             no network: what would be asked for, and what should come back
    python pipeline/pilot.py probe --online   metadata only: is the September snapshot still there?
    python pipeline/pilot.py run --online     download the two days, check them, write pipeline/pilot.json

The two days are September 7, 2026 (it must match the game's own audit) and
May 2, 2026 (suspected to have no usage files). Both are read from the exact
snapshots named in pipeline/snapshots.json. That file is only read.

Nothing here contacts Helium without --online. Nothing here writes to Helium,
installs anything or needs an account. Raw rows and hotspot keys stay in
.cache/. pilot.json holds totals only.

This script has been tested on made-up data only. Its first real run is the pilot.
"""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.request import urlopen
import argparse
import json
import sys
import time

import history
import overlap
import source

HERE = Path(__file__).parent
MATCH, SUSPECT = "2026-09-07", "2026-05-02"
PINS, AUDIT, REPORT = HERE / "snapshots.json", HERE / "audit.json", HERE / "pilot.json"
# pipeline/README.md records about 130 MB for the 21 frozen days, both tables together.
DOCUMENTED_MB, DOCUMENTED_DAYS = 130, 21
NEEDS_ONLINE = "This step contacts Helium's public catalog. Add --online when that has been approved."


class Stop(RuntimeError):
    """Something unexpected. The pilot stops here and nothing is worked around."""


def expected(day=MATCH, audit=AUDIT):
    """What the game's audit recorded for the matched day, and from which snapshots."""
    saved = json.loads(Path(audit).read_text())
    return saved["snapshots"], next(d for d in saved["days"] if d["day"] == day)


def plan(days=(MATCH, SUSPECT), pins=PINS, audit=AUDIT):
    """Everything that can be said without a network request."""
    named = history.load_pins(pins)
    snapshots, want = expected(days[0], audit)
    if {t: named[t]["id"] for t in history.TABLES} != snapshots:
        raise Stop("The pins and the audit name different snapshots. Nothing to compare against.")
    per_day = DOCUMENTED_MB / DOCUMENTED_DAYS
    return {"days": list(days), "snapshots": snapshots, "generation": history.generation(snapshots),
            "requests": {"probe": ["2 catalog lookups (one per table)", "2 manifest lists, at the addresses in snapshots.json",
                                   "the manifests whose date range covers either day (number not known locally)"],
                         "run": ["the same metadata", "the data files of both tables for the two days"]},
            "estimate_mb": {"data": round(len(days) * per_day, 1),
                            "basis": f"{DOCUMENTED_MB} MB documented for the {DOCUMENTED_DAYS} frozen days, both tables",
                            "metadata": "not known locally. The probe measures it."},
            "expected": {days[0]: {f: want[f] for f in overlap.FIELDS}},
            "writes": [".cache/history/ (private)", "pipeline/pilot.json (totals only)"]}


def catalog(table):
    """The table's public metadata: which snapshots the catalog still lists, and when each was made."""
    with urlopen(source.CATALOG + table.replace(".", "/tables/"), timeout=30) as response:
        return json.load(response)["metadata"]


def stamp(ms):
    return None if ms is None else datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="seconds")


def written(uri):
    """When storage says this file was last written, or None if it will not say.
    A file that was rewritten later shows the later time. So this is the latest
    moment the data became public in this form. It is not proof of when the
    data first became public."""
    try:
        return source.STORAGE.get_file_info(uri.removeprefix("s3://")).mtime
    except OSError:
        return None


def entries(table, manifest_list, days):
    """The data files one snapshot holds for these days, each with the snapshot
    that added it. Only manifests whose date range covers one of the days are
    read. The day before and the day after each are counted from those same
    manifests, at no extra cost, so "no files" can be told apart from "the
    reader looked in the wrong place". Same rules as source.index: a delete
    file, another file format or a new partition layout stops the pilot."""
    found = {day: [] for day in days}
    beside = {}
    for day in days:
        for step in (-1, 1):
            near = (date.fromisoformat(day) + timedelta(days=step)).isoformat()
            if near not in found:
                beside[near] = 0
    listing = source.get_file(manifest_list)
    manifests = list(source.reader(source.io.BytesIO(listing)))
    picked = [m for m in manifests if any(source.overlaps(m, [day]) for day in days)]
    read = len(listing)
    # A neighbouring day only has a count if a manifest that was read covers it.
    # Otherwise it was not looked at, which is not the same as having no files.
    beside = {near: n if any(source.overlaps(m, [near]) for m in picked) else None for near, n in beside.items()}
    for manifest in picked:
        body = source.get_file(manifest["manifest_path"])
        read += len(body)
        for row in source.reader(source.io.BytesIO(body)):
            if row["status"] == 2:
                continue
            data = row["data_file"]
            day = data["partition"][source.TABLES[table]].isoformat()
            if beside.get(day) is not None:
                beside[day] += 1
            if day not in found:
                continue
            if data["content"] != 0 or data["file_format"] != "PARQUET":
                raise Stop("Unexpected Iceberg delete file or non-Parquet data")
            found[day].append({"size": data["file_size_in_bytes"], "added_by": row.get("snapshot_id"), "path": data["file_path"]})
    # The first and last day any manifest says it covers. Days inside that span can still have no files.
    spans = [m["partitions"][0] for m in manifests if m.get("partitions")]
    lows = [source.as_date(p["lower_bound"]) for p in spans if p.get("lower_bound") is not None]
    highs = [source.as_date(p["upper_bound"]) for p in spans if p.get("upper_bound") is not None]
    return found, beside, {"bytes": read, "manifests_listed": len(manifests), "manifests_read": len(picked),
                           "span": [min(lows), max(highs)] if lows and highs else None}


def probe(days=(MATCH, SUSPECT), pins=PINS):
    """Metadata only. Saves nothing. Says whether the named snapshots can still
    be read, what each day holds, and whether publication times can be recovered.

    If Helium's current snapshot is a different one, its file counts for the
    same days are listed beside the pinned ones. That is a comparison only.
    The pilot never reads data from it."""
    named, out, started = history.load_pins(pins), {"days": list(days), "tables": {}, "metadata_bytes": 0}, time.monotonic()
    for table in history.TABLES:
        info = out["tables"][table] = {"pinned": named[table]["id"]}
        made, lists = {}, {}
        try:
            meta = catalog(table)
            made = {str(s["snapshot-id"]): s.get("timestamp-ms") for s in meta.get("snapshots", [])}
            lists = {str(s["snapshot-id"]): s.get("manifest-list") for s in meta.get("snapshots", [])}
            info.update(current=str(meta.get("current-snapshot-id")), snapshots_listed=len(made),
                        oldest_listed=stamp(min((t for t in made.values() if t is not None), default=None)),
                        newest_listed=stamp(max((t for t in made.values() if t is not None), default=None)),
                        pinned_listed=named[table]["id"] in made, pinned_made=stamp(made.get(named[table]["id"])),
                        format_version=meta.get("format-version"), partition_specs=len(meta.get("partition-specs", [])) or None)
        except OSError as problem:
            info.update(catalog=f"could not be read ({type(problem).__name__})")
        try:
            found, beside, cost = entries(table, named[table]["manifest_list"], days)
        except OSError as problem:
            info.update(readable=False, status=f"EXPIRED OR UNREACHABLE ({type(problem).__name__})")
            continue
        except ValueError as problem:
            raise Stop(str(problem)) from problem
        out["metadata_bytes"] += cost["bytes"]
        info.update(readable=True, manifests_listed=cost["manifests_listed"], manifests_read=cost["manifests_read"],
                    table_span=cost["span"],
                    days={}, days_beside={day: {"files": n} if n is not None else "not in the manifests read" for day, n in sorted(beside.items())})
        for day, files in found.items():
            adders = sorted({str(f["added_by"]) for f in files if f["added_by"] is not None})
            times = [made.get(a) for a in adders]
            wrote = [written(f["path"]) for f in files]
            end = datetime.fromisoformat(day).replace(tzinfo=timezone.utc) + timedelta(days=1)
            last = max(wrote) if wrote and all(w is not None for w in wrote) else None
            info["days"][day] = {"files": len(files), "bytes": sum(f["size"] for f in files),
                                 # A file became public when the snapshot that added it was made.
                                 "added_by_snapshots": len(adders),
                                 "published": stamp(max(times)) if files and adders and all(t is not None for t in times) else None,
                                 # A weaker stand-in: when storage says the file was last written.
                                 "file_written": last.isoformat(timespec="seconds") if last else None,
                                 "file_written_hours_after_day_end": round((last - end).total_seconds() / 3600, 1) if last else None}
        current = info.get("current")
        if current and current != named[table]["id"] and lists.get(current):
            try:
                now, _, cost = entries(table, lists[current], days)
                out["metadata_bytes"] += cost["bytes"]
                info["current_snapshot_for_comparison_only"] = {
                    day: {"files": len(files), "bytes": sum(f["size"] for f in files)} for day, files in now.items()}
            except (OSError, ValueError) as problem:
                info["current_snapshot_for_comparison_only"] = f"could not be read ({type(problem).__name__})"
    out["seconds"] = round(time.monotonic() - started, 1)
    tables = out["tables"].values()
    out["readable"] = all(t.get("readable") for t in tables)
    out["data_bytes"] = sum(d["bytes"] for t in tables for d in t.get("days", {}).values())
    out["publication_times_known"] = out["readable"] and all(
        d["published"] for t in tables for d in t["days"].values() if d["files"])
    return out


def lateness(rows, day):
    """How long after the day ended the kept reports reached Helium. Counts only."""
    end = datetime.fromisoformat(day).replace(tzinfo=timezone.utc) + timedelta(days=1)
    hours = [(r["received"] - end).total_seconds() / 3600 for r in rows if r.get("received") is not None]
    return {"reports": len(hours), "within_a_day": sum(h <= 24 for h in hours), "one_to_three_days": sum(24 < h <= 72 for h in hours),
            "later": sum(h > 72 for h in hours), "latest_hours": round(max(hours), 1) if hours else None}


def classify(day, result):
    """Which side of a day is missing: usage, rewards, both or neither."""
    if any(d["day"] == day for d in result["days"]):
        return {"missing": "neither", "usage_kept": True, "reason": None, "no_files_at_source": []}
    part = next((p for p in result["partial"] if p["day"] == day), None)
    covered = part["coverage"] if part else {"usage": False, "rewards": False}
    missing = "both" if not any(covered.values()) else "rewards" if covered["usage"] else "usage"
    reason = result["skipped"].get(day) or ""
    return {"missing": missing, "usage_kept": covered["usage"], "reason": reason,
            # No files in the snapshot at all is different from files that failed a check.
            "no_files_at_source": [side for side in history.SIDES if f"has no {side} files" in reason]}


def run(days=(MATCH, SUSPECT), pins=PINS, audit=AUDIT, report=REPORT):
    named, started = history.load_pins(pins), time.monotonic()
    snapshots, want = expected(days[0], audit)
    built, asked = {}, {}
    for day in days:
        one = date.fromisoformat(day)
        asked[day] = {}
        # Read from the named snapshots only. If they are gone this raises, and the pilot stops.
        built[day] = history.run(one, one, named=named, save=False, measure=asked[day])
    folder = history.OUT / built[days[0]]["generation"]
    proof, rows = history.evidence(date.fromisoformat(min(days)), date.fromisoformat(max(days)), folder.name)
    matched = built[days[0]]
    compared = overlap.compare({**matched, "skipped": matched["skipped"]}, {"snapshots": snapshots, "days": [want]})
    out = {"pilot": "two days", "days": list(days), "snapshots": snapshots, "generation": folder.name,
           "match": {"day": days[0], "state": proof["days"][days[0]]["state"], "same_snapshots": compared["same_snapshots"],
                     "fields_compared": list(overlap.FIELDS) if compared["shared"] else [], "differences": compared["differences"],
                     "lateness": lateness(rows.get(days[0], []), days[0])},
           "suspect": {"day": days[1], **classify(days[1], built[days[1]]),
                       "totals": next((d for d in built[days[1]]["days"] + built[days[1]]["partial"] if d["day"] == days[1]), None),
                       "lateness": lateness(rows.get(days[1], []), days[1])},
           "measured": {"seconds": round(time.monotonic() - started, 1),
                        "downloaded_bytes": sum(a["download_bytes"] for a in asked.values()),
                        "files": sum(a["files"] for a in asked.values()),
                        "disk_bytes": sum(p.stat().st_size for p in folder.glob("*.parquet"))}}
    ok = compared["same_snapshots"] and compared["shared"] == [days[0]] and not compared["differences"]
    out["verdict"] = "the matched day reproduces the audit exactly" if ok else "STOP: the matched day does not reproduce the audit"
    tmp = Path(report).with_suffix(".tmp")
    tmp.write_text(json.dumps(out, indent=2, default=str) + "\n")
    tmp.replace(report)
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["plan", "probe", "run"])
    parser.add_argument("--online", action="store_true", help="Allow requests to Helium's public catalog and storage.")
    args = parser.parse_args(argv)
    try:
        if args.step == "plan":
            result = plan()
        elif not args.online:
            sys.exit(NEEDS_ONLINE)
        else:
            result = probe() if args.step == "probe" else run()
    except (Stop, history.Busy, RuntimeError, ValueError) as problem:
        sys.exit(f"The pilot stopped: {problem}")
    print(json.dumps(result, indent=2, default=str))
    if args.step == "run" and result["verdict"].startswith("STOP"):
        sys.exit(1)


if __name__ == "__main__":
    main()
