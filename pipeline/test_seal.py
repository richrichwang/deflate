"""Checks for seal.py and for the rule that nothing else touches the reserved days. No network.

    python pipeline/test_seal.py
"""
from datetime import date
from pathlib import Path
from unittest.mock import patch
import hashlib
import json
import os
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import history
import seal
import source

ROOT = Path(__file__).resolve().parent.parent
PINS = {t: {"id": str(n), "manifest_list": f"s3://{source.BUCKET}/{t}/list.avro"} for n, t in enumerate(history.TABLES, 1)}
FIRST, LAST = history.RESERVED


class Helium:
    """A made-up source: one file per table per day, except one day with no payments file."""
    def __init__(self, no_rewards=("2026-10-07",)):
        self.no_rewards, self.asked, self.listed = set(no_rewards), [], 0

    def body(self, uri):
        return ("bytes of " + uri).encode() * 3

    def index(self, table, snap, days, allow_missing=False):
        self.listed += 1
        side = dict(zip(history.TABLES, history.SIDES))[table]
        return {d: [] if side == "rewards" and d in self.no_rewards else
                [(f"s3://{source.BUCKET}/{side}/{d}.parquet", len(self.body(f"s3://{source.BUCKET}/{side}/{d}.parquet")))] for d in days}

    def get_file(self, uri, size=None):
        self.asked.append(uri)
        body = self.body(uri)
        if size is not None and len(body) != size:
            raise OSError("File size mismatch")
        return body


class Sealed(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cache = Path(self.tmp.name) / ".cache"
        self.summary = Path(self.tmp.name) / "sealed.json"
        self.helium = Helium()
        self.patches = [patch.object(source, "CACHE", self.cache), patch.object(seal, "SUMMARY", self.summary),
                        patch.object(source, "index", self.helium.index), patch.object(source, "get_file", self.helium.get_file),
                        patch("builtins.print")]
        for p in self.patches:
            p.start()
        self.folder = self.cache / "sealed" / history.generation({t: PINS[t]["id"] for t in history.TABLES})

    def tearDown(self):
        for p in self.patches:
            p.stop()
        for folder in (self.cache / "sealed").glob("*/") if (self.cache / "sealed").exists() else []:
            os.chmod(folder, 0o700)                      # so the temporary folder can be removed
        self.tmp.cleanup()

    def go(self, start=FIRST, end=date(2026, 10, 9)):
        return seal.fetch(PINS, start, end, today=date(2026, 12, 29))

    def test_the_block_is_the_one_in_the_frozen_protocol(self):
        protocol = json.loads((ROOT / "research" / "protocol.json").read_text())["evaluation"]
        self.assertEqual([d.isoformat() for d in history.RESERVED], [protocol["decisions"][0], protocol["persistenceThrough"]])

    def test_files_are_copied_byte_for_byte_and_the_folder_is_locked(self):
        out = self.go()
        self.assertEqual([out["days"], out["files"], out["downloaded_files"], out["kept_files"]], [5, 9, 9, 0])
        self.assertEqual(stat.S_IMODE(self.folder.stat().st_mode), 0)           # nobody can list or open it
        self.assertFalse(os.access(self.folder, os.R_OK | os.X_OK))
        os.chmod(self.folder, 0o700)
        saved = self.folder / "usage" / "2026-10-05-0.parquet"
        self.assertEqual(saved.read_bytes(), self.helium.body(f"s3://{source.BUCKET}/usage/2026-10-05.parquet"))
        ledger = json.loads(seal.ledger_path(self.folder.name).read_text())
        entry = next(e for e in ledger["files"] if e["day"] == "2026-10-05" and e["side"] == "usage")
        self.assertEqual(entry["sha256"], hashlib.sha256(saved.read_bytes()).hexdigest())
        self.assertEqual(out["bytes"], sum(e["bytes"] for e in ledger["files"]))

    def test_a_day_with_no_payments_file_is_listed_as_missing_and_nothing_is_made_up_for_it(self):
        out = self.go()
        self.assertEqual(out["missing"], {"2026-10-07": ["rewards"]})
        os.chmod(self.folder, 0o700)
        self.assertTrue((self.folder / "usage" / "2026-10-07-0.parquet").exists())      # its usage is kept
        self.assertFalse((self.folder / "rewards" / "2026-10-07-0.parquet").exists())   # no empty stand-in file

    def test_what_is_shared_holds_totals_and_one_checksum_only(self):
        self.go()
        shared = json.loads(self.summary.read_text())
        self.assertEqual(set(shared), {"what", "snapshots", "start", "end", "days", "files", "bytes", "missing", "sealed_on",
                                       "ledger_sha256", "contents_opened"})
        self.assertIs(shared["contents_opened"], False)
        text = self.summary.read_text()
        self.assertNotIn("s3://", text)
        self.assertNotIn(".parquet", text)
        self.assertNotIn("2026-10-06", text)                                     # no per-day line for a day that has its files

    def test_only_reserved_days_are_handled_and_nothing_is_fetched_otherwise(self):
        for start, end in [(date(2026, 10, 4), date(2026, 10, 6)), (date(2026, 12, 19), date(2026, 12, 21)), (date(2026, 9, 7), date(2026, 9, 8))]:
            with self.assertRaisesRegex(ValueError, "only handles the reserved days"):
                seal.fetch(PINS, start, end)
        self.assertEqual([self.helium.listed, self.helium.asked], [0, []])

    def test_a_second_run_downloads_nothing_and_verify_passes_then_catches_a_change(self):
        self.go()
        asked = len(self.helium.asked)
        again = self.go()
        self.assertEqual([len(self.helium.asked), again["kept_files"], again["downloaded_files"]], [asked, 9, 0])
        self.assertEqual(seal.verify(), [])
        self.assertEqual(stat.S_IMODE(self.folder.stat().st_mode), 0)           # locked again after checking
        os.chmod(self.folder, 0o700)
        target = self.folder / "rewards" / "2026-10-08-0.parquet"
        os.chmod(target, 0o600)
        target.write_bytes(b"x" + target.read_bytes()[1:])
        os.chmod(self.folder, 0o000)
        self.assertEqual(seal.verify(), ["2026-10-08 rewards: file has changed"])
        self.assertEqual(stat.S_IMODE(self.folder.stat().st_mode), 0)

    def test_a_file_of_the_wrong_size_stops_the_run_and_the_folder_is_still_locked(self):
        real = self.helium.index
        # The manifest promises one more byte than the file for October 6 really has.
        wrong = lambda *a, **k: {d: [(u, size + 1) for u, size in files] if d == "2026-10-06" else files for d, files in real(*a, **k).items()}
        with patch.object(source, "index", wrong), self.assertRaises(OSError):
            self.go()
        self.assertEqual(stat.S_IMODE(self.folder.stat().st_mode), 0)
        self.assertFalse(self.summary.exists())                                  # nothing is claimed as sealed

    def test_the_sealing_code_cannot_open_a_file(self):
        code = (Path(__file__).parent / "seal.py").read_text()
        for word in ("pyarrow", "pq.", "read_table", "ingest", "source_rows", "summarize"):
            self.assertNotIn(word, code)

    def test_the_cli_needs_online_and_the_plan_contacts_nothing(self):
        import subprocess
        run = lambda *a: subprocess.run([sys.executable, str(Path(__file__).parent / "seal.py"), *a], capture_output=True, text=True,
                                        env={**os.environ, "HTTPS_PROXY": "http://127.0.0.1:9"})
        refused = run("fetch")
        self.assertNotEqual(refused.returncode, 0)
        self.assertIn("Add --online", refused.stderr)
        plan = run("plan")
        self.assertEqual(plan.returncode, 0)
        self.assertIn("77 days, 2026-10-05 to 2026-12-20", plan.stdout)


class EverythingElseStaysOut(unittest.TestCase):
    def test_the_history_builder_refuses_reserved_days_before_touching_anything(self):
        with patch.object(history, "load_manifest", side_effect=AssertionError("the cache was read")), \
             patch.object(history, "cache_lock", side_effect=AssertionError("the cache was locked")), \
             patch.object(source, "index", side_effect=AssertionError("the source was asked")):
            for start, end in [(date(2026, 10, 4), date(2026, 10, 5)), (date(2026, 11, 1), date(2026, 11, 2)), (date(2026, 12, 20), date(2026, 12, 22))]:
                with self.assertRaisesRegex(ValueError, "reserved evaluation block"):
                    history.run(start, end, named=PINS)
                with self.assertRaisesRegex(ValueError, "reserved evaluation block"):
                    history.evidence(start, end, "u1-r2")

    def test_days_on_either_side_of_the_block_are_not_refused(self):
        history.keep_out_of_reserved(["2026-10-04"])
        history.keep_out_of_reserved(["2026-12-21"])
        with self.assertRaises(ValueError):
            history.keep_out_of_reserved(["2026-10-04", "2026-10-05"])
        # 2026-12-30, second review: a plain True used to open the block. It no longer does (pipeline/test_authorize.py).
        with self.assertRaises(ValueError):
            history.keep_out_of_reserved(["2026-10-05"], True)

    def test_a_dry_run_may_list_the_block_because_it_opens_nothing(self):
        seen = []
        with patch.object(history, "survey", lambda days, *a, **k: seen.append(days) or {"reuse": [], "generation": "g", "known": False, "previous": None,
                                                                                         "carry": {}, "download": {}, "gaps": {}}), \
             patch.object(history, "load_manifest", lambda: history.empty_manifest()), patch("builtins.print"):
            history.run(date(2026, 10, 5), date(2026, 10, 6), dry_run=True, named=PINS)
        self.assertEqual(seen, [["2026-10-05", "2026-10-06"]])


if __name__ == "__main__":
    unittest.main()
