"""Regression tests for the independent review of 2026-12-29. No network.

    python pipeline/test_review.py

Each test was written to fail against the reviewed code and was run red before
the fix. All rows here are made up."""
from datetime import date, datetime, timedelta, timezone
from itertools import permutations
from pathlib import Path
from unittest.mock import patch
import json
import socket
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import history
import overlap
import panel
import pilot
import test_pilot

ROOT = Path(__file__).resolve().parent.parent
START = datetime(2026, 5, 1, tzinfo=timezone.utc)
NODE = """
const W = require(process.argv[1]), raw = JSON.parse(require('fs').readFileSync(0, 'utf8')), p = W.loadPanel(raw), out = {};
// 2026-12-30, second review: decided on day 57, not 56. A buffer day needs 57 days behind it, and a decision one day short is now refused.
for (const buffer of [0, 1]) { const d = W.decide(p, 57, {...W.PROTOCOL, boardsPerDecision: 1, draws: 5, policies: ['equal'], buffer});
  out[buffer] = {eligible: d.eligible || 0, skipped: d.skipped || null, notYetVisible: d.unseen.notYetVisible}; }
console.log(JSON.stringify({arrival: p.sites[0].arrived[56], ...out}));
"""


def made_up(minutes, sites=20, days=70):
    """A panel built by panel.py from rows whose reports all arrive `minutes` after the day ends."""
    stamps = [START + timedelta(days=i) for i in range(days)]
    names = [d.date().isoformat() for d in stamps]
    proof = {"days": {k: {"state": "complete", "sha256": "0" * 64} for k in names}, "generation": "u1-r1", "manifest_version": 3, "snapshots": {}}
    rows = {d: [{"key": f"s{i}", "bytes": 1000 + i, "received": at + timedelta(days=1, minutes=minutes)} for i in range(sites)]
            for at, d in zip(stamps, names)}
    return proof, rows


def build(proof, rows, salt=b"made-up salt"):
    with patch.object(panel.history, "evidence", return_value=(proof, rows)), \
         patch.object(panel.history, "evidence_days", lambda *a, **k: (proof, ((d, rows.get(d, [])) for d in proof["days"])), create=True):
        return panel.build(None, None, "u1-r1", salt)


class Clock(unittest.TestCase):
    def test_a_batch_84_minutes_after_midnight_is_handled_in_both_languages(self):
        seen = {}
        for minutes in (0, 84):
            out = subprocess.check_output(["node", "-e", NODE, str(ROOT / "research" / "walkforward.js")],
                                          input=json.dumps(build(*made_up(minutes))), text=True)
            seen[minutes] = json.loads(out)
        # A midnight batch is visible the next morning. An 01:24 batch is visible the morning after. Never earlier.
        self.assertEqual([seen[0]["arrival"], seen[84]["arrival"]], [57, 58])     # day numbers one higher since 2026-12-30, see the note above
        self.assertEqual(seen[0]["0"]["eligible"], 20)
        # Protocol 1.0's clock loses everyone, and says why.
        self.assertEqual([seen[84]["0"]["eligible"], seen[84]["0"]["notYetVisible"]], [0, 20])
        # One closed day of buffer keeps everyone.
        self.assertEqual(seen[84]["1"]["eligible"], 20)


class Conflicts(unittest.TestCase):
    def test_two_values_at_one_timestamp_are_refused_whatever_order_the_rows_come_in(self):
        def row(minutes, amount):
            return "site", START, START + timedelta(days=1), START + timedelta(minutes=minutes), amount
        seen = set()
        for rows in permutations([row(1500, 10), row(1500, 20), row(3000, 30)]):
            try:
                _, _, versions = history.usage_reports(rows)
                seen.add(tuple(panel.mornings(versions["site"], 0, START)))
            except ValueError as problem:
                seen.add(str(problem))
        self.assertEqual(seen, {"Conflicting reports at the same time"})

    def test_the_same_value_twice_at_one_timestamp_is_one_report_and_is_kept(self):
        def row(minutes, amount):
            return "site", START, START + timedelta(days=1), START + timedelta(minutes=minutes), amount
        for rows in permutations([row(1500, 10), row(1500, 10), row(3000, 30)]):
            amounts, _, versions = history.usage_reports(rows)
            self.assertEqual(amounts["site"], 30)
            self.assertEqual([v["bytes"] for v in versions["site"]], [10, 30])


class Overlap(unittest.TestCase):
    def setUp(self):
        self.audit = json.loads((ROOT / "pipeline" / "audit.json").read_text())
        self.good = {"snapshots": self.audit["snapshots"], "skipped": {}, "days": [dict(d) for d in self.audit["days"]]}

    def test_the_strict_check_passes_only_on_all_21_days_and_all_231_totals(self):
        result = overlap.strict(self.good, self.audit)
        self.assertEqual([result["days"], result["comparisons"], result["problems"]], [21, 231, []])

    def test_every_way_of_passing_by_accident_is_a_failure(self):
        cases = {
            "no shared day": {**self.good, "days": []},
            "different snapshots": {**self.good, "snapshots": {**self.audit["snapshots"], "rewards.data_transfer": "1"}},
            "one day short": {**self.good, "days": self.good["days"][1:]},
            "a skipped day": {**self.good, "days": self.good["days"][1:], "skipped": {self.audit["days"][0]["day"]: "made up"}},
            "one total off by one": {**self.good, "days": [{**self.good["days"][0], "total_bytes": self.good["days"][0]["total_bytes"] + 1}] + self.good["days"][1:]},
            "a total missing": {**self.good, "days": [{k: v for k, v in self.good["days"][0].items() if k != "both"}] + self.good["days"][1:]},
        }
        for name, built in cases.items():
            self.assertTrue(overlap.strict(built, self.audit)["problems"], name)

    def test_the_command_fails_loudly(self):
        code = "import sys, json; sys.path.insert(0, sys.argv[1]); import overlap; a = json.load(open(sys.argv[2])); " \
               "sys.exit(overlap.main({'snapshots': a['snapshots'], 'skipped': {}, 'days': []}, a))"
        run = subprocess.run([sys.executable, "-c", code, str(ROOT / "pipeline"), str(ROOT / "pipeline" / "audit.json")], capture_output=True, text=True)
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("FAILED", run.stdout + run.stderr)


class Export(unittest.TestCase):
    def test_one_set_of_arrays_is_made_per_site_not_per_row(self):
        proof, rows = made_up(0, sites=7, days=30)
        made = []
        real = panel.blank
        with patch.object(panel, "blank", lambda n: made.append(n) or real(n)):
            build(proof, rows)
        self.assertEqual(made, [30] * 7)

    def test_days_are_read_one_at_a_time(self):
        proof, rows = made_up(0, sites=3, days=10)
        alive, most = [0], [0]

        def one_by_one(*a, **k):
            def days():
                for d in proof["days"]:
                    alive[0] += 1
                    most[0] = max(most[0], alive[0])
                    yield d, rows[d]
                    alive[0] -= 1
            return proof, days()
        with patch.object(panel.history, "evidence_days", one_by_one, create=True), \
             patch.object(panel.history, "evidence", side_effect=AssertionError("the whole range was loaded at once")):
            out = panel.build(None, None, "u1-r1", b"made-up salt")
        self.assertEqual([len(out["sites"]), most[0]], [3, 1])

    def test_the_panel_says_which_private_mapping_and_which_files_it_came_from(self):
        proof, rows = made_up(0, sites=3, days=10)
        a, b = build(proof, rows, b"first made-up salt"), build(proof, rows, b"second made-up salt")
        self.assertNotEqual(a["provenance"]["identity"], b["provenance"]["identity"])
        self.assertEqual(a["provenance"]["identity"], build(proof, rows, b"first made-up salt")["provenance"]["identity"])
        self.assertNotIn("first made-up salt", json.dumps(a))
        self.assertEqual(a["provenance"]["days_sha256"], b["provenance"]["days_sha256"])
        changed = {**proof, "days": {**proof["days"], "2026-05-03": {"state": "complete", "sha256": "1" * 64}}}
        self.assertNotEqual(build(changed, rows, b"first made-up salt")["provenance"]["days_sha256"], a["provenance"]["days_sha256"])

    def test_a_day_with_usage_and_no_payments_keeps_its_usage(self):
        proof, rows = made_up(0, sites=3, days=10)
        proof["days"]["2026-05-04"]["state"] = "usage only"
        out = build(proof, rows)
        self.assertEqual([out["source"][3], out["rewards"][3]], [True, False])
        self.assertTrue(all(s["bytes"][3] is not None for s in out["sites"]))


class Offline(unittest.TestCase):
    def test_the_pilot_tests_never_reach_for_the_network(self):
        """Runs every pilot test with the network cut at three levels: the URL
        opener that urlopen uses, name lookups, and socket connections. A
        request at any level fails the test instead of leaving the machine."""
        names = unittest.defaultTestLoader.getTestCaseNames(test_pilot.PilotTests)
        suite = unittest.TestSuite([test_pilot.PilotTests(n) for n in names])
        local, tried = ("127.0.0.1", "::1", "localhost"), []
        real_connect, real_lookup = socket.socket.connect, socket.getaddrinfo

        def connect(sock, address, *rest):
            host = address[0] if isinstance(address, tuple) else address
            if host not in local:
                tried.append(("connect", host))
                raise AssertionError(f"a test tried to connect to {host}")
            return real_connect(sock, address, *rest)

        def lookup(host, *rest, **more):
            if host not in local:
                tried.append(("lookup", host))
                raise AssertionError(f"a test tried to look up {host}")
            return real_lookup(host, *rest, **more)

        def opened(_, request, *rest, **more):
            tried.append(("open", getattr(request, "full_url", request)))
            raise AssertionError("a test asked for a URL")
        with patch("urllib.request.OpenerDirector.open", opened), patch("socket.getaddrinfo", lookup), \
             patch("socket.socket.connect", connect), open("/dev/null", "w") as quiet:
            result = unittest.TextTestRunner(stream=quiet).run(suite)
        self.assertEqual(tried, [])
        self.assertTrue(result.wasSuccessful(), [str(f[1])[-300:] for f in result.failures + result.errors])
        self.assertEqual(result.testsRun, len(names))


if __name__ == "__main__":
    unittest.main()
