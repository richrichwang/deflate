"""Rebuild the private daily table and publish aggregate checks only."""
from datetime import datetime, timedelta, timezone
import argparse
import json
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

from source import CACHE, DAYS, fetch

SCHEMA = pa.schema([("key", pa.string()), ("day", pa.string()),
                    ("bytes", pa.int64()), ("bones", pa.int64()),
                    ("rewardable_bytes", pa.int64()), ("price_raw", pa.int64())])
USAGE = ["hotspot_pubkey", "epoch_start_timestamp", "epoch_end_timestamp",
         "received_timestamp", "rewarded_bytes_transferred_total"]
REWARDS = ["hotspot_key", "start_period", "end_period", "dc_transfer_reward",
           "rewardable_bytes", "price"]


def source_rows(parts, columns, day):
    begin = datetime.fromisoformat(day).replace(tzinfo=timezone.utc)
    end = begin + timedelta(days=1)
    for part in parts:
        # A cached file path, or a file already held in memory (see history.py).
        table = pq.ParquetFile(part if hasattr(part, "read") else CACHE / part).read(columns=columns)
        for row in zip(*(table[c].to_pylist() for c in columns)):
            if not row[0] or row[1:3] != (begin, end):
                raise ValueError(f"Invalid key or UTC interval on {day}")
            yield row


def reduce_usage(rows):
    """Latest received report wins. A missing report never counts as zero.

    Two different amounts with the same timestamp cannot be ordered, so they
    stop the run. Every timestamp a hotspot has used is remembered, not only
    its latest, so the answer is the same whatever order the rows arrive in.
    (Until 2026-12-30 only the latest was compared, and a conflict that came
    after a newer report slipped through.)"""
    seen = {}
    duplicates = 0
    for key, _, _, timestamp, amount in rows:
        if amount is None or amount < 0 or timestamp is None:
            raise ValueError("Invalid usage row")
        versions = seen.setdefault(key, {})
        if versions:
            duplicates += 1
        if versions.setdefault(timestamp, amount) != amount:
            raise ValueError("Conflicting reports at the same time")
    return {key: versions[max(versions)] for key, versions in seen.items()}, duplicates


def reduce_rewards(rows):
    """Require one payment record per hotspot and UTC day for this window."""
    rewards = {}
    for key, _, _, bones, amount, price in rows:
        if key in rewards:
            raise ValueError("Unexpected repeated payment. Check before aggregating.")
        if any(x is None or x < 0 for x in (bones, amount, price)):
            raise ValueError("Invalid payment record")
        rewards[key] = bones, amount, price
    return rewards


def combine(day, usage, rewards):
    # A full outer join preserves sites observed in just one source.
    return [dict(zip(SCHEMA.names, (key, day, usage.get(key),
                                    *rewards.get(key, (None, None, None)))))
            for key in sorted(usage.keys() | rewards.keys())]


def run(latest=False):
    sources = fetch(latest=latest)
    audit = {"source": "Helium Mobile", "timezone": "UTC",
             "snapshots": {t: s["id"] for t, s in sources.items()}, "days": []}
    temp = CACHE / "daily.tmp"
    active, total = [], {}
    with pq.ParquetWriter(temp, SCHEMA, compression="zstd") as writer:
        for n, day in enumerate(DAYS):
            ufiles = sources["hotspots.usage_stats"]["files"][day]
            rfiles = sources["rewards.data_transfer"]["files"][day]
            usage, dupes = reduce_usage(source_rows(ufiles, USAGE, day))
            rewards = reduce_rewards(source_rows(rfiles, REWARDS, day))
            common = usage.keys() & rewards.keys()
            active.append(set(usage))
            if n < 14:
                for k, b in usage.items():
                    total[k] = total.get(k, 0) + b
            audit["days"].append({
                "day": day, "reported": len(usage), "rewarded": len(rewards),
                "both": len(common), "usage_only": len(usage) - len(common),
                "rewards_only": len(rewards) - len(common), "duplicate_reports": dupes,
                "recorded_zero": sum(b == 0 for b in usage.values()),
                "different_byte_counts": sum(usage[k] != rewards[k][1] for k in common),
                "total_bytes": sum(usage.values()),
                "total_bones": sum(v[0] for v in rewards.values()),
                "total_rewardable_bytes": sum(v[1] for v in rewards.values())})
            writer.write_table(pa.Table.from_pylist(combine(day, usage, rewards), schema=SCHEMA))
    history = set.intersection(*active[:14])
    eligible = {k for k in history if total[k] > 0}
    reveal = set.intersection(*active[14:])
    audit["cohort"] = {"complete_history": len(history), "eligible": len(eligible),
                       "eligible_with_full_reveal": len(eligible & reveal)}
    temp.replace(CACHE / "daily.parquet")
    Path(__file__).with_name("audit.json").write_text(json.dumps(audit, indent=2) + "\n")
    print(audit["cohort"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--latest", action="store_true",
                        help="Use current catalog snapshots for the same 21 dates.")
    run(parser.parse_args().latest)
