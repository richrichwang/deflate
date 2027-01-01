"""Step 3 of the geography pilot: the grouping join (join 1) on the 28 days held
privately, August 10 to September 6, 2026, for the 00:00 UTC cutoff of
September 7. Counts only. Uses no network.

    python3 pipeline/geo_join.py --record SIGNED_RECORD --folder PRIVATE_FOLDER

It needs the record a person signed (python3 pipeline/geo.py sign-off). That is
checked before any data file is opened. The run is made once: a saved result is
never replaced.

38 million heartbeats do not fit in memory as Python rows, so the sites are
split into parts by a hash of the key. Each part goes through the full reader,
geo.read_tables(), and through geo.group(). The join looks at one site at a
time, so adding up the parts gives exactly what one read would give; the tests
check that. Keys and cells stay in memory and are not written anywhere.
"""
from concurrent.futures import ProcessPoolExecutor
from datetime import date, timedelta
from pathlib import Path
import argparse
import gc
import glob
import hashlib
import json
import sys

import geo

FIRST, LAST = "2026-08-10", "2026-09-06"
DAYS = [(date.fromisoformat(FIRST) + timedelta(days=i)).isoformat() for i in range(28)]
RESULT = "grouping-step-3.json"
WINDOWS = (7, 14, 28)           # the 56-day window of geo.THRESHOLDS needs 56 days of heartbeats; 28 are held
HEARTBEAT_COLUMNS = {"site": "hotspot_pubkey", "observed": "heartbeat_timestamp", "received": "received_timestamp", "lat": "lat", "lon": "lon", "trust": "location_trust_score_multiplier"}
DECLARED = {"location_encoding": "latlon-grid", "grid": geo.PILOT["grid"]["approved"], "time_unit": "us", "time_zone": "UTC", "partition": "utc-day",
            "trusted": geo.PILOT["trust"]["approved"], "first_day": FIRST, "last_day": LAST,
            "columns": {"heartbeats": HEARTBEAT_COLUMNS}}


def part_of(site, parts):
    """Which part a site belongs to. The same site always gives the same part."""
    return int.from_bytes(hashlib.sha256(site.encode()).digest()[:4], "big") % parts


def only_part(tables, part, parts):
    """The rows of one part's sites. The list of days is the same for every part."""
    out = dict(tables)
    for name in ("heartbeats", "usage"):
        at = tables[name]["columns"].index("site")
        out[name] = dict(tables[name], rows=[r for r in tables[name]["rows"] if part_of(r[at], parts) == part])
    return out


def add(into, more):
    for k, v in more.items():
        into[k] = into.get(k, 0) + v
    return into


def join_part(tables, declared, record, cutoff_day):
    """Read one part with the full reader and run join 1 on it. What comes back
    still names sites and cells, so it stays in memory: finish() drops them."""
    source = geo.read_tables(tables, declared, record)
    view = source.as_of(cutoff_day)
    eligible = geo.cohort(view)
    positions = {s: view.positions(s, e["limit"]) for s, e in eligible.items()}
    grouping = geo.group(view, eligible, positions=positions)
    kinds, cells = {}, {}
    for site, row in grouping.rows.items():
        size = eligible[site]["bytes"]
        k = kinds.setdefault(geo.key_kind(site), {c: {"sites": 0, "bytes": 0} for c in geo.CATEGORIES})[row["category"]]
        k["sites"], k["bytes"] = k["sites"] + 1, k["bytes"] + size
        if row["category"] == "located":
            c = cells.setdefault(row["cell"], [0, 0, 0])
            c[0], c[1], c[2] = c[0] + 1, c[1] + size, max(c[2], size)
    out = {"sites": sorted(eligible), "eligible": {"sites": len(eligible), "bytes": sum(e["bytes"] for e in eligible.values())},
           "by_category": grouping.totals(), "by_kind_of_key": kinds, "moved": sum(1 for r in grouping.rows.values() if r.get("moved")),
           "freshness": {str(r["freshnessDays"]): {"totals": r["totals"], "differs": r["differs"], "moved": r["moved"]} for r in geo.sensitivity(view, eligible, WINDOWS, positions=positions)},
           "cells": cells, "block_of": {c: source.block(c) for c in cells},
           "reader": {k: v for k, v in source.stats.items() if isinstance(v, int)}}
    strict = {c: dict(v) for c, v in grouping.totals().items()}
    if isinstance(declared["trusted"], dict):
        # The stricter rule, 1 only, beside the approved one: the same rule on the same sites, with the partly trusted rows entered as
        # untrusted. Only sites that have such a row can change.
        columns = tables["heartbeats"]["columns"]
        names = (declared.get("columns") or {}).get("heartbeats") or {}
        at, who = columns.index(names.get("trust", "trust")), columns.index(names.get("site", "site"))
        touched = {r[who] for r in tables["heartbeats"]["rows"] if declared["trusted"]["at_least"] <= r[at] < 1} & set(eligible)
        if touched:
            rows = [[0 if i == at and v < 1 else v for i, v in enumerate(r)] for r in tables["heartbeats"]["rows"] if r[who] in touched]
            again = geo.read_tables(dict(tables, heartbeats=dict(tables["heartbeats"], rows=rows)), declared, record).as_of(cutoff_day)
            for site, row in geo.group(again, {s: eligible[s] for s in touched}).rows.items():
                for category, sign in ((grouping.rows[site]["category"], -1), (row["category"], 1)):
                    strict[category]["sites"] += sign
                    strict[category]["bytes"] += sign * eligible[site]["bytes"]
    out["strict_trust_1_only"] = strict
    return out


def finish(parts, min_sites=geo.THRESHOLDS["minSites"], top=geo.THRESHOLDS["maxTopSharePct"]):
    """Add up the parts and drop every site and cell. Whole numbers throughout.
    Refuses if two parts share a site or if sites or bytes do not add up."""
    seen = set()
    for p in parts:
        if seen & set(p["sites"]):
            raise geo.ReconcileError("A site is in two parts")
        seen |= set(p["sites"])
    tally = lambda picked: {c: {k: sum(t[c][k] for t in picked) for k in ("sites", "bytes")} for c in geo.CATEGORIES}
    kinds = sorted({k for p in parts for k in p["by_kind_of_key"]})
    out = {"eligible": {k: sum(p["eligible"][k] for p in parts) for k in ("sites", "bytes")}, "by_category": tally([p["by_category"] for p in parts]),
           "by_kind_of_key": {k: tally([p["by_kind_of_key"][k] for p in parts if k in p["by_kind_of_key"]]) for k in kinds},
           "moved": sum(p["moved"] for p in parts),
           "freshness": {w: {"totals": tally([p["freshness"][w]["totals"] for p in parts]), "differs": sum(p["freshness"][w]["differs"] for p in parts),
                             "moved": sum(p["freshness"][w]["moved"] for p in parts)} for w in parts[0]["freshness"]},
           "strict_trust_1_only": tally([p["strict_trust_1_only"] for p in parts]), "reader": {}}
    cells, blocks = {}, {}
    for p in parts:
        add(out["reader"], p["reader"])
        for cell, (n, size, largest) in p["cells"].items():
            for table, name in ((cells, cell), (blocks, p["block_of"][cell])):
                c = table.setdefault(name, [0, 0, 0])
                c[0], c[1], c[2] = c[0] + n, c[1] + size, max(c[2], largest)
    for name, table in (("cells", cells), ("blocks", blocks)):
        enough = [c for c in table.values() if c[0] >= min_sites]
        even = [c for c in enough if c[2] * 100 <= top * c[1]]
        out[name] = {"with_a_located_site": len(table), "min_sites": min_sites, "with_min_sites": len(enough), "sites_in_them": sum(c[0] for c in enough),
                     "also_no_site_above_%d_percent_of_bytes" % top: len(even), "sites_in_those": sum(c[0] for c in even)}
    located = out["by_category"]["located"]
    checks = [tally([out["by_kind_of_key"][k] for k in kinds]) == out["by_category"], len(seen) == out["eligible"]["sites"],
              sum(c[0] for c in cells.values()) == sum(c[0] for c in blocks.values()) == located["sites"], sum(c[1] for c in cells.values()) == located["bytes"]]
    for t in [out["by_category"], out["strict_trust_1_only"]] + [f["totals"] for f in out["freshness"].values()]:
        checks += [sum(v[k] for v in t.values()) == out["eligible"][k] for k in ("sites", "bytes")]
    if not all(checks):
        raise geo.ReconcileError("Sites or bytes do not add up across the parts")
    return out


# ---------------------------------------------------------------- the private files

def check_files(folder):
    """Every heartbeat file is the one that was pinned, and every usage day is one the project's own history calls valid."""
    pins = json.loads((folder / "pins-step-3.json").read_text())
    if sorted(pins) != DAYS:
        raise geo.Refused("The pinned heartbeat files are not exactly the 28 days of step 3")
    manifest = json.loads((geo.ROOT / ".cache/history/manifest.json").read_text())
    (name, generation), = manifest["generations"].items()
    days = generation.get("days", generation)
    for day in DAYS:
        if hashlib.sha256((folder / ("heartbeats-%s.parquet" % day)).read_bytes()).hexdigest() != pins[day]["sha256"]:
            raise geo.Refused("The heartbeat file of %s is not the one that was pinned" % day)
        if days[day]["state"] != "valid" or days[day]["usage"]["ok"] is not True:
            raise geo.Refused("The usage day %s is not marked valid" % day)
    return sum(p["rows_in_manifest"] for p in pins.values())


def load_part(folder, part, parts):
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    def mine(path, columns, key):
        # The key column is read as codes into a list of distinct keys. Written out in full it is half a gigabyte a day.
        table = pq.read_table(path, columns=columns, read_dictionary=[key], use_threads=False).unify_dictionaries().combine_chunks()
        coded = table[key].chunk(0)
        flags = pa.array([part_of(k, parts) == part for k in coded.dictionary.to_pylist()])
        return table.filter(pc.take(flags, coded.indices))

    beats, usage, no_report = [], [], 0
    columns = list(HEARTBEAT_COLUMNS.values())
    for day in DAYS:
        t = mine(folder / ("heartbeats-%s.parquet" % day), columns, "hotspot_pubkey")
        for name in ("heartbeat_timestamp", "received_timestamp"):
            if t.schema.field(name).type != pa.timestamp("us", "UTC"):
                raise geo.SchemaError(name + " is not stored as microseconds in UTC")
        beats.extend(zip(*(t[c].cast(pa.int64()).to_pylist() if c.endswith("timestamp") else t[c].to_pylist() for c in columns)))
        path, = glob.glob(str(geo.ROOT / ".cache/history/u*" / (day + ".parquet")))
        u = mine(path, ["key", "bytes"], "key")
        for key, size in zip(u["key"].to_pylist(), u["bytes"].to_pylist()):
            if size is None:            # paid that day but sent no usage report: no report, not a zero
                no_report += 1
            else:
                usage.append((key, day, size))
    return {"heartbeats": {"columns": columns, "rows": beats}, "usage": {"columns": ["site", "day", "bytes"], "rows": usage},
            "partitions": {"columns": ["feed", "day", "state"], "rows": [(feed, day, "complete") for feed in ("heartbeats", "usage") for day in DAYS]}}, no_report


def one_part(job):
    folder, record, part, parts = job
    gc.disable()                # millions of small rows and no cycles: collecting only costs time
    tables, no_report = load_part(Path(folder), part, parts)
    return join_part(tables, DECLARED, record, len(DAYS)), no_report


def run(record_file, folder, parts=48, workers=2):
    record_file, folder = Path(record_file).expanduser().resolve(), Path(folder).expanduser().resolve()
    if not record_file.exists():
        raise geo.Refused("There is no signed record at that place. Nothing was read.")
    record = json.loads(record_file.read_text())
    geo.check_declaration(DECLARED)
    geo.check_verification(record, DECLARED)
    if (folder / RESULT).exists():
        raise geo.Refused("This join has already run. Its result was left as it is.")
    expected = check_files(folder)
    with ProcessPoolExecutor(workers, max_tasks_per_child=1) as pool:
        got = list(pool.map(one_part, [(str(folder), record, i, parts) for i in range(parts)]))
    result = finish([g[0] for g in got])
    if result["reader"]["heartbeat_rows"] != expected:
        raise geo.ReconcileError("The reader did not see every heartbeat row in the pinned files")
    result = {"what": "Step 3 of the geography pilot: join 1, counts only", "cutoff": "2026-09-07T00:00:00Z", "heartbeat_days": [FIRST, LAST],
              "grid": DECLARED["grid"], "trusted": DECLARED["trusted"], "ran": date.today().isoformat(),
              "site_days_paid_without_a_usage_report": sum(g[1] for g in got), **result}
    geo.write_private(folder, RESULT, result)
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the grouping join of the geography pilot once, on the 28 days held privately. Prints counts only.")
    parser.add_argument("--record", required=True, help="the signed verification record")
    parser.add_argument("--folder", required=True, help="the private folder that holds the 28 heartbeat files and their pins")
    args = parser.parse_args(argv)
    print(json.dumps(run(args.record, args.folder), indent=1))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except geo.GeoError as stop:
        sys.exit(str(stop))
