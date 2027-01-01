"""Run from the repository root with python pipeline/test_panel.py.

Uses the fake Helium from test_history.py. No download, no real hotspot.
"""
from datetime import date
from pathlib import Path
from unittest.mock import patch
import json
import shutil
import subprocess
import unittest

from datetime import datetime, timedelta, timezone

import history
import overlap
import panel
import source
from test_history import END, MAY2, START, FakeHelium, HistoryTests

ROOT = Path(__file__).resolve().parent.parent
SALT = b"a fixed salt for tests"


class PanelTests(HistoryTests):
    """Inherits the temporary cache folder. The history tests themselves are
    not repeated here (see load_tests at the bottom)."""

    def export(self, generation="u1-r1", salt=SALT):
        return panel.build(START, END, generation, salt)

    def test_a_panel_keeps_unknown_zero_and_absent_apart(self):
        self.build(FakeHelium())
        made = self.export()
        self.assertEqual((made["format"], made["kind"], made["source"]), ("signal-panel-2", "history", [True] * 3))
        # The file says plainly what its arrival times are, and does not claim more.
        self.assertEqual((made["availability"], made["revisionsKept"], made["rewards"]), ("received", False, [True] * 3))
        self.assertIn("not when it was published", made["provenance"]["limits"])
        a, b = panel.alias("A", SALT), panel.alias("B", SALT)
        rows = {site["id"]: site for site in made["sites"]}
        self.assertEqual(rows[a]["bytes"], [100, 200, 300])
        self.assertEqual(rows[b]["bytes"], [0, 0, None])       # two recorded zeros, then no report at all
        self.assertEqual(rows[a]["arrived"], [1, 2, 3])        # each report was in by the next morning
        self.assertEqual([site["id"] for site in made["sites"]], sorted(rows))

    def test_a_day_without_checked_usage_has_no_source(self):
        self.build(FakeHelium())
        self.build(FakeHelium(snapshot_id="2", missing={(history.USAGE_TABLE, 1)}), refresh=True)
        made = self.export("u2-r2")
        self.assertEqual(made["source"], [True, False, True])
        self.assertEqual([site["bytes"][1] for site in made["sites"]], [None, None])     # not generation 1's 200 and 0
        self.assertEqual(made["provenance"]["day_states"], {"complete": 2, "rewards only": 1})
        self.assertEqual(made["provenance"]["snapshots"], {t: "2" for t in source.TABLES})
        self.assertEqual(self.export("u1-r1")["source"], [True] * 3)
        with self.assertRaisesRegex(ValueError, "Say which snapshot generation"):
            panel.build(START, END, None, SALT)

    def test_a_late_report_carries_its_arrival_day(self):
        self.build(FakeHelium(late={1}))
        made = self.export()
        a = next(site for site in made["sites"] if site["id"] == panel.alias("A", SALT))
        # May 2 is day 1. Its kept report arrived 60 hours after the day ended:
        # midday on May 5, so the first morning that could see it is May 6 (day 5).
        self.assertEqual((a["bytes"][1], a["arrived"]), (205, [1, 5, 3]))

    def test_no_hotspot_key_or_path_leaves_the_cache(self):
        self.build(FakeHelium())
        made = self.export()
        text = json.dumps(made)
        for private in ('"A"', '"B"', str(self.out.parent), "pubkey", "hotspot_key"):
            self.assertNotIn(private, text)
        self.assertEqual(made, self.export())                              # the same salt gives the same aliases
        self.assertNotEqual({s["id"] for s in made["sites"]}, {s["id"] for s in self.export(salt=b"another salt")["sites"]})
        self.assertRegex(made["sites"][0]["id"], r"^h[0-9a-f]{12}$")
        # The salt file is made once, privately, and then reused.
        salt_file = self.out.parent / "panel.salt"
        first = panel.load_salt(salt_file)
        self.assertEqual((len(first), panel.load_salt(salt_file), salt_file.stat().st_mode & 0o077), (16, first, 0))
        # Writing anywhere but the cache is refused.
        with patch.object(source, "CACHE", self.out.parent), patch("builtins.print"):
            written = panel.run(START, END, "u1-r1", salt=SALT)
            # Changed 2026-12-30: run() writes site by site and returns the header with a site count, not the whole panel.
            on_disk = json.loads((self.out.parent / "panel.json").read_text())
            self.assertEqual(on_disk, self.export())
            self.assertEqual(written, {**{k: v for k, v in on_disk.items() if k != "sites"}, "sites": len(on_disk["sites"])})
            with self.assertRaisesRegex(ValueError, "only be written inside .cache"):
                panel.run(START, END, "u1-r1", out=ROOT / "dist" / "panel.json", salt=SALT)
        self.assertFalse((ROOT / "dist" / "panel.json").exists())

    def test_export_reads_the_cache_only(self):
        self.build(FakeHelium())

        def network(*_, **__):
            raise AssertionError("an export must not go to the network")

        with patch.object(source, "get_file", network), patch.object(source, "snapshot", network), \
             patch.object(source, "index", network):
            self.assertEqual(len(self.export()["sites"]), 2)

    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_the_benchmark_reads_the_exported_panel(self):
        self.build(FakeHelium(late={1}))
        self.build(FakeHelium(snapshot_id="2", missing={(history.USAGE_TABLE, 1)}), refresh=True)
        script = ("const W=require(process.argv[1]),fs=require('fs');"
                  "const p=W.loadPanel(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));"
                  "const v=W.asOf(p,2);"
                  "console.log(JSON.stringify({kind:p.kind,days:p.days.length,sites:p.sites.length,source:p.source,"
                  "late:v.late,stale:v.stale,basis:W.basis(p).label,seen:v.sites.map(s=>s.bytes),"
                  "later:W.asOf(p,3).sites.map(s=>s.bytes[1]),"
                  "now:p.sites.map(s=>s.bytes[1])}))")
        for generation, expect in (("u1-r1", dict(source=[True, True, True], late=0)),
                                   ("u2-r2", dict(source=[True, False, True], late=0))):
            path = self.out.parent / f"{generation}.json"
            path.write_text(json.dumps(self.export(generation)))
            done = subprocess.run(["node", "-e", script, str(ROOT / "research" / "walkforward.js"), str(path)],
                                  capture_output=True, text=True, timeout=60)
            self.assertEqual(done.returncode, 0, done.stderr)
            got = json.loads(done.stdout)
            self.assertEqual((got["kind"], got["days"], got["sites"], got["source"], got["late"]),
                             ("history", 3, 2, expect["source"], expect["late"]))
        # A's May 2 report was 200 bytes, in by the morning of May 3. A corrected report of 205 reached
        # Helium 60 hours later. Both are kept: May 3 and May 4 see 200, and the correction is not lost.
        path = self.out.parent / "u1-r1.json"
        done = subprocess.run(["node", "-e", script, str(ROOT / "research" / "walkforward.js"), str(path)],
                              capture_output=True, text=True, timeout=60)
        got = json.loads(done.stdout)
        self.assertEqual(sorted(row[1] for row in got["seen"]), [0, 200])
        self.assertEqual((sorted(got["later"]), sorted(got["now"]), got["stale"]), ([0, 200], [0, 205], 1))
        self.assertEqual(got["basis"], "revised-history replay")       # received times are not publication times

    def test_the_export_stops_before_the_reserved_evaluation_days(self):
        protocol = json.loads((ROOT / "research" / "protocol.json").read_text())
        self.assertEqual(panel.RESERVED_FROM.isoformat(), protocol["evaluation"]["decisions"][0])
        from datetime import date
        with patch.object(source, "CACHE", self.out.parent), patch("builtins.print"):
            with self.assertRaisesRegex(ValueError, "reserved for the final evaluation"):
                panel.run(date(2026, 9, 1), date(2026, 10, 5), "u1-r1", salt=SALT)
        self.assertFalse((self.out.parent / "panel.json").exists())      # refused before anything was read or written

    def test_every_report_is_kept_before_the_latest_one_wins(self):
        self.build(FakeHelium(late={1}))
        rows = {row["key"]: row for row in self.saved_rows(MAY2)}
        self.assertEqual(rows["A"]["bytes"], 205)                       # the game's rule: the latest report is the value
        self.assertEqual([r["bytes"] for r in rows["A"]["reports"]], [200, 205])
        self.assertEqual(rows["A"]["reports"][-1]["received"], rows["A"]["received"])
        self.assertLess(rows["A"]["reports"][0]["received"], rows["A"]["received"])
        self.assertEqual([r["bytes"] for r in rows["B"]["reports"]], [0])
        day = next(d for d in json.loads(history.SUMMARY.read_text())["days"] if d["day"] == MAY2)
        self.assertEqual((day["duplicate_reports"], day["revised_reports"], day["recorded_zero"]), (1, 1, 1))
        made = self.export()
        a = next(site for site in made["sites"] if site["id"] == panel.alias("A", SALT))
        self.assertEqual((a["bytes"][1], a["arrived"][1], a["earlier"]), (205, 5, [{"day": 1, "bytes": 200, "arrived": 2}]))
        # Two reports that land before the same morning are one version: the later replaces the earlier.
        t = datetime(2026, 5, 2, tzinfo=timezone.utc)
        same = [{"received": t + timedelta(hours=25), "bytes": 1}, {"received": t + timedelta(hours=30), "bytes": 2},
                {"received": t + timedelta(hours=80), "bytes": 3}]
        self.assertEqual(panel.mornings(same, 1, t - timedelta(days=1)), [(3, 2), (5, 3)])
        self.assertEqual(panel.mornings(same[:1], 4, t - timedelta(days=1)), [(5, 1)])     # never before the next morning


    def test_overlap_reports_every_difference_and_no_false_ones(self):
        built = self.build(FakeHelium(missing={(history.REWARD_TABLE, 1)}))
        audit = {"snapshots": built["snapshots"], "days": [
            {"day": d["day"], **{f: d[f] for f in overlap.FIELDS}} for d in built["days"]]}
        audit["days"] += [{"day": MAY2, "reported": 2, "rewarded": 2, "total_bytes": 200, "total_bones": 14},
                          {"day": "2026-09-07", "reported": 9, "rewarded": 9, "total_bytes": 9, "total_bones": 9}]
        same = overlap.compare(built, audit)
        self.assertEqual((same["same_snapshots"], len(same["shared"]), same["skipped"], same["outside"], same["differences"]),
                         (True, 2, [MAY2], 1, []))             # an unknown day is listed, never counted as a mismatch
        self.assertIn("Every shared day matches", overlap.describe(same))
        audit["days"][0]["total_bytes"] += 1
        audit["snapshots"] = {t: "9" for t in source.TABLES}
        changed = overlap.compare(built, audit)
        self.assertEqual(changed["differences"], [{"day": "2026-05-01", "field": "total_bytes", "audit": 101, "history": 100}])
        text = overlap.describe(changed)
        self.assertIn("different Helium snapshots", text)
        self.assertIn("2026-05-01 total_bytes: audit 101 vs history 100", text)
        self.assertNotIn('"A"', text)


def load_tests(loader, standard, pattern):
    """Only the tests written in this file. The inherited ones run from test_history.py."""
    suite = unittest.TestSuite()
    for name in loader.getTestCaseNames(PanelTests):
        if name in vars(PanelTests):
            suite.addTest(PanelTests(name))
    return suite


if __name__ == "__main__":
    unittest.main()
