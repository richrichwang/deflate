"""Fetch the reserved evaluation days as sealed files.

    python pipeline/seal.py plan
    python pipeline/seal.py fetch --online
    python pipeline/seal.py verify

October 5 to December 20, 2026 is the reserved evaluation block
(research/PROTOCOL.md). Its outcomes must stay unseen until the decisions are
locked and Richard authorises the final evaluation.

Helium's catalog only lists a few days of snapshots, so the files may not be
reachable later. This step copies Helium's own files for those days, byte for
byte, into .cache/sealed/, writes down each file's size and checksum, and locks
the folder. It never opens what is inside a file: no rows, no counts, no totals.
Nothing else in this project reads .cache/sealed/.

`verify` reads the bytes again only to recompute the checksums.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from threading import Lock
import argparse
import hashlib
import json
import os
import sys

import history
import source

SUMMARY = Path(__file__).with_name("sealed.json")     # totals and one checksum only
WRITE = Lock()


def sealed():            # looked up each time, so a test can point the cache somewhere else
    return source.CACHE / "sealed"


def ledger_path(name):
    return sealed() / f"{name}.json"


def unlock(folder):
    folder.mkdir(parents=True, exist_ok=True)
    os.chmod(folder, 0o700)


def lock(folder):
    """No one, this project included, can list or open the files until the folder is unlocked on purpose."""
    if folder.exists():
        os.chmod(folder, 0o000)


def check_days(start, end):
    first, last = history.RESERVED
    if start < first or end > last or start > end:
        raise ValueError(f"This step only handles the reserved days, {first} to {last}. "
                         "Every other day goes through history.py, which checks it.")
    return history.day_range(start, end)


def digest(ledger):
    """One checksum over every file's day, table, size and checksum."""
    lines = sorted(f"{e['day']} {e['side']} {e['part']} {e['bytes']} {e['sha256']}" for e in ledger["files"])
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def save(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, indent=1) + "\n")
    tmp.replace(path)


def public(ledger):
    """What may be shared: how many days and files, the total size, which days have no file, and one checksum."""
    return {"what": "The reserved evaluation days, copied from Helium as sealed files. Their contents have not been opened.",
            "snapshots": ledger["snapshots"], "start": ledger["start"], "end": ledger["end"], "days": ledger["days"],
            "files": len(ledger["files"]), "bytes": sum(e["bytes"] for e in ledger["files"]),
            "missing": ledger["missing"], "sealed_on": ledger["sealed_on"], "ledger_sha256": digest(ledger),
            "contents_opened": False}


def fetch(pins, start, end, today=None):
    days = check_days(start, end)
    name = history.generation({t: pins[t]["id"] for t in history.TABLES})
    folder = sealed() / name
    try:
        files = {t: source.index(t, pins[t], days, allow_missing=True) for t in history.TABLES}
    except OSError as problem:
        raise RuntimeError("EXPIRED OR UNREACHABLE: the named snapshot could not be read. Nothing was changed. "
                           "Reading a different snapshot is a separate decision.") from problem
    sides = dict(zip(history.TABLES, history.SIDES))
    jobs = [(day, sides[t], n, uri, size) for t in history.TABLES for day in days for n, (uri, size) in enumerate(files[t][day])]
    missing = {day: [sides[t] for t in history.TABLES if not files[t][day]] for day in days}
    unlock(folder)
    try:
        old = json.loads(ledger_path(name).read_text()) if ledger_path(name).exists() else {"files": []}
        known = {(e["day"], e["side"], e["part"]): e for e in old["files"]}
        ledger = {"snapshots": {t: pins[t]["id"] for t in history.TABLES}, "start": days[0], "end": days[-1], "days": len(days),
                  "missing": {d: m for d, m in missing.items() if m},
                  "sealed_on": (today or date.today()).isoformat(), "files": []}
        got = {"downloaded_bytes": 0, "downloaded_files": 0, "kept_files": 0}

        def work(job):
            day, side, part, uri, size = job
            target = folder / side / f"{day}-{part}.parquet"
            entry = known.get((day, side, part))
            if entry and entry["bytes"] == size and target.exists() and target.stat().st_size == size:
                with WRITE:
                    got["kept_files"] += 1
                return entry
            body = source.get_file(uri, size)        # refuses a file whose size is not the one the manifest gives
            target.parent.mkdir(parents=True, exist_ok=True)
            tmp = target.with_suffix(".tmp")
            tmp.write_bytes(body)
            tmp.replace(target)
            os.chmod(target, 0o400)
            with WRITE:
                got["downloaded_bytes"] += len(body)
                got["downloaded_files"] += 1
            return {"day": day, "side": side, "part": part, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}

        with ThreadPoolExecutor(4) as pool:
            for n, entry in enumerate(pool.map(work, jobs), 1):
                ledger["files"].append(entry)
                if n % 20 == 0 or n == len(jobs):
                    print(f"[{n}/{len(jobs)}] sealed", flush=True)
        save(ledger_path(name), ledger)
        save(SUMMARY, public(ledger))
    finally:
        lock(folder)
    print(f"Sealed {len(ledger['files'])} files for {len(days)} days. Downloaded {got['downloaded_bytes']:,} bytes in "
          f"{got['downloaded_files']} files, kept {got['kept_files']} already there. The folder is locked.")
    return {**public(ledger), **got}


def verify():
    """Recompute every checksum. Reads bytes, never contents."""
    summary = json.loads(SUMMARY.read_text())
    name = history.generation(summary["snapshots"])
    ledger = json.loads(ledger_path(name).read_text())
    folder = sealed() / name
    bad = []
    if digest(ledger) != summary["ledger_sha256"]:
        bad.append("the list of files does not match pipeline/sealed.json")
    unlock(folder)
    try:
        for e in ledger["files"]:
            target = folder / e["side"] / f"{e['day']}-{e['part']}.parquet"
            try:
                body = target.read_bytes()
            except OSError:
                bad.append(f"{e['day']} {e['side']}: file is gone")
                continue
            if len(body) != e["bytes"] or hashlib.sha256(body).hexdigest() != e["sha256"]:
                bad.append(f"{e['day']} {e['side']}: file has changed")
    finally:
        lock(folder)
    print(f"{len(ledger['files']) - sum(': file' in b for b in bad)} of {len(ledger['files'])} sealed files match their checksums."
          + ("" if not bad else " PROBLEMS: " + "; ".join(bad)))
    return bad


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["plan", "fetch", "verify"])
    parser.add_argument("--online", action="store_true", help="Allow this run to contact Helium.")
    parser.add_argument("--pins", type=Path, default=Path(__file__).with_name("snapshots.json"))
    parser.add_argument("--start", type=date.fromisoformat, default=history.RESERVED[0])
    parser.add_argument("--end", type=date.fromisoformat, default=history.RESERVED[1])
    args = parser.parse_args()
    try:
        if args.step == "plan":
            days = check_days(args.start, args.end)
            print(f"Would copy Helium's files for {len(days)} days, {days[0]} to {days[-1]}, into .cache/sealed/ "
                  "without opening them, then lock the folder. Needs --online. Nothing was contacted.")
        elif args.step == "verify":
            sys.exit(1 if verify() else 0)
        elif not args.online:
            sys.exit("This step contacts Helium. Add --online once that has been approved. Nothing was contacted.")
        else:
            fetch(history.load_pins(args.pins), args.start, args.end)
    except (RuntimeError, ValueError) as problem:
        sys.exit(str(problem))
