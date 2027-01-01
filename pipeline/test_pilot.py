"""Run from the repository root with python pipeline/test_pilot.py.

The two-day pilot against a tiny fake copy of Helium's tables. No download.
May 1 stands in for the matched day and May 2 for the suspect day.
"""
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import patch
import io
import json
import unittest

from fastavro import reader, writer

import history
import ingest
import pilot
import source
from test_history import FakeHelium, HistoryTests, MAY1, MAY2, START, uri

DAYS = (MAY1, MAY2)


def original_audit(helium, day):
    """The day's totals worked out the way pipeline/ingest.py made the game's
    audit: its own two reducers and its own arithmetic, straight from the
    source files. history.py is not involved."""
    files = lambda table: [io.BytesIO(helium.files[uri(table, day)])]
    usage, dupes = ingest.reduce_usage(ingest.source_rows(files(history.USAGE_TABLE), ingest.USAGE, day))
    rewards = ingest.reduce_rewards(ingest.source_rows(files(history.REWARD_TABLE), ingest.REWARDS, day))
    common = usage.keys() & rewards.keys()
    return {"day": day, "reported": len(usage), "rewarded": len(rewards), "both": len(common),
            "usage_only": len(usage) - len(common), "rewards_only": len(rewards) - len(common), "duplicate_reports": dupes,
            "recorded_zero": sum(b == 0 for b in usage.values()),
            "different_byte_counts": sum(usage[k] != rewards[k][1] for k in common),
            "total_bytes": sum(usage.values()), "total_bones": sum(v[0] for v in rewards.values()),
            "total_rewardable_bytes": sum(v[1] for v in rewards.values())}


class PilotTests(HistoryTests):
    def setUp(self):
        super().setUp()
        self.folder = self.out.parent
        self.pins, self.audit, self.report = (self.folder / n for n in ("pins.json", "audit.json", "pilot.json"))

    def prepare(self, helium, edit=None):
        """Write the pin file and an audit made the original way from the same fake source."""
        self.pins.write_text(json.dumps({t: helium.snapshot(t) for t in history.TABLES}))
        day = original_audit(FakeHelium(), MAY1)
        if edit:
            edit(day)
        self.audit.write_text(json.dumps({"snapshots": {t: helium.id for t in history.TABLES}, "days": [day]}))

    def go(self, helium, step=pilot.run, **more):
        # Nothing in these tests may reach the real catalog. A test that needs a
        # catalog answer patches pilot.catalog itself. Any other lookup gets the
        # same error a dead connection would give. (Until 2026-12-30 the
        # expired-snapshot test made two real requests here.)
        def no_network(*_, **__):
            raise OSError("offline test: the catalog was not faked for this call")
        with patch.object(source, "get_file", helium.get_file), patch.object(source, "snapshot", helium.snapshot), \
             patch.object(pilot, "urlopen", no_network), \
             patch.object(pilot, "written", getattr(self, "when", lambda uri: None)), patch("builtins.print"):
            if step is pilot.run:
                more = {"audit": self.audit, "report": self.report, **more}
            return step(DAYS, self.pins, **more)

    def test_the_matched_day_reproduces_the_original_audit_field_by_field(self):
        helium = FakeHelium(missing={(history.USAGE_TABLE, 1)})
        self.prepare(helium)
        out = self.go(helium)
        self.assertEqual(out["verdict"], "the matched day reproduces the audit exactly")
        self.assertEqual((out["match"]["state"], out["match"]["same_snapshots"], out["match"]["differences"]), ("complete", True, []))
        self.assertEqual(len(out["match"]["fields_compared"]), 11)
        self.assertEqual(json.loads(self.report.read_text())["verdict"], out["verdict"])
        self.assertEqual(helium.snapshot_calls, 2)            # only the pin file's own setup: the pilot never asks for current snapshots

    def test_a_single_wrong_total_stops_the_pilot(self):
        for field in ("total_bytes", "recorded_zero", "rewards_only"):
            helium = FakeHelium(missing={(history.USAGE_TABLE, 1)})
            self.prepare(helium, lambda day: day.update({field: day[field] + 1}))
            out = self.go(helium)
            self.assertTrue(out["verdict"].startswith("STOP"))
            self.assertEqual([d["field"] for d in out["match"]["differences"]], [field])

    def test_the_suspect_day_is_sorted_into_usage_rewards_both_or_neither(self):
        cases = {"usage": {(history.USAGE_TABLE, 1)}, "rewards": {(history.REWARD_TABLE, 1)},
                 "both": {(history.USAGE_TABLE, 1), (history.REWARD_TABLE, 1)}, "neither": set()}
        for want, missing in cases.items():
            with self.subTest(want):
                self.setUp()
                helium = FakeHelium(missing=missing)
                self.prepare(helium)
                found = self.go(helium)["suspect"]
                self.assertEqual(found["missing"], want)
                self.assertEqual(found["usage_kept"], want in ("rewards", "neither"))
                self.assertEqual(sorted(found["no_files_at_source"]), sorted(["usage", "rewards"] if want == "both" else [want] if want != "neither" else []))
                if want == "rewards":      # valid usage is kept when payments are missing, and nothing is called zero
                    self.assertEqual((found["totals"]["reported"], found["totals"]["total_bytes"], found["totals"]["rewarded"]), (2, 200, None))
                if want == "usage":
                    self.assertEqual((found["totals"]["reported"], found["totals"]["rewarded"]), (None, 2))
                if want == "both":
                    self.assertIsNone(found["totals"])

    def test_a_repeated_payment_is_reported_as_a_failed_check_and_not_worked_around(self):
        helium = FakeHelium(double_pay={1})
        self.prepare(helium)
        found = self.go(helium)["suspect"]
        self.assertEqual((found["missing"], found["no_files_at_source"]), ("rewards", []))
        self.assertIn("Unexpected repeated payment", found["reason"])

    def test_an_expired_snapshot_is_labelled_and_nothing_else_is_read(self):
        helium = FakeHelium()
        self.prepare(helium)
        helium.down.update(f"list:{t}" for t in history.TABLES)
        with self.assertRaisesRegex(RuntimeError, "EXPIRED OR UNREACHABLE") as stop:
            self.go(helium)
        self.assertNotIn("/Users/secret", str(stop.exception))
        self.assertEqual(helium.snapshot_calls, 2)            # it did not fall back to Helium's current snapshot
        self.assertFalse(self.report.exists())
        self.assertFalse(any(self.out.rglob("*.parquet")))
        probed = self.go(helium, pilot.probe)
        self.assertEqual((probed["readable"], probed["publication_times_known"]), (False, False))
        self.assertTrue(all("EXPIRED OR UNREACHABLE" in t["status"] for t in probed["tables"].values()))

    def test_the_pilot_builds_a_side_generation_and_leaves_the_usual_one_alone(self):
        self.build(FakeHelium(snapshot_id="9"))
        before = self.manifest()["current"], self.notes("u9-r9")
        summary = history.SUMMARY.read_bytes()
        helium = FakeHelium()
        self.prepare(helium)
        out = self.go(helium)
        self.assertEqual((out["generation"], self.manifest()["current"], self.notes("u9-r9")), ("u1-r1", *before))
        self.assertEqual(self.pins.read_text(), json.dumps({t: helium.snapshot(t) for t in history.TABLES}))    # pins only read
        self.assertEqual(history.SUMMARY.read_bytes(), summary)                                                 # history.json untouched

    def test_measurements_are_totals_and_no_key_or_path_is_written(self):
        helium = FakeHelium(late={0})
        self.prepare(helium, lambda day: day.update(original_audit(FakeHelium(late={0}), MAY1)))
        out = self.go(helium)
        sizes = sum(len(helium.files[uri(t, d)]) for t in history.TABLES for d in (date(2026, 5, 1), date(2026, 5, 2)))
        self.assertEqual((out["measured"]["downloaded_bytes"], out["measured"]["files"]), (sizes, 4))
        self.assertGreater(out["measured"]["disk_bytes"], 0)
        self.assertEqual(out["match"]["differences"], [])                      # a late duplicate is counted the same way by both
        self.assertEqual(out["match"]["lateness"], {"reports": 2, "within_a_day": 1, "one_to_three_days": 1, "later": 0, "latest_hours": 60.0})
        text = self.report.read_text()
        for private in ('"A"', '"B"', str(self.folder), "pubkey", "hotspot_key", "s3://"):
            self.assertNotIn(private, text)

    def test_the_probe_reads_metadata_only_and_says_when_a_day_became_public(self):
        helium = FakeHelium(missing={(history.USAGE_TABLE, 1)})
        self.prepare(helium)
        # Real manifests name the snapshot that added each file. Add that to the fake ones.
        for table in history.TABLES:
            path = f"s3://{source.BUCKET}/{table}/manifest.avro"
            old = reader(io.BytesIO(helium.files[path]))
            rows = [{**row, "snapshot_id": 50 + i} for i, row in enumerate(old)]
            schema = dict(old.writer_schema)
            schema["fields"] = [*schema["fields"], {"name": "snapshot_id", "type": ["null", "long"]}]
            out = io.BytesIO()
            writer(out, schema, rows)
            helium.files[path] = out.getvalue()
        self.when = lambda address: datetime(2026, 5, 2, 2, tzinfo=timezone.utc)      # storage's own write time
        made = datetime(2026, 5, 3, 6, tzinfo=timezone.utc).timestamp() * 1000
        listed = {"current-snapshot-id": 77, "snapshots": [{"snapshot-id": 50, "timestamp-ms": made}, {"snapshot-id": 1, "timestamp-ms": made + 5}]}
        with patch.object(pilot, "catalog", lambda table: listed):
            got = self.go(helium, pilot.probe)
        usage, rewards = (got["tables"][t] for t in history.TABLES)
        self.assertEqual((got["readable"], usage["pinned_listed"], usage["snapshots_listed"], usage["current"]), (True, True, 2, "77"))
        self.assertEqual(usage["days"][MAY1], {"files": 1, "bytes": len(helium.files[uri(history.USAGE_TABLE, START)]),
                                               "added_by_snapshots": 1, "published": "2026-05-03T06:00:00+00:00",
                                               "file_written": "2026-05-02T02:00:00+00:00", "file_written_hours_after_day_end": 2.0})
        self.assertEqual(usage["days"][MAY2], {"files": 0, "bytes": 0, "added_by_snapshots": 0, "published": None,
                                               "file_written": None, "file_written_hours_after_day_end": None})
        self.assertIsNone(rewards["days"][MAY2]["published"])           # added by snapshot 51, which the catalog no longer lists
        # The days either side come from the same manifest: May 3 has a file, so an empty May 2 is not a reader mistake.
        self.assertEqual(usage["days_beside"], {"2026-04-30": "not in the manifests read", "2026-05-03": {"files": 1}})
        self.assertEqual((usage["manifests_listed"], usage["manifests_read"], usage["table_span"]), (1, 1, [MAY1, "2026-05-03"]))
        self.assertNotIn("current_snapshot_for_comparison_only", usage)     # the catalog gave no address for it
        self.assertFalse(got["publication_times_known"])
        self.assertFalse(any(self.out.rglob("*")))                      # a probe saves nothing
        self.assertFalse(any(u.endswith(".parquet") for u in helium.reads))     # and reads no data file
        # Without the field at all (as in the plain fake), publication is simply unknown.
        plain = FakeHelium()
        with patch.object(pilot, "catalog", lambda table: listed):
            self.assertFalse(self.go(plain, pilot.probe)["publication_times_known"])

    def test_a_newer_current_snapshot_is_listed_for_comparison_and_never_read_for_data(self):
        helium, full = FakeHelium(missing={(history.USAGE_TABLE, 1)}), FakeHelium()
        self.prepare(helium)
        for table in history.TABLES:        # Helium's current snapshot does hold May 2 usage, in its own manifest
            old = reader(io.BytesIO(full.files[f"list:{table}"]))
            now = f"s3://{source.BUCKET}/{table}/manifest-now.avro"
            out = io.BytesIO()
            writer(out, old.writer_schema, [{**row, "manifest_path": now} for row in old])
            helium.files[f"s3://{source.BUCKET}/{table}/now.avro"] = out.getvalue()
            helium.files[now] = full.files[f"s3://{source.BUCKET}/{table}/manifest.avro"]
        moved = lambda table: {"current-snapshot-id": 2, "snapshots": [
            {"snapshot-id": 2, "timestamp-ms": 0, "manifest-list": f"s3://{source.BUCKET}/{table}/now.avro"}]}
        with patch.object(pilot, "catalog", moved):
            got = self.go(helium, pilot.probe)
        usage = got["tables"][history.USAGE_TABLE]
        self.assertEqual((usage["pinned"], usage["current"], usage["pinned_listed"]), ("1", "2", False))
        self.assertEqual(usage["days"][MAY2]["files"], 0)                                   # the answer comes from the pin
        self.assertEqual(usage["current_snapshot_for_comparison_only"][MAY2]["files"], 1)   # the newer one is only described
        self.assertFalse(any(u.endswith(".parquet") for u in helium.reads))
        # The download still reads the pin alone: May 2 usage stays missing and no newer file is fetched.
        before = len(helium.reads)
        out = self.go(helium)
        self.assertEqual((out["generation"], out["suspect"]["missing"]), ("u1-r1", "usage"))
        self.assertFalse(any("now" in address for address in helium.reads[before:]))

    def test_the_probe_stops_on_a_delete_file(self):
        helium = FakeHelium()
        self.prepare(helium)
        path = f"s3://{source.BUCKET}/{history.USAGE_TABLE}/manifest.avro"
        old = reader(io.BytesIO(helium.files[path]))
        rows = [{**row, "data_file": {**row["data_file"], "content": 1}} for row in old]
        out = io.BytesIO()
        writer(out, old.writer_schema, rows)
        helium.files[path] = out.getvalue()
        with patch.object(pilot, "catalog", lambda table: {"snapshots": []}), self.assertRaisesRegex(pilot.Stop, "delete file"):
            self.go(helium, pilot.probe)

    def test_the_plan_needs_no_network_and_online_steps_refuse_without_the_flag(self):
        def network(*_, **__):
            raise AssertionError("the plan must not go to the network")

        before = pilot.REPORT.read_bytes() if pilot.REPORT.exists() else None

        with patch.object(source, "get_file", network), patch.object(source, "snapshot", network), \
             patch.object(pilot, "urlopen", network):
            made = pilot.plan()
            for step in ("probe", "run"):
                with self.assertRaises(SystemExit) as stop:
                    pilot.main([step])
                self.assertEqual(stop.exception.code, pilot.NEEDS_ONLINE)
        self.assertEqual(made["days"], ["2026-09-07", "2026-05-02"])
        self.assertEqual(made["generation"], "u6210357366135942684-r8681267201839834964")
        want = made["expected"]["2026-09-07"]
        self.assertEqual((want["reported"], want["rewarded"], want["both"], want["usage_only"], want["rewards_only"],
                          want["recorded_zero"], want["total_bytes"]),
                         (12099, 11841, 11804, 295, 37, 232, 48683721018041))
        self.assertEqual(pilot.REPORT.read_bytes() if pilot.REPORT.exists() else None, before)     # a plan writes nothing


def load_tests(loader, standard, pattern):
    """Only this file's tests. The inherited history tests have their own file."""
    names = [n for n in loader.getTestCaseNames(PilotTests) if n in PilotTests.__dict__]
    return unittest.TestSuite(PilotTests(n) for n in names)


if __name__ == "__main__":
    unittest.main()
