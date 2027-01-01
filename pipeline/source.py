"""Small read-only Iceberg reader for two specific public Helium tables."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from urllib.request import urlopen
import io
import json
import os
import time

from fastavro import reader
import pyarrow.fs as fs

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
RAW = CACHE / "raw"
CATALOG = "https://catalog.mobile.helium.io/api/catalog/v1/mobile/namespaces/"
DAYS = [(date(2026, 9, 7) + timedelta(days=i)).isoformat() for i in range(21)]
TABLES = {"hotspots.usage_stats": "epoch_start_timestamp_day",
          "rewards.data_transfer": "start_period_day"}
BUCKET = "mobileoracles-mainnet"
# Public configuration values documented by Helium, shared by all readers.
STORAGE = fs.S3FileSystem(
    access_key="anonymous", secret_key="anonymous",
    endpoint_override="https://helium.io", region="us-east-1",
    force_virtual_addressing=True, connect_timeout=10, request_timeout=30,
    **({"proxy_options": os.environ["HTTPS_PROXY"]} if "HTTPS_PROXY" in os.environ else {}),
)


def get_file(uri, size=None):
    if not uri.startswith(f"s3://{BUCKET}/"):
        raise ValueError("Unexpected bucket")
    key = uri.removeprefix("s3://")
    for attempt in range(3):
        try:
            with STORAGE.open_input_stream(key) as f:
                body = f.read(40_000_001)
            if len(body) > 40_000_000 or (size is not None and len(body) != size):
                raise OSError(f"File size mismatch at {uri}")
            return body
        except OSError:
            if attempt == 2:
                raise
            time.sleep(1 + attempt)


def avro(uri):
    return list(reader(io.BytesIO(get_file(uri))))


def as_date(bound):
    num = int.from_bytes(bound, "little", signed=True)
    return (date(1970, 1, 1) + timedelta(days=num)).isoformat()


def overlaps(manifest, days=DAYS):
    if manifest["partition_spec_id"] != 0:
        raise ValueError("New partition spec. Inspect it before rerunning.")
    part = manifest["partitions"][0]
    lo, hi = part.get("lower_bound"), part.get("upper_bound")
    return (lo is None or as_date(lo) <= days[-1]) and (hi is None or as_date(hi) >= days[0])


def snapshot(table):
    """Pin a catalog snapshot before looking up data files."""
    url = CATALOG + table.replace(".", "/tables/")
    with urlopen(url, timeout=30) as r:
        meta = json.load(r)["metadata"]
    current = meta["current-snapshot-id"]
    snap = next(s for s in meta["snapshots"] if s["snapshot-id"] == current)
    return {"id": str(current), "manifest_list": snap["manifest-list"]}


def index(table, snap, days=DAYS, allow_missing=False):
    """List the data files for each day. Days with no files stop the build unless allowed."""
    manifests = [m["manifest_path"] for m in avro(snap["manifest_list"]) if overlaps(m, days)]
    groups = {day: [] for day in days}
    with ThreadPoolExecutor(5) as pool:
        for rows in pool.map(avro, manifests):
            for row in rows:
                if row["status"] == 2:  # tombstone
                    continue
                data = row["data_file"]
                day = data["partition"][TABLES[table]].isoformat()
                if day not in groups:
                    continue
                if data["content"] != 0 or data["file_format"] != "PARQUET":
                    raise ValueError("Unexpected Iceberg delete file or non-Parquet data")
                groups[day].append((data["file_path"], data["file_size_in_bytes"]))
    if not allow_missing and any(not parts for parts in groups.values()):
        raise ValueError(f"Missing partitions in {table}. Check the source.")
    return groups


def download(part):
    uri, size = part
    dst = RAW / uri.removeprefix(f"s3://{BUCKET}/")
    if ".." in dst.parts or RAW not in dst.parents:
        raise ValueError("Unsafe data path")
    if dst.exists() and dst.stat().st_size == size:
        return str(dst.relative_to(CACHE))
    dst.parent.mkdir(parents=True, exist_ok=True)
    body = get_file(uri, size)
    tmp = dst.with_suffix(".tmp")
    tmp.write_bytes(body)
    tmp.replace(dst)
    return str(dst.relative_to(CACHE))


def fetch(latest=False):
    """Read pinned files by default. A fresh catalog is an explicit opt-in."""
    CACHE.mkdir(exist_ok=True)
    target = CACHE / "source.json"
    pinned = json.loads(Path(__file__).with_name("snapshots.json").read_text())
    if target.exists() and not latest:
        cached = json.loads(target.read_text())
        if all(cached[t]["id"] == pinned[t]["id"] for t in TABLES) and all(
            (CACHE / path).is_file()
            for source in cached.values() for files in source["files"].values() for path in files
        ):
            return cached
    out = {}
    for table in TABLES:
        print(f"Looking up {table} ...", flush=True)
        snap = snapshot(table) if latest else pinned[table]
        groups = index(table, snap)
        parts = [part for files in groups.values() for part in files]
        if len(parts) != len(set(parts)):
            raise ValueError("Duplicate source files")
        if sum(size for _, size in parts) > 300_000_000:
            raise ValueError("Unexpectedly large scan. Review partitions.")
        print(f"Reading {len(parts)} files for {table}", flush=True)
        with ThreadPoolExecutor(6) as pool:
            files = dict(zip(parts, pool.map(download, parts)))
        out[table] = {**snap, "files": {day: [files[p] for p in parts]
                                       for day, parts in groups.items()}}
    target.write_text(json.dumps(out, indent=2) + "\n")
    return out


if __name__ == "__main__":
    fetch()
