"""Turn one checked generation of the daily history into a private panel for
the offline benchmark:

    python pipeline/panel.py --generation u123-r456
    node research/run.js walkforward --panel .cache/panel.json

This reads the cache only. It downloads nothing. The panel is written inside
.cache/, which is never committed. Hotspot keys are replaced by salted aliases,
and the report the benchmark writes holds totals and averages only.
"""
from array import array
from datetime import date, datetime, timedelta, timezone
import argparse
import hashlib
import json
import math
import resource
import secrets
import sys

import authorize
import history
import source

FORMAT = "signal-panel-2"        # research/walkforward.js reads exactly this shape
# What the arrival times in this file are. They are the moments Helium RECEIVED
# each report. They are not the moments a report became public, which can only
# be later and which this export does not know.
AVAILABILITY = "received"
LIMITS = ("Arrival times are when Helium received each report, not when it was published. Every report "
          "found in this one snapshot is kept, so a corrected report does not erase the one before it. "
          "A value Helium rewrote between two snapshots is not visible here: this file shows the "
          "history as that snapshot tells it. Treat any study built on it as a revised-history replay.")


def load_salt(path=None):
    """A private random value mixed into every alias. Without it an alias
    cannot be traced back to a hotspot key. Made once, then reused so the same
    hotspot keeps the same alias from one export to the next."""
    path = path or source.CACHE / "panel.salt"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(secrets.token_bytes(16))
        path.chmod(0o600)
    return path.read_bytes()


def alias(key, salt):
    return "h" + hashlib.sha256(salt + key.encode()).hexdigest()[:12]


def mornings(reports, index, first):
    """What each morning could have seen for one hotspot and day: [(morning,
    bytes)], oldest first. A morning is a whole number of days after the
    panel's first day, and it is the first midnight AT OR AFTER the report was
    received: a report received at 01:24 is not visible until the next
    midnight. It is never rounded down. Two reports that arrive before the
    same morning count as one: the later replaces the earlier.

    Two different amounts received at the same instant cannot be ordered. That
    stops the export, whatever order the rows are in."""
    seen, at = {}, {}
    for report in sorted(reports, key=lambda r: (r["received"], r["bytes"])):
        if at.setdefault(report["received"], report["bytes"]) != report["bytes"]:
            raise ValueError("Conflicting reports at the same time")
        morning = max(index + 1, math.ceil((report["received"] - first).total_seconds() / 86400))
        seen[morning] = report["bytes"]
    return sorted(seen.items())


UNKNOWN = -1     # in a site's compact row: no usage report that day. Never written out; it becomes null.


def blank(count):
    """One site's row with nothing known on any day. Made once per site, as
    two compact arrays (8 bytes a day each) in place of Python lists."""
    return {"bytes": array("q", [UNKNOWN]) * count, "arrived": array("q", range(1, count + 1)), "earlier": []}


def identity(salt):
    """A fingerprint of the private salt. The salt decides every alias, and so
    which sites land on which board: a different salt is a different sample.
    The fingerprint lets a lock say which sample it was made on without the
    salt ever leaving the cache."""
    return hashlib.sha256(b"signal-panel-identity|" + salt).hexdigest()[:16]


def contents_sha256(days, source_flags, reward_flags, named):
    """One checksum over what the panel holds: its days, its two rows of flags
    and every site row, in alias order. research/evaluate.js contentsSha()
    computes the same bytes from a loaded panel, so a run can check that the
    rows it was given are the rows this exporter wrote."""
    compact = {"separators": (",", ":")}
    total = hashlib.sha256()
    for row in (days, source_flags, reward_flags):
        total.update((json.dumps(row, **compact) + "\n").encode())
    for site in rows_of(named):
        earlier = sorted(([e["day"], e["bytes"], e["arrived"]] for e in site["earlier"]), key=lambda e: (e[0], e[2]))
        total.update((json.dumps([site["id"], site["bytes"], site["arrived"], earlier], **compact) + "\n").encode())
    return total.hexdigest()


def collect(start, end, generation_name, salt, authorization=None):
    """Read the days one at a time and return (header, sites): everything about
    the panel except its rows, and one compact row per alias."""
    proof, stream = history.evidence_days(start, end, generation_name, authorization)
    return assemble(proof, stream, salt)


def assemble(proof, stream, salt, custody=None):
    """Turn checked days into (header, sites). `proof` says where each day came
    from and `stream` yields (day, rows) in date order. The development export
    (collect) and the decoder of the sealed days (pipeline/decode.py) both come
    through here, so a row means the same thing on either path.

    `custody` is the decoder's record of what it verified. It is written into
    the panel as provenance.custody, with the list of days added. The contract
    is set out in research/evaluate.js under "source custody"."""
    days = list(proof["days"])
    first = datetime.fromisoformat(days[0]).replace(tzinfo=timezone.utc)
    # A day is usable only if its usage table was checked. Payments alone say
    # nothing about traffic, so such a day is marked as having no source.
    usable = [proof["days"][day]["state"] in ("complete", "usage only") for day in days]
    sites = {}
    for index, (day, rows) in enumerate(stream):
        if day != days[index]:
            raise ValueError("The days came back out of order. Nothing was exported.")
        if not usable[index]:
            continue
        for row in rows:
            if row["bytes"] is None:     # paid that day but sent no usage report: unknown, not zero
                continue
            site = sites.get(row["key"])
            if site is None:
                site = sites[row["key"]] = blank(len(days))
            site["bytes"][index] = row["bytes"]
            reports = row.get("reports") or ([{"received": row["received"], "bytes": row["bytes"]}]
                                             if row.get("received") is not None else [])
            if reports:
                # The newest report is the value. Each older one is kept with the morning it could first be seen.
                *older, (morning, newest) = mornings(reports, index, first)
                if newest != row["bytes"]:
                    raise ValueError("The saved value is not the newest report. Rebuild this day.")
                site["arrived"][index] = morning
                site["earlier"] += [{"day": index, "bytes": amount, "arrived": when} for when, amount in older]
    named = {alias(key, salt): site for key, site in sites.items()}
    if len(named) != len(sites):
        raise ValueError("Two hotspots got the same alias. Delete the salt file and export again.")
    states = {}
    for day in days:
        states[proof["days"][day]["state"]] = states.get(proof["days"][day]["state"], 0) + 1
    listed = [[day, proof["days"][day]["state"], proof["days"][day].get("sha256")] for day in days]
    files = hashlib.sha256(json.dumps(listed).encode()).hexdigest()
    # Payments are not used to simulate traffic, but a day without them is still reported.
    paid = [proof["days"][day]["state"] in ("complete", "rewards only") for day in days]
    header = {"format": FORMAT, "kind": "history", "availability": AVAILABILITY, "revisionsKept": False,
              "provenance": {"generation": proof["generation"], "snapshots": proof["snapshots"],
                             "manifest_version": proof["manifest_version"], "range": [days[0], days[-1]],
                             # Which private mapping named and sampled the sites, which files the values came
                             # from (days_sha256) and exactly which rows this export holds (contents_sha256).
                             "identity": identity(salt), "days_sha256": files,
                             "contents_sha256": contents_sha256(days, usable, paid, named),
                             "day_states": states, "limits": LIMITS},
              "days": days, "source": usable, "rewards": paid}
    if custody is not None:
        header["provenance"]["custody"] = {**custody, "salt": identity(salt), "days": listed}
    return header, named


def rows_of(named):
    """The sites as the panel file holds them, one at a time, in alias order."""
    for name in sorted(named):
        site = named[name]
        yield {"id": name, "bytes": [None if v == UNKNOWN else v for v in site["bytes"]],
               "earlier": site["earlier"], "arrived": list(site["arrived"])}


def build(start, end, generation_name, salt, authorization=None):
    """The whole panel as one Python object. Fine for tests and short ranges.
    run() does not use it: it writes site by site."""
    header, named = collect(start, end, generation_name, salt, authorization)
    return {**header, "sites": list(rows_of(named))}


# The first day of the reserved evaluation block (research/protocol.json). A
# panel for development work must end the day before it.
RESERVED_FROM = history.RESERVED[0]


def run(start, end, generation_name, out=None, salt=None, authorization=None):
    if end >= RESERVED_FROM and authorization is None:
        raise ValueError(f"Days from {RESERVED_FROM} are reserved for the final evaluation and stay unread until its "
                         f"decisions are locked. Export up to {RESERVED_FROM - timedelta(days=1)} instead.")
    out = out or source.CACHE / "panel.json"
    if source.CACHE.resolve() not in out.resolve().parents:
        raise ValueError("The panel holds one row per hotspot. It may only be written inside .cache/.")
    if end >= RESERVED_FROM:
        authorize.require(authorization)     # checked here too, before a salt is made or a file is opened
    header, named = collect(start, end, generation_name, salt or load_salt(), authorization)
    write(header, named, out)
    gaps = header["source"].count(False)
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1e6 if sys.platform == "darwin" else 1e3)
    print(f"Wrote {len(named):,} sites over {len(header['days'])} days "
          f"({gaps} with no checked usage) from generation {generation_name}. "
          f"{out.stat().st_size / 1e6:,.1f} MB on disk, peak memory {peak:,.0f} MB.")
    return {**header, "sites": len(named)}


def write(header, named, out):
    """The exporter: write one panel file, site by site, inside the private
    cache and nowhere else. The real name only ever points at a whole file."""
    if source.CACHE.resolve() not in out.resolve().parents:
        raise ValueError("The panel holds one row per hotspot. It may only be written inside .cache/.")
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    compact = {"separators": (",", ":")}
    try:
        # Site by site, so the file is never held in memory as one string.
        with tmp.open("w") as file:
            file.write(json.dumps(header, **compact)[:-1] + ',"sites":[')
            for count, site in enumerate(rows_of(named)):
                file.write(("," if count else "") + "\n" + json.dumps(site, **compact))
            file.write("\n]}\n")
        tmp.replace(out)
    finally:
        tmp.unlink(missing_ok=True)
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=date.fromisoformat, default=date(2026, 5, 1))
    parser.add_argument("--end", type=date.fromisoformat, default=date(2026, 9, 30))
    parser.add_argument("--generation", required=True,
                        help="Which snapshot generation to export. history.py prints its name.")
    args = parser.parse_args()
    try:
        run(args.start, args.end, args.generation)
    except ValueError as problem:
        sys.exit(str(problem))
