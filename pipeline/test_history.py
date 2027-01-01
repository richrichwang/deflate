"""Run from the repository root with python pipeline/test_history.py.

Builds a tiny fake copy of Helium's tables in memory, so no download is needed.
"""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import io
import json
import os
import signal
import subprocess
import sys
import time
import unittest

from fastavro import writer
import pyarrow as pa
import pyarrow.parquet as pq

import history
import source

START, END = date(2026, 5, 1), date(2026, 5, 3)
MAY1, MAY2, MAY3 = "2026-05-01", "2026-05-02", "2026-05-03"
UTC = timezone.utc


def parquet(rows):
    out = io.BytesIO()
    pq.write_table(pa.Table.from_pylist(rows), out)
    return out.getvalue()


def avro(name, fields, rows):
    out = io.BytesIO()
    writer(out, {"type": "record", "name": name, "fields": fields}, rows)
    return out.getvalue()


def bound(day):
    return (day - date(1970, 1, 1)).days.to_bytes(4, "little", signed=True)


def uri(table, day, scale=1):
    """Helium never edits a data file in place. Corrected numbers come as a new file."""
    return f"s3://{source.BUCKET}/{table}/{day}{'' if scale == 1 else f'-x{scale}'}.parquet"


class FakeHelium:
    """Two hotspots for three days. B stops reporting on day 3.

    snapshot_id and scale stand in for Helium publishing corrected data. With
    `changed`, only those days (0, 1, 2 ...) carry the corrected numbers and
    the rest keep their original files. `late` adds a second, later report for
    hotspot A on those days. Any address added to self.down fails like a
    broken download.
    """

    def __init__(self, missing=(), double_pay=(), days=3, snapshot_id="1", scale=1, changed=None, late=()):
        self.files, self.reads, self.down = {}, [], set()
        self.id, self.snapshot_calls = snapshot_id, 0
        missing = {tuple(m) for m in missing}
        for table, field in source.TABLES.items():
            entries = []
            for i in range(days):
                day = START + timedelta(days=i)
                if (table, i) in missing:
                    continue
                t0 = datetime(day.year, day.month, day.day, tzinfo=UTC)
                t1 = t0 + timedelta(days=1)
                keys = ["A", "B"] if i < 2 else ["A"]
                factor = scale if changed is None or i in changed else 1
                if table == history.USAGE_TABLE:
                    rows = [dict(hotspot_pubkey=k, epoch_start_timestamp=t0, epoch_end_timestamp=t1,
                                 received_timestamp=t1,
                                 rewarded_bytes_transferred_total=n * (i + 1) * factor)
                            for k, n in zip(keys, (100, 0))]
                    if i in late:      # A's corrected report, two and a half days after the day ended
                        rows.append({**rows[0], "received_timestamp": t1 + timedelta(hours=60),
                                     "rewarded_bytes_transferred_total": 100 * (i + 1) * factor + 5})
                else:
                    rows = [dict(hotspot_key=k, start_period=t0, end_period=t1, dc_transfer_reward=7,
                                 rewardable_bytes=90, price=20_000_000) for k in keys]
                    if i in double_pay:
                        rows.append(rows[0])
                path = uri(table, day, factor)
                self.files[path] = parquet(rows)
                entries.append(dict(status=1, data_file=dict(
                    content=0, file_format="PARQUET", file_path=path,
                    file_size_in_bytes=len(self.files[path]), partition={field: day})))
            part = {"type": "record", "name": "part", "fields": [
                {"name": field, "type": {"type": "int", "logicalType": "date"}}]}
            data = {"type": "record", "name": "data", "fields": [
                {"name": "content", "type": "int"}, {"name": "file_format", "type": "string"},
                {"name": "file_path", "type": "string"}, {"name": "file_size_in_bytes", "type": "long"},
                {"name": "partition", "type": part}]}
            manifest = f"s3://{source.BUCKET}/{table}/manifest.avro"
            self.files[manifest] = avro("entry", [
                {"name": "status", "type": "int"}, {"name": "data_file", "type": data}], entries)
            limits = {"type": "record", "name": "limits", "fields": [
                {"name": "lower_bound", "type": "bytes"}, {"name": "upper_bound", "type": "bytes"}]}
            self.files[f"list:{table}"] = avro("manifests", [
                {"name": "manifest_path", "type": "string"}, {"name": "partition_spec_id", "type": "int"},
                {"name": "partitions", "type": {"type": "array", "items": limits}}],
                [dict(manifest_path=manifest, partition_spec_id=0,
                      partitions=[dict(lower_bound=bound(START),
                                       upper_bound=bound(START + timedelta(days=days - 1)))])])

    def get_file(self, uri, size=None):
        self.reads.append(uri)
        if uri in self.down:
            raise OSError(f"Cannot open /Users/secret/raw/{uri}")
        return self.files[uri]

    def snapshot(self, table):
        self.snapshot_calls += 1
        return {"id": self.id, "manifest_list": f"list:{table}"}

    def data_reads(self):
        """Downloads of real data. Looking at the catalog's file lists does not count."""
        return sorted(u for u in self.reads if u.endswith(".parquet"))


class HistoryTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.out = Path(folder.name) / "history"
        for name, value in (("OUT", self.out), ("SUMMARY", Path(folder.name) / "history.json")):
            p = patch.object(history, name, value)
            p.start()
            self.addCleanup(p.stop)

    def build(self, helium, start=START, end=END, **options):
        with patch.object(source, "get_file", helium.get_file), \
             patch.object(source, "snapshot", helium.snapshot), patch("builtins.print"):
            return history.run(start, end, **options)

    def manifest(self):
        return json.loads((self.out / "manifest.json").read_text())

    def notes(self, generation=None):
        """The day notes of one generation. The current one unless named."""
        manifest = self.manifest()
        return manifest["generations"][generation or manifest["current"]]["days"]

    def day_file(self, day, generation=None):
        return self.out / (generation or self.manifest()["current"]) / f"{day}.parquet"

    def saved_rows(self, day, generation=None):
        return pq.read_table(self.day_file(day, generation)).to_pylist()

    def survey(self, helium, start=START, end=END, refresh=False):
        with patch.object(source, "get_file", helium.get_file), \
             patch.object(source, "snapshot", helium.snapshot), patch("builtins.print"):
            return history.survey(history.day_range(start, end), history.load_manifest(), refresh)

    def child(self, **config):
        """Start a build in a separate Python process, against the fake source."""
        config["root"] = str(self.out.parent)
        process = subprocess.Popen([sys.executable, __file__, "--child", json.dumps(config)],
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.addCleanup(lambda: [pipe.close() for pipe in (process.stdout, process.stderr)])
        return process

    def finish(self, process, expect=0):
        out, err = process.communicate(timeout=60)
        self.assertEqual(process.returncode, expect, err or out)
        return json.loads(out) if expect == 0 else out + err

    def wait_for(self, path, seconds=30):
        deadline = time.monotonic() + seconds
        while not Path(path).exists():
            self.assertLess(time.monotonic(), deadline, f"{path} never appeared")
            time.sleep(0.02)

    def disk(self):
        """Every file in the test folder with its exact bytes."""
        root = self.out.parent
        return {str(p.relative_to(root)): p.read_bytes() for p in root.rglob("*") if p.is_file()}

    def test_full_build(self):
        result = self.build(FakeHelium())
        self.assertEqual([d["reported"] for d in result["days"]], [2, 2, 1])
        self.assertEqual([d["with_traffic"] for d in result["days"]], [1, 1, 1])
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 300])
        self.assertEqual(result["days"][0]["total_bones"], 14)
        self.assertEqual(result["skipped"], {})

    def test_summary_has_no_hotspot_keys(self):
        self.build(FakeHelium())
        self.assertNotIn('"A"', history.SUMMARY.read_text())

    def test_second_run_downloads_nothing(self):
        first = self.build(FakeHelium())
        again = FakeHelium()
        self.assertEqual(self.build(again), first)
        self.assertEqual(again.reads, [])

    def test_problem_days_are_reported_not_hidden(self):
        helium = FakeHelium(missing={(history.USAGE_TABLE, 1)}, double_pay={2})
        result = self.build(helium)
        self.assertEqual([d["day"] for d in result["days"]], ["2026-05-01"])
        self.assertEqual(sorted(result["skipped"]), ["2026-05-02", "2026-05-03"])

    def test_failed_refresh_is_not_replaced_by_the_old_copy(self):
        self.build(FakeHelium())                                    # 1. all three days saved
        # 2. Helium's next snapshot has lost the May 2 usage partition.
        broken = dict(snapshot_id="2", missing={(history.USAGE_TABLE, 1)})
        gone = FakeHelium(**broken)
        self.assertIn(MAY2, self.build(gone, refresh=True)["skipped"])
        self.assertEqual(self.notes()[MAY2]["state"], "invalid")
        self.assertEqual(gone.data_reads(), [uri(history.REWARD_TABLE, MAY2)])   # May 1 and 3 were unchanged: copied
        later = self.build(FakeHelium(**broken))                    # 3. a normal run, same source
        self.assertNotIn(MAY2, [d["day"] for d in later["days"]])   # the old totals must not come back
        self.assertIn(MAY2, later["skipped"])
        self.assertEqual(self.notes()[MAY2]["state"], "invalid")
        # 4. A later snapshot has the partition again, with the original files.
        # Nothing needs downloading: the first build already checked those files.
        fixed = FakeHelium(snapshot_id="3")
        healed = self.build(fixed, refresh=True)
        self.assertEqual(fixed.data_reads(), [])
        self.assertEqual([d["total_bytes"] for d in healed["days"]], [100, 200, 300])
        self.assertEqual(healed["skipped"], {})
        self.assertEqual(self.notes()[MAY2]["state"], "valid")
        self.assertEqual(self.notes()[MAY2]["carried_from"], "u1-r1")
        # 5. Or Helium republishes May 2 as a corrected file: only that day is downloaded.
        corrected = FakeHelium(snapshot_id="4", scale=10, changed={1})
        result = self.build(corrected, refresh=True)
        self.assertEqual(corrected.data_reads(), sorted(uri(t, MAY2, 10) for t in source.TABLES))
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 2000, 300])

    def test_missing_usage_is_unknown_not_zero(self):
        result = self.build(FakeHelium(missing={(history.USAGE_TABLE, 1)}))
        self.assertEqual([d["day"] for d in result["days"]], [MAY1, MAY3])
        self.assertIn("no usage files", result["skipped"][MAY2])
        part, = result["partial"]
        self.assertEqual(part["coverage"], {"usage": False, "rewards": True})
        self.assertEqual((part["reported"], part["with_traffic"], part["total_bytes"]), (None,) * 3)
        self.assertEqual((part["rewarded"], part["total_bones"]), (2, 14))

    def test_missing_rewards_keeps_usage(self):
        result = self.build(FakeHelium(missing={(history.REWARD_TABLE, 1)}))
        self.assertEqual([d["day"] for d in result["days"]], [MAY1, MAY3])
        self.assertIn("no rewards files", result["skipped"][MAY2])
        part, = result["partial"]
        self.assertEqual(part["coverage"], {"usage": True, "rewards": False})
        self.assertEqual((part["reported"], part["with_traffic"], part["total_bytes"]), (2, 1, 200))
        # Unknown payouts stay unknown. They are not written down as zero.
        self.assertEqual((part["rewarded"], part["total_bones"], part["median_price_raw"]), (None,) * 3)
        self.assertEqual([r["bones"] for r in self.saved_rows(MAY2)], [None, None])
        note = self.notes()[MAY2]
        self.assertEqual((note["state"], note["usage"]["ok"], note["rewards"]["ok"]),
                         ("invalid", True, False))
        self.assertEqual(sorted(result["days"][0]), sorted(part.keys() - {"coverage"}))

    def test_a_recorded_zero_is_not_a_missing_report(self):
        result = self.build(FakeHelium(missing={(history.USAGE_TABLE, 1)}))
        # May 1: hotspot B reported, and what it reported was 0 bytes.
        self.assertEqual({r["key"]: r["bytes"] for r in self.saved_rows(MAY1)}, {"A": 100, "B": 0})
        self.assertEqual((result["days"][0]["reported"], result["days"][0]["with_traffic"]), (2, 1))
        # May 2: the usage file is missing, so B's traffic is unknown (None).
        self.assertEqual({r["key"]: r["bytes"] for r in self.saved_rows(MAY2)}, {"A": None, "B": None})
        self.assertIsNone(result["partial"][0]["total_bytes"])
        self.assertFalse(self.notes()[MAY2]["usage"]["ok"])

    def test_changed_file_is_not_reused(self):
        self.build(FakeHelium())
        fake_rows = [dict(key="Z", day=MAY2, bytes=999, bones=1, rewardable_bytes=1, price_raw=1)]
        pq.write_table(pa.Table.from_pylist(fake_rows), self.day_file(MAY2))            # altered
        may1_copy = self.day_file(MAY1).read_bytes()
        self.day_file(MAY3).write_bytes(may1_copy)                                      # swapped
        helium = FakeHelium()
        result = self.build(helium)
        self.assertEqual(helium.data_reads(),
                         sorted(uri(t, d) for t in source.TABLES for d in (MAY2, MAY3)))
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 300])

    def test_old_file_without_notes_is_downloaded_again(self):
        self.out.mkdir()
        old = self.out / f"{MAY2}.parquet"
        pq.write_table(pa.Table.from_pylist(
            [dict(key="Z", day=MAY2, bytes=999, bones=1, rewardable_bytes=1, price_raw=1)]), old)
        before = old.read_bytes()
        # Helium has nothing for May 2: the old file is not used, and not deleted either.
        gone = {(history.USAGE_TABLE, 1), (history.REWARD_TABLE, 1)}
        result = self.build(FakeHelium(missing=gone))
        self.assertEqual([d["day"] for d in result["days"]], [MAY1, MAY3])
        self.assertEqual((result["partial"], sorted(result["skipped"])), ([], [MAY2]))
        self.assertEqual(old.read_bytes(), before)
        # Once Helium has the day, a checked copy is saved in the generation's own folder.
        helium = FakeHelium()
        result = self.build(helium)
        self.assertEqual(helium.data_reads(), sorted(uri(t, MAY2) for t in source.TABLES))
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 300])

    def test_failed_refresh_stays_failed_in_the_next_run(self):
        self.build(FakeHelium())
        before = self.day_file(MAY2).read_bytes()
        # The next snapshot has a corrected May 2, and both downloads fail.
        newer = dict(snapshot_id="2", scale=10, changed={1})
        helium = FakeHelium(**newer)
        helium.down = {uri(t, MAY2, 10) for t in source.TABLES}
        self.assertIn(MAY2, self.build(helium, refresh=True)["skipped"])
        note = self.notes()[MAY2]
        self.assertEqual((note["state"], note["file"]), ("invalid", None))
        self.assertFalse(self.day_file(MAY2).exists())                    # nothing was saved for the new snapshot
        self.assertEqual(self.day_file(MAY2, "u1-r1").read_bytes(), before)   # the earlier generation is untouched
        # A later run starts from what is on disk, like a new process would.
        again = FakeHelium(**newer)
        again.down = helium.down
        result = self.build(again)
        self.assertEqual([d["day"] for d in result["days"]], [MAY1, MAY3])
        self.assertIn("could not be read", result["skipped"][MAY2])       # not the old 200 from snapshot 1
        self.assertEqual(again.snapshot_calls, 0)

    def test_crash_before_the_note_leaves_no_valid_mark(self):
        real, calls = history.save_manifest, []

        def power_cut(manifest):
            calls.append(1)
            if len(calls) > 1:     # the first call marks the days pending
                raise RuntimeError("power cut")
            real(manifest)

        with patch.object(history, "save_manifest", power_cut), self.assertRaises(RuntimeError):
            self.build(FakeHelium())
        self.assertTrue(list(self.out.glob("*/*.parquet")))   # files were saved ...
        states = {d["state"] for d in self.notes().values()}
        self.assertEqual(states, {"pending"})                 # ... but none is marked valid
        helium = FakeHelium()
        result = self.build(helium)
        self.assertEqual(len(helium.data_reads()), 6)         # so every day is downloaded again
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 300])

    def test_days_from_two_snapshots_are_never_mixed(self):
        first = self.build(FakeHelium())                      # all three days from snapshot 1
        kept = {day: self.day_file(day).read_bytes() for day in (MAY1, MAY2, MAY3)}
        # Snapshot 2 has corrected numbers (ten times larger) and no May 3 at all.
        newer = dict(snapshot_id="2", scale=10,
                     missing={(history.USAGE_TABLE, 2), (history.REWARD_TABLE, 2)})
        only_may2 = self.build(FakeHelium(**newer), start=date(2026, 5, 2), end=date(2026, 5, 2), refresh=True)
        self.assertEqual([d["total_bytes"] for d in only_may2["days"]], [2000])
        self.assertEqual(sorted(self.notes()), [MAY2])        # the refresh built the day it was asked for, no more
        helium = FakeHelium(**newer)
        result = self.build(helium)                           # a normal run over all three days
        self.assertEqual(result["snapshots"], {t: "2" for t in source.TABLES})
        self.assertEqual(result["generation"], "u2-r2")
        self.assertEqual([d["total_bytes"] for d in result["days"]], [1000, 2000])
        self.assertEqual(sorted(result["skipped"]), [MAY3])   # not the old 300 from snapshot 1
        self.assertEqual(helium.data_reads(), sorted(uri(t, MAY1, 10) for t in source.TABLES))
        # The first generation is still whole, in its own folder, checksums intact.
        self.assertEqual(sorted(self.manifest()["generations"]), ["u1-r1", "u2-r2"])
        for day, data in kept.items():
            self.assertEqual(self.day_file(day, "u1-r1").read_bytes(), data)
            self.assertEqual(history.fingerprint(self.day_file(day, "u1-r1")), self.notes("u1-r1")[day]["file"])
        proof, rows = history.evidence(START, END, "u1-r1")
        self.assertEqual([sum(r["bytes"] for r in rows[d]) for d in (MAY1, MAY2, MAY3)],
                         [d["total_bytes"] for d in first["days"]])

    def test_warm_run_does_not_ask_the_catalog(self):
        self.build(FakeHelium())
        again = FakeHelium()
        self.build(again)
        self.assertEqual((again.snapshot_calls, again.reads), (0, []))

    def test_unreadable_pin_asks_for_refresh(self):
        self.build(FakeHelium())
        self.day_file(MAY2).write_bytes(b"damaged")
        helium = FakeHelium()
        helium.down = {f"list:{t}" for t in source.TABLES}     # the pinned file lists are gone
        with self.assertRaisesRegex(RuntimeError, "--refresh"):
            self.build(helium)
        self.assertEqual(helium.snapshot_calls, 0)             # it did not guess a new snapshot

    def test_four_workers_keep_the_manifest_whole(self):
        real, inside, most = history.save_manifest, [], []

        def slow_save(manifest):
            inside.append(1)
            most.append(len(inside))
            time.sleep(0.001)
            real(manifest)
            inside.pop()

        last = START + timedelta(days=39)
        with patch.object(history, "save_manifest", slow_save):
            result = self.build(FakeHelium(days=40), end=last)
        self.assertEqual(max(most), 1)                         # never two writers at once
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100 * n for n in range(1, 41)])
        notes = self.notes()
        self.assertEqual(len(notes), 40)
        for day, note in notes.items():
            self.assertEqual(note["state"], "valid")
            self.assertEqual(note["file"], history.fingerprint(self.day_file(day)))
        self.assertEqual(list(self.out.rglob("*.tmp")), [])
        again = FakeHelium(days=40)
        self.build(again, end=last)
        self.assertEqual(again.reads, [])

    def test_dry_run_changes_nothing(self):
        # Empty cache: not even the folder is created.
        helium = FakeHelium()
        self.assertIsNone(self.build(helium, dry_run=True))
        self.assertEqual((self.disk(), self.out.exists(), helium.data_reads()), ({}, False, []))
        # Full cache, including one day that needs work.
        self.build(FakeHelium(missing={(history.REWARD_TABLE, 1)}))
        before = self.disk()
        self.assertEqual(len(before), 6)     # three days, the manifest, the lock file and the summary
        for options in ({}, {"refresh": True}):
            helium = FakeHelium(snapshot_id="2")
            self.assertIsNone(self.build(helium, dry_run=True, **options))
            self.assertEqual(self.disk(), before)
            self.assertEqual(helium.data_reads(), [])

    def test_summary_stays_clean_when_things_fail(self):
        helium = FakeHelium()
        helium.down = {uri(history.USAGE_TABLE, MAY3)}
        real = pq.write_table

        def disk_full(table, where, **options):
            if MAY2 in str(where):
                raise OSError(f"[Errno 28] No space left on device: '{where}'")
            real(table, where, **options)

        with patch.object(pq, "write_table", disk_full):
            result = self.build(helium)
        self.assertEqual([d["day"] for d in result["days"]], [MAY1])
        self.assertEqual(sorted(result["skipped"]), [MAY2, MAY3])
        self.assertEqual(result["skipped"][MAY2], "this day's file could not be saved (OSError)")
        self.assertEqual(self.notes()[MAY2]["state"], "invalid")
        text = history.SUMMARY.read_text()
        for private in ('"A"', '"B"', str(self.out.parent), "secret", ".tmp"):
            self.assertNotIn(private, text)
        self.assertEqual(json.loads(text), result)

    def test_dry_run_saves_nothing(self):
        self.assertIsNone(self.build(FakeHelium(), dry_run=True))
        self.assertEqual(list(self.out.glob("*")), [])

    def test_bad_dates_stop_early(self):
        today = date(2026, 12, 28)
        for start, end in ((END, START), (date(2025, 6, 1), END), (START, today)):
            with self.assertRaises(ValueError):
                history.day_range(start, end, today)

    def test_default_range_is_153_days(self):
        self.assertEqual(len(history.day_range(date(2026, 5, 1), date(2026, 9, 30),
                                               date(2026, 12, 28))), 153)

    # ---------------------------------------------------------------- generations

    def test_refresh_with_nothing_new_downloads_nothing(self):
        first = self.build(FakeHelium())
        again = FakeHelium()                                   # Helium's current snapshot is still number 1
        self.assertEqual(self.build(again, refresh=True), first)
        self.assertEqual((again.snapshot_calls, again.data_reads()), (2, []))   # it asked, and nothing had changed
        self.assertEqual(sorted(self.manifest()["generations"]), ["u1-r1"])

    def test_refresh_copies_unchanged_days_and_downloads_changed_ones(self):
        self.build(FakeHelium())
        newer = FakeHelium(snapshot_id="2", scale=10, changed={2})      # only May 3 was corrected
        plan = self.survey(newer, refresh=True)
        self.assertEqual((plan["generation"], plan["previous"], plan["known"]), ("u2-r2", "u1-r1", False))
        self.assertEqual((plan["reuse"], plan["carry"], plan["download"]),
                         ([], {MAY1: "u1-r1", MAY2: "u1-r1"}, {MAY3: "changed"}))
        self.assertEqual(plan["bytes"], sum(len(newer.files[uri(t, MAY3, 10)]) for t in source.TABLES))
        self.assertEqual(plan["copied"], sum(self.notes()[d]["file"]["size"] for d in (MAY1, MAY2)))
        self.assertEqual(newer.data_reads(), [])               # a survey reads file lists only
        result = self.build(newer, refresh=True)
        self.assertEqual(newer.data_reads(), sorted(uri(t, MAY3, 10) for t in source.TABLES))
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 3000])
        self.assertEqual(result["carried"], [MAY1, MAY2])
        self.assertEqual(self.day_file(MAY1).read_bytes(), self.day_file(MAY1, "u1-r1").read_bytes())
        self.assertNotEqual(self.day_file(MAY3).read_bytes(), self.day_file(MAY3, "u1-r1").read_bytes())
        self.assertEqual(sum(r["bytes"] for r in self.saved_rows(MAY3, "u1-r1")), 300)   # the old version is still readable

    def test_a_damaged_copy_in_an_old_generation_is_not_carried(self):
        self.build(FakeHelium())
        self.day_file(MAY1).write_bytes(b"damaged")
        newer = FakeHelium(snapshot_id="2")
        plan = self.survey(newer, refresh=True)
        self.assertEqual((plan["carry"], plan["download"]), ({MAY2: "u1-r1", MAY3: "u1-r1"}, {MAY1: "changed"}))
        result = self.build(newer, refresh=True)
        self.assertEqual(newer.data_reads(), sorted(uri(t, MAY1) for t in source.TABLES))
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 300])

    def test_the_plan_names_reuse_gaps_and_reasons(self):
        fresh = self.survey(FakeHelium(missing={(history.USAGE_TABLE, 1)}))
        self.assertEqual((fresh["reuse"], fresh["download"]), ([], {MAY1: "new", MAY2: "new", MAY3: "new"}))
        self.assertEqual(fresh["gaps"], {MAY2: ["usage"]})
        self.assertFalse(self.out.exists())                    # still nothing on disk
        self.build(FakeHelium(missing={(history.USAGE_TABLE, 1)}))
        self.day_file(MAY3).write_bytes(b"damaged")
        plan = self.survey(FakeHelium(missing={(history.USAGE_TABLE, 1)}))
        self.assertEqual((plan["reuse"], plan["download"]), ([MAY1], {MAY2: "invalid", MAY3: "damaged"}))
        printed = []
        with patch("builtins.print", lambda *a, **k: printed.append(" ".join(map(str, a)))):
            history.describe([MAY1, MAY2, MAY3], plan)
        text = "\n".join(printed)
        for phrase in ("3 days asked for, 1 already saved", "Snapshot generation u1-r1 (already in the cache)",
                       "for 2 days", "1 it failed a check last time", "1 the saved file no longer matches its checksum",
                       f"Gap at the source: {MAY2} has no usage files"):
            self.assertIn(phrase, text)

    def test_evidence_needs_a_named_generation_and_never_blends_two(self):
        self.build(FakeHelium())
        newer = dict(snapshot_id="2", scale=10, missing={(history.USAGE_TABLE, 1)})
        self.build(FakeHelium(**newer), refresh=True)
        with self.assertRaisesRegex(ValueError, "Say which snapshot generation.*u1-r1, u2-r2"):
            history.evidence(START, END)
        with self.assertRaisesRegex(ValueError, "No generation called u9-r9"):
            history.evidence(START, END, "u9-r9")
        proof, rows = history.evidence(START, END, "u2-r2")
        self.assertEqual(proof["snapshots"], {t: "2" for t in source.TABLES})
        self.assertEqual([proof["days"][d]["state"] for d in (MAY1, MAY2, MAY3)], ["complete", "rewards only", "complete"])
        # May 2 usage is unknown in generation 2. Generation 1's 200 is not borrowed to fill it.
        self.assertEqual([r["bytes"] for r in rows[MAY2]], [None, None])
        self.assertEqual(sum(r["bytes"] for r in rows[MAY1]), 1000)
        old, old_rows = history.evidence(START, END, "u1-r1")
        self.assertEqual([old["days"][d]["state"] for d in (MAY1, MAY2, MAY3)], ["complete"] * 3)
        self.assertEqual(sum(r["bytes"] for r in old_rows[MAY2]), 200)
        # A file that no longer matches its checksum is reported missing, with no rows.
        self.day_file(MAY3, "u1-r1").write_bytes(b"damaged")
        proof, rows = history.evidence(START, END, "u1-r1")
        self.assertEqual((proof["days"][MAY3]["state"], proof["days"][MAY3]["sha256"], MAY3 in rows), ("missing", None, False))

    def test_arrival_time_of_the_kept_report_is_saved(self):
        self.build(FakeHelium(late={1}))
        on_time = datetime(2026, 5, 2, tzinfo=UTC)
        self.assertEqual({r["key"]: r["received"] for r in self.saved_rows(MAY1)}, {"A": on_time, "B": on_time})
        may2 = {r["key"]: r for r in self.saved_rows(MAY2)}
        self.assertEqual(may2["A"]["bytes"], 205)              # the later report wins, as in ingest.py
        self.assertEqual(may2["A"]["received"], datetime(2026, 5, 3, tzinfo=UTC) + timedelta(hours=60))
        self.assertEqual(may2["B"]["received"], datetime(2026, 5, 3, tzinfo=UTC))
        # No usage table: nobody's arrival is known.
        self.build(FakeHelium(snapshot_id="2", missing={(history.USAGE_TABLE, 1)}), refresh=True)
        self.assertEqual([r["received"] for r in self.saved_rows(MAY2)], [None, None])

    # ---------------------------------------------------------------- damaged notes

    def test_damaged_notes_mean_nothing_is_trusted(self):
        first = self.build(FakeHelium())
        good = (self.out / "manifest.json").read_text()
        wrong_folder = json.loads(good)
        wrong_folder["generations"]["u7-r7"] = wrong_folder["generations"].pop("u1-r1")
        wrong_folder["current"] = "u7-r7"
        old_format = {"version": 1, "pin": None, "days": {}}
        for damaged in (good[:len(good) // 2], "[]", "null", json.dumps(old_format), json.dumps(wrong_folder),
                        json.dumps({**json.loads(good), "current": "u5-r5"}),
                        json.dumps({**json.loads(good), "generations": {"u1-r1": {"pin": {}, "days": []}}})):
            (self.out / "manifest.json").write_text(damaged)
            self.assertEqual(history.load_manifest(), history.empty_manifest())
            helium = FakeHelium()
            self.assertEqual(self.build(helium), first)
            self.assertEqual(len(helium.data_reads()), 6)      # every day checked again from the source
        # Notes that are the right shape but hold nonsense for one day: only that day is rebuilt.
        manifest = json.loads((self.out / "manifest.json").read_text())
        manifest["generations"]["u1-r1"]["days"][MAY2] = "valid"
        (self.out / "manifest.json").write_text(json.dumps(manifest))
        helium = FakeHelium()
        self.assertEqual(self.build(helium), first)
        self.assertEqual(helium.data_reads(), sorted(uri(t, MAY2) for t in source.TABLES))

    # ---------------------------------------------------------------- one writer at a time

    def test_a_leftover_lock_file_is_not_a_lock(self):
        self.out.mkdir()
        (self.out / ".lock").write_text("process 999999, started long ago")
        (self.out / "manifest.tmp").write_text("{ half a file")
        result = self.build(FakeHelium())
        self.assertEqual([d["total_bytes"] for d in result["days"]], [100, 200, 300])
        self.assertEqual(list(self.out.rglob("*.tmp")), [])    # the dead run's half-written file is gone
        self.assertIn(f"process {os.getpid()}", (self.out / ".lock").read_text())

    def test_a_held_lock_stops_a_second_build_but_not_a_dry_run(self):
        self.build(FakeHelium())
        before = self.disk()
        with history.cache_lock():
            with self.assertRaisesRegex(history.Busy, "Another history build is using this cache.*Nothing was changed"):
                self.build(FakeHelium(snapshot_id="2", scale=10), refresh=True)
            started = time.monotonic()
            with self.assertRaises(history.Busy):
                self.build(FakeHelium(), wait=0.4)
            self.assertGreaterEqual(time.monotonic() - started, 0.4)      # it waited as asked, then gave up
            self.assertIsNone(self.build(FakeHelium(snapshot_id="2"), dry_run=True, refresh=True))
            self.assertEqual(self.disk(), before)
        self.assertEqual(self.build(FakeHelium())["generation"], "u1-r1")   # released: the next build runs

    def test_second_process_exits_clearly_and_leaves_the_first_intact(self):
        gate = str(self.out.parent / "gate")
        first = self.child(gate=gate)
        self.wait_for(gate + ".reached")                       # the first build holds the lock, mid-download
        during = self.disk()
        message = self.finish(self.child(fake=dict(snapshot_id="2", scale=10), options=dict(refresh=True)), expect=3)
        self.assertIn("Another history build is using this cache", message)
        self.assertIn(f"process {first.pid}", message)
        self.assertEqual(self.disk(), during)                  # the second process changed nothing at all
        Path(gate).touch()
        done = self.finish(first)
        self.assertEqual((done["totals"], done["generation"], done["skipped"]), ([100, 200, 300], "u1-r1", {}))
        self.assertEqual({n["state"] for n in self.notes().values()}, {"valid"})
        self.assertEqual(sorted(self.manifest()["generations"]), ["u1-r1"])

    def test_a_waiting_process_sees_the_first_ones_work_not_a_stale_copy(self):
        gate = str(self.out.parent / "gate")
        first = self.child(gate=gate)
        self.wait_for(gate + ".reached")
        second = self.child(options=dict(wait=30))             # same days, willing to wait
        time.sleep(0.5)
        self.assertIsNone(second.poll())                       # still waiting, not failed and not writing
        Path(gate).touch()
        self.assertEqual(self.finish(first)["totals"], [100, 200, 300])
        late = self.finish(second)
        # Had it read the notes before waiting, it would have seen an empty cache,
        # downloaded all six files again and written its old picture over the first run's.
        self.assertEqual((late["reads"], late["snapshot_calls"], late["totals"]), ([], 0, [100, 200, 300]))
        self.assertEqual({n["state"] for n in self.notes().values()}, {"valid"})

    def test_a_killed_build_leaves_no_lock_and_no_false_valid_mark(self):
        gate = str(self.out.parent / "gate")
        first = self.child(gate=gate, gate_on=MAY2)            # May 1 and 3 finish, May 2 hangs mid-download
        self.wait_for(gate + ".reached")
        deadline = time.monotonic() + 30
        while {self.notes().get(d, {}).get("state") for d in (MAY1, MAY3)} != {"valid"}:
            self.assertLess(time.monotonic(), deadline)
            time.sleep(0.02)
        first.send_signal(signal.SIGKILL)                      # no cleanup code gets to run
        first.wait(timeout=30)
        self.assertTrue((self.out / ".lock").exists())         # the file is left behind ...
        states = {day: note["state"] for day, note in self.notes().items()}
        self.assertEqual(states, {MAY1: "valid", MAY2: "pending", MAY3: "valid"})
        self.assertFalse(history.SUMMARY.exists())             # no summary was published for the unfinished run
        (self.out / "u1-r1" / f"{MAY2}.tmp").write_bytes(b"half a day")
        after = self.finish(self.child())                      # ... and the next run starts at once
        self.assertEqual(after["reads"], sorted(uri(t, MAY2) for t in source.TABLES))
        self.assertEqual((after["totals"], after["skipped"]), ([100, 200, 300], {}))
        self.assertEqual(list(self.out.rglob("*.tmp")), [])

    def test_missing_partition_across_a_refresh_and_a_separate_restart(self):
        broken = dict(snapshot_id="2", missing=[[history.USAGE_TABLE, 1]])
        built = self.finish(self.child())                                             # process 1: full build
        refreshed = self.finish(self.child(fake=broken, options=dict(refresh=True)))  # process 2: May 2 usage is gone
        restarted = self.finish(self.child(fake=broken))                              # process 3: an ordinary restart
        self.assertEqual(built["totals"], [100, 200, 300])
        for result in (refreshed, restarted):
            self.assertEqual((result["totals"], result["generation"]), ([100, 300], "u2-r2"))
            self.assertIn("no usage files", result["skipped"][MAY2])
            # Payments for May 2 are kept. Its traffic is unknown, which is not the same as none.
            self.assertEqual(result["partial"], [{"day": MAY2, "total_bytes": None, "reported": None, "total_bones": 14,
                                                  "coverage": {"usage": False, "rewards": True}}])
        self.assertEqual(refreshed["reads"], [uri(history.REWARD_TABLE, MAY2)])
        self.assertEqual((restarted["reads"], restarted["snapshot_calls"]), ([uri(history.REWARD_TABLE, MAY2)], 0))
        # Three different facts, kept apart on disk:
        self.assertEqual({r["key"]: r["bytes"] for r in self.saved_rows(MAY1)}, {"A": 100, "B": 0})        # B reported 0
        self.assertEqual({r["key"]: r["bytes"] for r in self.saved_rows(MAY2)}, {"A": None, "B": None})    # unknown
        self.assertEqual([r["key"] for r in self.saved_rows(MAY3)], ["A"])                                 # B sent no report
        self.assertEqual({r["key"]: r["bones"] for r in self.saved_rows(MAY2)}, {"A": 7, "B": 7})
        # Nothing anywhere records B as shut down. A missing row is only a missing row.
        text = history.SUMMARY.read_text() + (self.out / "manifest.json").read_text()
        for word in ("shutdown", "shut down", "offline", "quit", "churn"):
            self.assertNotIn(word, text.lower())
        # Generation 1 still holds its own complete May 2.
        self.assertEqual(sum(r["bytes"] for r in self.saved_rows(MAY2, "u1-r1")), 200)


def child(config):
    """One build in its own process. Used by the tests above through --child."""
    cfg = json.loads(config)
    root = Path(cfg["root"])
    history.OUT, history.SUMMARY = root / "history", root / "history.json"
    helium = FakeHelium(**cfg.get("fake", {}))
    gate, real = cfg.get("gate"), helium.get_file

    def get_file(uri, size=None):
        if gate and uri.endswith(".parquet") and cfg.get("gate_on", "") in uri:
            Path(gate + ".reached").touch()
            while not Path(gate).exists():
                time.sleep(0.02)
        return real(uri, size)

    source.get_file, source.snapshot = get_file, helium.snapshot
    try:
        with patch("builtins.print"):
            result = history.run(START, END, **cfg.get("options", {}))
    except history.Busy as busy:
        print(busy)
        sys.exit(3)
    json.dump({"reads": helium.data_reads(), "snapshot_calls": helium.snapshot_calls, "generation": result["generation"],
               "totals": [d["total_bytes"] for d in result["days"]], "skipped": result["skipped"],
               "partial": [{"day": p["day"], "total_bytes": p["total_bytes"], "reported": p["reported"],
                            "total_bones": p["total_bones"], "coverage": p["coverage"]} for p in result["partial"]]},
              sys.stdout)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--child"]:
        child(sys.argv[2])
    else:
        unittest.main()
