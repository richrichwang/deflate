"""Decode the sealed reserved days into one private panel. Once, under an authorization.

    python pipeline/decode.py --spec SHA --phrase "..." --reservation research/receipts/SHA.jsonl

October 5 to December 20, 2026 sits in .cache/sealed/ as Helium's own files,
unopened (seal.py). This is the only step that opens them. It has been built
and tested on INVENTED sealed files in temporary folders only
(pipeline/test_decode.py, research/rehearsal.js). It has never been run on the
real block: nothing is approved, so the command above stops at its first check.

THE ORDER OF EVENTS

  1. An Authorization from authorize.grant(). A True, a 1 or a "yes" opens
     nothing, and neither does a grant made on a copy of the project.
  2. Where things are. The sealed folder is the one in this project's cache,
     the ledger is the one beside it, and the run record is one the JavaScript
     side reserved for this same specification (research/confirm.js reserve)
     and has not used yet.
  3. The project still builds the approved specification, now.
  4. The ledger. Its checksum must be the receipt the APPROVED specification
     pins, and its snapshots and generation must be the approved ones.
  5. EVERY sealed file is checked against the ledger: nothing missing, nothing
     changed, nothing extra. Only bytes are read. No row has been read yet,
     and a refusal up to here uses nothing up.
  6. The decode is claimed: the authorization is spent and a decode record is
     created next to the run record, so that creating it twice fails. From here
     on a failure is not repeated. It takes a new approved retry of the run.
  7. Each file is read again, its bytes are checked again, and those same
     bytes are parsed. Rows go through the functions the development path
     uses (history.py, ingest.py), then through panel.py, which samples and
     names the sites and writes the panel inside .cache/.

WHAT THE PANEL RECORDS (provenance.custody, contract signal-custody-1): the
specification and the run record it was decoded under, the checksum of the
ledger file as read, every sealed file with the size and checksum of the bytes
that were parsed, the fingerprint of the salt (never the salt), and the
checksum of every Python file that touched the rows. research/evaluate.js
recomputes the receipt from that list and refuses a panel whose list, contents
or decoder differ. The contract is set out there, under "source custody".
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import argparse
import hashlib
import io
import json
import os
import platform
import re
import sys
import tempfile

import pyarrow as pa
import pyarrow.parquet as pq

import authorize
import history
import panel
import seal
import source

VERSION = 1
CONTRACT = "signal-custody-1"
# Every Python file between a sealed file and a panel row, in the order research/evaluate.js lists them.
# Their checksums go into the panel, and the specification checksum binds the same files.
TRANSFORMATIONS = ("source.py", "ingest.py", "history.py", "panel.py", "authorize.py", "seal.py", "decode.py")
LOOKBACK = 57        # days of saved history before the block: a decision on October 5 looks back to August 9
SEALED = "The reserved days stay sealed: "


class Refused(authorize.Closed):
    """The sealed days stay sealed, and this says why."""


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def sync_folder(folder):
    fd = os.open(folder, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


# ------------------------------------------------------------ the same rows as the development path

def checked(side, day, bodies, columns, reduce):
    """One table for one day, from files already in memory. The checks and the
    fixed reasons are history.read_side()'s: that function fetches its files
    from the network, so it cannot be handed sealed bytes."""
    if not bodies:
        return None, f"the pinned snapshot has no {side} files for this day"
    try:
        return reduce(history.source_rows((io.BytesIO(body) for body in bodies), columns, day)), None
    except (ValueError, OSError) as problem:
        if type(problem) is ValueError:
            return None, f"{side} files failed a check: {problem}"
        return None, f"{side} files could not be read ({type(problem).__name__})"


def day_rows(day, usage_bodies, reward_bodies):
    """One day's rows from its raw files, by the development path's own
    functions: ingest.source_rows, history.usage_reports, ingest.reduce_rewards
    and ingest.combine. Returns (rows, why), where `why` gives each table's
    reason for being unknown, or None. A table that could not be checked
    leaves its columns empty. That means unknown. It never means zero."""
    usage, no_usage = checked("usage", day, usage_bodies, history.USAGE, history.usage_reports)
    rewards, no_rewards = checked("rewards", day, reward_bodies, history.REWARDS, history.reduce_rewards)
    amounts, arrived, reports = usage or ({}, {}, {})
    rows = history.combine(day, amounts, rewards or {}) if usage is not None or rewards is not None else []
    return ([{**row, "received": arrived.get(row["key"]), "reports": reports.get(row["key"])} for row in rows],
            {"usage": no_usage, "rewards": no_rewards})


def state_of(why):
    """The four words history.evidence_days() uses for a day."""
    known = [side for side in history.SIDES if not why[side]]
    return "complete" if len(known) == len(history.SIDES) else f"{known[0]} only" if known else "missing"


def save_day(path, rows):
    """As history.publish() saves a day: the same schema, so a value has the same type on both paths."""
    pq.write_table(pa.Table.from_pylist(rows, schema=history.DAY_SCHEMA), path, compression="zstd")


def load_day(path):
    return pq.read_table(path).to_pylist()


# ------------------------------------------------------------ custody

def reservation_of(record, spec):
    """The first entry of a run record that research/confirm.js reserved for this specification and has not used."""
    name = record.name
    if not (name == f"{spec}.jsonl" or re.fullmatch(re.escape(spec) + r"\.retry(-\d+)?\.jsonl", name)):
        raise Refused(SEALED + "that run record is not a reservation of the approved specification.")
    try:
        lines = [line for line in record.read_text().split("\n") if line]
        head = json.loads(lines[0])
    except (OSError, ValueError, IndexError):
        raise Refused(SEALED + "that run record is not a reservation of the approved specification (it could not be read).") from None
    if not isinstance(head, dict) or head.get("type") != "started" or head.get("spec") != spec or head.get("previous") is not None \
            or not re.fullmatch(r"[0-9a-f]{64}", str(head.get("hash") or "")):
        raise Refused(SEALED + "that run record is not a reservation of the approved specification.")
    if len(lines) != 1:
        raise Refused(SEALED + "that run record has already been used by a run. A decode needs a fresh reservation.")
    return head


def read_ledger(path, first, last):
    """The ledger's bytes exactly as read, and its contents after a check of their shape."""
    try:
        data = path.read_bytes()
    except OSError:
        raise Refused(SEALED + "the ledger could not be read.") from None
    try:
        ledger = json.loads(data)
        files = ledger["files"]
        whole = isinstance(ledger["snapshots"], dict) and isinstance(files, list) and bool(files) and all(
            isinstance(e, dict) and isinstance(e["day"], str) and re.fullmatch(r"\d{4}-\d\d-\d\d", e["day"]) and first <= e["day"] <= last
            and e["side"] in history.SIDES and type(e["part"]) is int and e["part"] >= 0 and type(e["bytes"]) is int and e["bytes"] >= 0
            and isinstance(e["sha256"], str) and re.fullmatch(r"[0-9a-f]{64}", e["sha256"]) for e in files)
    except (ValueError, KeyError, TypeError):
        whole = False
    if not whole or [ledger.get("start"), ledger.get("end")] != [first, last]:
        raise Refused(SEALED + "the ledger is malformed, or is not a ledger of the whole reserved block.")
    if len({(e["day"], e["side"], e["part"]) for e in files}) != len(files):
        raise Refused(SEALED + "the ledger lists a file twice.")
    return data, ledger


def verify(folder, ledger):
    """Every file against the ledger, before any row is read. Bytes only."""
    listed = {(e["side"], f"{e['day']}-{e['part']}.parquet"): e for e in ledger["files"]}
    stray = lambda name: Refused(SEALED + f"{name} is not a file the ledger lists. Nothing was decoded.")
    for side in sorted(os.listdir(folder)):
        if side not in history.SIDES or (folder / side).is_symlink() or not (folder / side).is_dir():
            raise stray(side)
        for name in sorted(os.listdir(folder / side)):
            path = folder / side / name
            if (side, name) not in listed or path.is_symlink() or not path.is_file():
                raise stray(f"{side}/{name}")
    for (side, name), e in sorted(listed.items(), key=lambda item: (item[1]["day"], item[1]["side"], item[1]["part"])):
        what = f"{e['day']} {side} part {e['part']}"
        try:
            data = (folder / side / name).read_bytes()
        except OSError:
            raise Refused(SEALED + f"{what} is missing. Nothing was decoded.") from None
        if len(data) != e["bytes"] or sha256(data) != e["sha256"]:
            raise Refused(SEALED + f"{what} is not the file the ledger lists (its size or checksum differs). Nothing was decoded.")


ALREADY = SEALED + "this run record has already been decoded under once. A second decode needs a new approved retry of the run."


def claim(path, body):
    """Create the decode record so that creating it a second time fails, and force it to disk."""
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise Refused(ALREADY) from None
    with os.fdopen(fd, "w") as file:
        file.write(json.dumps(body, indent=1) + "\n")
        file.flush()
        os.fsync(file.fileno())
    sync_folder(path.parent)


def finish(path, body):
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w") as file:
        file.write(json.dumps(body, indent=1) + "\n")
        file.flush()
        os.fsync(file.fileno())
    tmp.replace(path)
    sync_folder(path.parent)


def run(authorization, sealed_dir, ledger_file, reservation, salt=None, out=None, start=None):
    """Decode once. Returns where the panel and the decode record are, and the panel's checksums."""
    authorize.require(authorization)                                        # 1. a real grant, made on this project
    if authorize.spent(authorization):
        raise Refused(SEALED + "this authorization has already been used for one decode. It is not used twice.")
    folder, ledger_file, record = Path(sealed_dir), Path(ledger_file), Path(reservation)
    first, last = (d.isoformat() for d in history.RESERVED)

    # 2. Where things are.
    home = seal.sealed().resolve()
    if folder.is_symlink() or folder.resolve().parent != home or not folder.is_dir():
        raise Refused(SEALED + "that is not the sealed folder of this project.")
    if ledger_file.is_symlink() or ledger_file.resolve() != home / f"{folder.name}.json":
        raise Refused(SEALED + "that is not the ledger of this sealed folder.")
    if record.resolve().parent != (authorization.root / "research" / "receipts").resolve():
        raise Refused(SEALED + "that run record is not in the receipt folder of this project.")
    out = Path(out) if out else source.CACHE / "reserved" / f"{record.name.removesuffix('.jsonl')}.panel.json"
    if source.CACHE.resolve() not in out.resolve().parents:
        raise Refused("The panel holds one row per hotspot. It may only be written inside .cache/.")
    head = reservation_of(record, authorization.spec)
    decode_record = record.with_name(record.name.removesuffix(".jsonl") + ".decode.json")

    # 3. The project still builds the approved specification, and the salt is the approved sample.
    authorize.still_current(authorization)
    pins = authorize.pinned(authorization)
    salt_file = Path(salt) if salt else source.CACHE / "panel.salt"
    if authorize.identity_of(salt_file) != authorization.identity:
        raise Refused(SEALED + "this salt is not the sampling identity the specification was approved for.")

    # 4. The ledger, against what the approved specification pins.
    ledger_bytes, ledger = read_ledger(ledger_file, first, last)
    try:
        generation = history.generation(ledger["snapshots"])
    except (KeyError, ValueError, AttributeError, TypeError):
        generation = None
    if not (generation == folder.name == pins.get("generation")) or ledger["snapshots"] != pins.get("snapshots") or history.VERSION != pins.get("manifest"):
        raise Refused(SEALED + "this is not the generation the approved specification pins.")
    receipt = seal.digest(ledger)
    if receipt != pins.get("receipt"):
        raise Refused(SEALED + "this ledger is not the one the approved specification pins.")
    if decode_record.exists():
        raise Refused(ALREADY)

    before_start = start or history.RESERVED[0] - timedelta(days=LOOKBACK)
    block = history.day_range(*history.RESERVED)
    by_day = {}
    for e in sorted(ledger["files"], key=lambda e: (e["day"], e["side"], e["part"])):
        by_day.setdefault(e["day"], []).append(e)
    seal.unlock(folder)
    try:
        verify(folder, ledger)                                              # 5. every file, before any row
        try:
            # The saved days before the block. Their checksums are verified here; their rows are read later.
            proof, saved_days = history.evidence_days(before_start, history.RESERVED[0] - timedelta(days=1), folder.name)
        except ValueError as problem:
            raise Refused(SEALED + f"the saved days before the block cannot be used. {problem}") from None
        if proof["snapshots"] != ledger["snapshots"]:
            raise Refused(SEALED + "the saved days before the block come from other snapshots.")

        # 6. Claimed. From here on nothing is repeated.
        authorize.spend(authorization)
        started = {"contract": CONTRACT, "state": "started", "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                   "spec": authorization.spec, "reservation": head["hash"], "ledger_file_sha256": sha256(ledger_bytes), "receipt": receipt}
        claim(decode_record, started)

        # 7. Read again, check again, and parse those same bytes.
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=out.parent, prefix=".days-") as work:
            inputs = []
            for day in block:
                bodies = {side: [] for side in history.SIDES}
                for e in by_day.get(day, []):
                    data = (folder / e["side"] / f"{day}-{e['part']}.parquet").read_bytes()
                    if len(data) != e["bytes"] or sha256(data) != e["sha256"]:
                        raise Refused(f"{day} {e['side']} part {e['part']} changed while the block was being decoded. The decode stopped and is not repeated.")
                    inputs.append({"day": day, "side": e["side"], "part": e["part"], "bytes": len(data), "sha256": sha256(data)})
                    bodies[e["side"]].append(data)
                rows, why = day_rows(day, bodies["usage"], bodies["rewards"])
                state = state_of(why)
                if state != "missing":
                    save_day(Path(work) / f"{day}.parquet", rows)
                # A sealed day is named by the receipt arithmetic over its own files.
                proof["days"][day] = {"state": state, "sha256": seal.digest({"files": by_day[day]}) if day in by_day else None, "carried_from": None}
                del rows, bodies

            def one_at_a_time():
                yield from saved_days
                for day in block:
                    yield day, load_day(Path(work) / f"{day}.parquet") if proof["days"][day]["state"] != "missing" else []

            here = Path(__file__).resolve().parent
            custody = {"contract": CONTRACT, "spec": authorization.spec, "reservation": head["hash"],
                       "ledger_file_sha256": sha256(ledger_bytes), "receipt": receipt, "note": ledger.get("note"),
                       "sealed": {"start": first, "end": last},
                       "saved": {"start": before_start.isoformat(), "end": (history.RESERVED[0] - timedelta(days=1)).isoformat()},
                       "inputs": inputs,
                       "transformations": {f"pipeline/{name}": sha256((here / name).read_bytes()) for name in TRANSFORMATIONS},
                       "versions": {"decoder": VERSION, "manifest": history.VERSION, "panel_format": panel.FORMAT,
                                    "python": platform.python_version(), "pyarrow": pa.__version__}}
            header, named = panel.assemble(proof, one_at_a_time(), salt_file.read_bytes(), custody)
            panel.write(header, named, out)
        done = {**started, "state": "complete", "finished": datetime.now(timezone.utc).isoformat(timespec="seconds"), "panel": out.name,
                "panel_sha256": sha256(out.read_bytes()), "contents_sha256": header["provenance"]["contents_sha256"], "sealed_files": len(inputs)}
        finish(decode_record, done)
    finally:
        seal.lock(folder)
    return {"panel": out, "record": decode_record, "contents_sha256": done["contents_sha256"], "panel_sha256": done["panel_sha256"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--spec", required=True, help="The approved specification's checksum.")
    parser.add_argument("--phrase", required=True, help="The go-ahead phrase for that specification.")
    parser.add_argument("--reservation", required=True, type=Path, help="The run record research/confirm.js reserved for it.")
    parser.add_argument("--salt", type=Path, help="The private sampling salt. Default: the one in .cache/.")
    args = parser.parse_args()
    try:
        made = authorize.grant(args.spec, args.phrase, salt=args.salt)
        name = authorize.pinned(made)["generation"]
        result = run(made, seal.sealed() / name, seal.ledger_path(name), args.reservation, salt=args.salt)
    except ValueError as problem:
        sys.exit(str(problem))
    print(json.dumps({key: str(value) for key, value in result.items()}))      # where the panel and its record are, and two checksums. No row, no count
