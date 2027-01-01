"""The builders must refuse stale, inconsistent or unexpected inputs.

    python3 tools/test_builders.py

Each case copies the few public files a builder reads into a temporary folder,
damages one thing there, and runs the real builder on the copy. Nothing in the
repository is changed and nothing private is read.
"""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
NEEDED = ["tools/build_evidence.py", "tools/build_note.py", "tools/scan_public.py", "pipeline/history.json", "dist/evidence.json", "docs/RESEARCH-NOTE.md",
          "research/reports/2026-12-30-development.json", "research/reports/2026-12-30-development-prices.json", "research/reports/2026-12-30-gap-study.json",
          "research/reports/2026-12-31-sizing-1.json", "research/SIZING-DESIGN.md"]


class Builders(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="signal-builders-"))
        for rel in NEEDED:
            (self.dir / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / rel, self.dir / rel)

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def run_tool(self, name, *args):
        return subprocess.run([sys.executable, str(self.dir / "tools" / name), *args], capture_output=True, text=True, cwd=self.dir)

    def edit(self, rel, change):
        path = self.dir / rel
        data = json.loads(path.read_text())
        change(data)
        path.write_text(json.dumps(data))

    def test_untouched_copy_passes_and_rebuilds_to_the_same_bytes(self):
        self.assertEqual(self.run_tool("build_evidence.py").returncode, 0)
        before = (self.dir / "dist/evidence.json").read_bytes()
        self.assertEqual(self.run_tool("build_evidence.py", "--write").returncode, 0)
        self.assertEqual((self.dir / "dist/evidence.json").read_bytes(), before)
        self.assertEqual(self.run_tool("build_evidence.py", "--write").returncode, 0)
        self.assertEqual((self.dir / "dist/evidence.json").read_bytes(), before)
        self.assertEqual(self.run_tool("build_note.py").returncode, 0)

    def test_a_changed_report_figure_stops_the_build_and_writes_nothing(self):
        before = (self.dir / "dist/evidence.json").read_bytes()
        cases = [
            ("research/reports/2026-12-30-development.json", lambda d: d["primary"]["byDate"][0].__setitem__("bytes", "1"), "disagree"),
            ("research/reports/2026-12-30-development-prices.json", lambda d: d["dates"][0].__setitem__("bytes", "5"), "moved"),
            ("research/reports/2026-12-30-development-prices.json", lambda d: d["dates"][0].__setitem__("boards", 9), "same boards"),
            ("research/reports/2026-12-30-development.json", lambda d: d.__setitem__("measured", False), "not a complete measured run"),
            ("research/reports/2026-12-30-gap-study.json", lambda d: [t for t in d["gaps"]["results"] if t["threshold"] == 14][0].__setitem__("fullyFollowed", 1), "return rate"),
            ("pipeline/history.json", lambda d: d["days"].pop(40), "one row per day"),
            # The exploratory sizing report (added 2026-12-31): a moved figure, a lost label, another matched set, and a design file that is no longer the one it was run from.
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d["contrasts"]["sizing"].__setitem__("pooledGb", 12000.0), "consistent set"),
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d["contrasts"]["sizing"]["byDate"][0].__setitem__("gb", 1.0), "sum of its dates"),
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d.__setitem__("assumption", "none"), "assumption"),
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d["matched"]["dates"].pop(), "matched set"),
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d.__setitem__("design", "0" * 64), "design file"),
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d["planningPrices"][0].__setitem__("day", "2026-02-08"), "second day before"),
            ("research/reports/2026-12-31-sizing-1.json", lambda d: d["arms"]["equal"].__setitem__("servedGb", 227000.0), "other totals"),
            ("pipeline/history.json", lambda d: d["days"][10].__setitem__("median_price_raw", 250000000.0), "price summary"),
        ]
        for rel, change, word in cases:
            with self.subTest(rel=rel, word=word):
                self.setUp()
                self.edit(rel, change)
                out = self.run_tool("build_evidence.py", "--write")
                self.assertNotEqual(out.returncode, 0)
                self.assertIn("Stale or inconsistent aggregate", out.stderr)
                self.assertIn(word, out.stderr)
                self.assertEqual((self.dir / "dist/evidence.json").read_bytes(), before)

    def test_a_missing_price_is_never_turned_into_zero(self):
        evidence = json.loads((self.dir / "dist/evidence.json").read_text())
        row = next(r for r in evidence["network"]["rows"] if r[0] == "2026-03-29")
        self.assertEqual(row[4:], [None, None, None])
        self.assertGreater(row[1], 0)                      # the day's usage is kept
        # Filling the day in with a zero price is refused.
        self.edit("pipeline/history.json", lambda d: d["partial"][0].__setitem__("median_price_raw", 0.0))
        self.assertNotEqual(self.run_tool("build_evidence.py", "--write").returncode, 0)

    def test_a_stale_page_or_note_fails_its_check(self):
        (self.dir / "dist/evidence.json").write_text((self.dir / "dist/evidence.json").read_text().replace("2153.04", "2153.05"))
        self.assertNotEqual(self.run_tool("build_evidence.py").returncode, 0)
        self.assertNotEqual(self.run_tool("build_note.py").returncode, 0)

    def test_the_scanner_catches_what_it_says_it_catches(self):
        (self.dir / "dist/leak.json").write_text(json.dumps({"la" + "t": 40.12345, "lo" + "n": -74.12345}))   # split so this file passes the scan
        (self.dir / "docs/leak.md").write_text("see /Users/" + "realperson/Downloads/x and key 1" + "3M8dUbxymE3xtiAXszRkGMmezMhBS8Li7wEsMojLdb4Sdxc4wc")
        out = self.run_tool("scan_public.py", ".")
        self.assertNotEqual(out.returncode, 0)
        for word in ("position", "home-folder path", "key-shaped string"):
            self.assertIn(word, out.stdout)
        (self.dir / "dist/leak.json").unlink()
        (self.dir / "docs/leak.md").unlink()
        self.edit("dist/evidence.json", lambda d: d.__setitem__("sites", ["x"]))
        self.assertIn("outside the allowlist", self.run_tool("scan_public.py", ".").stdout)
        self.setUp()
        (self.dir / ".cache").mkdir()
        self.assertEqual(self.run_tool("scan_public.py", ".").returncode, 0)                 # a working checkout has a private cache
        self.assertNotEqual(self.run_tool("scan_public.py", ".", "--bundle").returncode, 0)  # a download must not
        # A bundle is scanned whole, including a folder the checkout scan does not know about.
        (self.dir / ".cache").rmdir()
        self.assertEqual(self.run_tool("scan_public.py", ".", "--bundle").returncode, 0)
        (self.dir / "VERIFICATION").mkdir()
        (self.dir / "VERIFICATION" / "log.txt").write_text("ran in /Users/" + "realperson/Downloads/Signal")
        self.assertEqual(self.run_tool("scan_public.py", ".").returncode, 0)
        out = self.run_tool("scan_public.py", ".", "--bundle")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("VERIFICATION/log.txt", out.stdout)
        (self.dir / "VERIFICATION" / "log.txt").unlink()
        (self.dir / "VERIFICATION" / "panel.salt").write_text("x")
        self.assertIn("a private data file", self.run_tool("scan_public.py", ".", "--bundle").stdout)


if __name__ == "__main__":
    unittest.main()
