"""Run from the repository root with python3 pipeline/test_geo.py.

Everything here is INVENTED: a tiny fixture of 18 made-up sites on a 2 by 2
abstract grid (pipeline/fixtures/geo/), and the larger made-up example region
that tools/build_geo.py publishes. No download, no network, standard library
only. The probe is exercised with a fake opener; the real catalog is never
contacted.

    python3 pipeline/test_geo.py --write-fixture    rewrite pipeline/fixtures/geo/ from the builder below
"""
from contextlib import redirect_stdout
from datetime import date, timedelta
from fractions import Fraction
from pathlib import Path
from unittest.mock import patch
import contextlib
import copy
import io
import json
import math
import random
import subprocess
import sys
import tempfile
import unittest

import geo

ROOT = Path(__file__).resolve().parent.parent
FIRST = date(2001, 1, 1)          # day 0 of an invented calendar
DAYS, CUT, LAST = 63, 42, 49      # the period is days 42 to 49; its cutoff is 00:00 UTC on day 42
GB = 10 ** 9
NOTE = "INVENTED FIXTURE. Made up for pipeline/test_geo.py. Not Helium data, not a real place."
S = lambda n: "inv-fix-%02d" % n
iso = lambda d: (FIRST + timedelta(days=d)).isoformat()
at = lambda d, seconds=3600: ((FIRST - geo.EPOCH).days + d) * geo.DAY + seconds


def fixture_tables(partial_heartbeat_day=10, usage_outage_day=None, with_heartbeats=True):
    """The whole fixture, one made-up site per case the joins must handle."""
    usage, beats, asserted = [], [], []

    def reports(n, days, daily=2 * GB, twice=False):
        for d in days:
            usage.append([S(n), iso(d), daily])
            if twice:
                usage.append([S(n), iso(d), daily])

    def seen(n, days, cell, trust="valid", late_until=None, twice=False):
        for d in days:
            row = [S(n), at(d), at(late_until) if late_until is not None and d < late_until else at(d) + 600, cell, trust]
            beats.append(row)
            if twice:
                beats.append(list(row))

    every = range(DAYS)
    reports(1, every); seen(1, every, "A1.1"); asserted.append([S(1), "A1.1", at(5)])                 # steady; asserted location agrees
    reports(2, every, GB); seen(2, every, "A1.2"); asserted.append([S(2), "B1.1", at(5)])             # second site in the same cell; asserted differs
    reports(3, list(range(44)) + [60, 61, 62]); seen(3, every, "B1.1")                                # gap from day 44, heartbeats carry on, reports return
    reports(4, range(45)); seen(4, range(45), "B1.2")                                                 # gap from day 45, heartbeats stop too
    reports(5, every); seen(5, range(31), "A2.1"); seen(5, range(31, DAYS), "B2.1")                   # moved on day 31
    reports(6, every)                                                                                 # two competing cells before the cutoff
    for d in every:
        seen(6, [d], "B2.2" if 30 <= d <= 41 and d % 2 else "A2.2")
    reports(7, every); seen(7, range(21), "A2.3"); seen(7, range(21, DAYS), "B1.3", late_until=50)    # later positions arrived after the cutoff
    reports(8, every, GB, twice=True); seen(8, every, "A1.4", twice=True)                             # every row sent twice
    reports(9, every); seen(9, every, "Z9.1")                                                         # a position that is not on the grid
    reports(10, every); seen(10, range(43, DAYS), "B2.3"); asserted.append([S(10), None, None])       # first observed after the cutoff; asserted location is null
    reports(11, every); seen(11, range(6), "A1.5"); asserted.append([S(11), "B2.1", None])            # stale position; a backfilled asserted location with no time
    reports(12, every); seen(12, every, "B1.4", trust="invalid")                                      # never a trusted heartbeat
    reports(13, range(46)); seen(13, every, "B2.4")                                                   # gap from day 46, heartbeats carry on
    reports(14, range(47))                                                                            # gap from day 47, never in the heartbeat feed
    reports(15, range(26)); seen(15, every, "A1.6")                                                   # already 16 days silent at the cutoff: not eligible
    reports(16, every, 0); seen(16, every, "A2.4"); asserted.append([S(16), None, None])              # reports every day, zero bytes
    reports(17, every); seen(17, every, None)                                                         # heartbeats with no position
    reports(18, range(32)); seen(18, range(32), "A1.7"); seen(18, range(32, DAYS), "B1.5")            # silent from day 32, then seen somewhere else
    partitions = [["usage", iso(d), "missing" if d == usage_outage_day else "complete"] for d in every] + \
                 [["heartbeats", iso(d), "partial" if d == partial_heartbeat_day else "complete"] for d in every]
    grid = [["A1", "1", 0, 0], ["A2", "1", 1, 0], ["B1", "2", 0, 1], ["B2", "2", 1, 1]]
    table = lambda name, rows: {"invented": True, "note": NOTE, "table": name, "columns": list(geo.TABLES[name]), "rows": rows}
    return {"heartbeats": table("heartbeats", beats if with_heartbeats else []), "asserted": table("asserted", asserted), "usage": table("usage", usage),
            "partitions": table("partitions", partitions), "grid": table("grid", grid)}


def fixture_declared():
    return {"invented": True, "note": NOTE, "location_encoding": "abstract-cell", "time_unit": "s", "time_zone": "UTC", "partition": "utc-day",
            "trusted": ["valid"], "first_day": iso(0), "last_day": iso(DAYS - 1), "period": {"first_day": iso(CUT), "last_day": iso(LAST)}}


def read(tables=None, declared=None, verification=None):
    declared = declared or fixture_declared()
    return geo.read_tables(tables or fixture_tables(), declared, verification or geo.fixture_verification(declared))


def fixture_files():
    """File name -> text, exactly as the fixture folder holds them."""
    def table_text(t):
        head = json.dumps({k: v for k, v in t.items() if k != "rows"})
        return head[:-1] + ', "rows": [\n' + ",\n".join(json.dumps(r) for r in t["rows"]) + "\n]}\n"
    declared = fixture_declared()
    out = {name + ".json": table_text(t) for name, t in fixture_tables().items()}
    out["declared.json"] = json.dumps(declared, indent=1) + "\n"
    out["verification.json"] = json.dumps(geo.fixture_verification(declared), indent=1) + "\n"
    return out


def determined(rows):
    """Which unknowns does a set of linear equations fix? Exact, with fractions.
    Each row is {unknown: coefficient}; the right-hand sides do not matter for
    this question. An unknown is fixed exactly when the equations can be
    combined into one that names it alone: that is a differencing attack."""
    pivots = {}
    for raw in rows:
        row = {k: Fraction(v) for k, v in raw.items() if v}
        for var in [k for k in row if k in pivots]:
            factor = row.get(var)
            if not factor:
                continue
            for k, v in pivots[var].items():
                row[k] = row.get(k, 0) - factor * v
                if not row[k]:
                    del row[k]
        if not row:
            continue
        lead = min(row, key=str)
        scale = row[lead]
        row = {k: v / scale for k, v in row.items()}
        for other in pivots.values():
            factor = other.get(lead)
            if factor:
                for k, v in row.items():
                    other[k] = other.get(k, 0) - factor * v
                    if not other[k]:
                        del other[k]
        pivots[lead] = row
    return {var for var, row in pivots.items() if len(row) == 1}


EXAMPLE = {}


def example():
    """The invented example region, built once for all the tests that read it."""
    if not EXAMPLE:
        EXAMPLE["text"], EXAMPLE["body"], EXAMPLE["private"], EXAMPLE["source"] = geo.example_public()
    return EXAMPLE


class Reader(unittest.TestCase):
    def test_fixture_folder_is_current_and_says_it_is_invented(self):
        files = fixture_files()
        self.assertEqual(sorted(p.name for p in geo.FIXTURE.iterdir()), sorted(files))
        for name, text in files.items():
            self.assertEqual((geo.FIXTURE / name).read_text(), text, name + " differs from the builder; run --write-fixture")
            body = json.loads(text)
            self.assertIn("invented", json.dumps(body).lower(), name)
            if name not in ("verification.json",):
                self.assertIs(body["invented"], True, name)
        self.assertEqual(geo.load().stats, read().stats)

    def test_duplicates_are_dropped_and_counted_not_added(self):
        s = read()
        self.assertEqual(s.stats["usage_duplicates"], DAYS)
        self.assertEqual(s.stats["heartbeat_duplicates"], DAYS)
        self.assertEqual(sum(v for v in s.bytes[S(8)] if v is not None), DAYS * GB)
        self.assertEqual(len(s.hb[S(8)]), DAYS)
        self.assertEqual(s.stats["heartbeat_no_position"], DAYS)
        self.assertEqual(s.stats["heartbeat_untrusted"], DAYS)

    def test_two_different_reports_for_one_site_and_day_are_refused(self):
        t = fixture_tables()
        t["usage"]["rows"].append([S(1), iso(3), 5])
        with self.assertRaisesRegex(geo.Refused, "does not pick one"):
            read(t)

    def test_unexpected_column_is_rejected_and_named(self):
        t = fixture_tables()
        t["heartbeats"]["columns"].append("latitude")
        for row in t["heartbeats"]["rows"]:
            row.append(0)
        with self.assertRaisesRegex(geo.SchemaError, r"unexpected column\(s\) \['latitude'\]"):
            read(t)
        t = fixture_tables()
        t["usage"]["columns"][2] = "octets"
        with self.assertRaisesRegex(geo.SchemaError, "missing column"):
            read(t)
        t = fixture_tables()
        t["extra"] = {"invented": True, "note": NOTE, "columns": [], "rows": []}
        with self.assertRaisesRegex(geo.SchemaError, "Unexpected"):
            read(t)

    def test_unknown_encoding_is_refused_and_nothing_is_converted(self):
        declared = dict(fixture_declared(), location_encoding="mystery-integer")
        with self.assertRaisesRegex(geo.Refused, "Unknown location encoding"):
            read(declared=declared, verification=geo.fixture_verification(declared))
        with self.assertRaisesRegex(geo.Refused, "never inferred from an unknown number"):
            geo.abstract_coarse(613196570357137407)
        t = fixture_tables()
        t["heartbeats"]["rows"][0][3] = 613196570357137407      # a bare integer where an abstract cell was declared
        with self.assertRaises(geo.Refused):
            read(t)

    def test_nothing_is_read_without_a_matching_verification_record(self):
        declared, tables = fixture_declared(), fixture_tables()
        good = geo.fixture_verification(declared)
        with self.assertRaisesRegex(geo.Refused, "No verification record"):
            geo.read_tables(tables, declared, None)
        for check in geo.REQUIRED_CHECKS:
            record = copy.deepcopy(good)
            record["checked"][check] = False
            with self.assertRaisesRegex(geo.Refused, "Not verified: " + check):
                geo.read_tables(tables, declared, record)
        record = copy.deepcopy(good)
        record["declared"]["time_unit"] = "ms"
        with self.assertRaisesRegex(geo.Refused, "different time_unit"):
            geo.read_tables(tables, declared, record)
        # The fixture's own record cannot open a table that does not say it is invented.
        real_looking = fixture_tables()
        del real_looking["usage"]["invented"]
        with self.assertRaisesRegex(geo.Refused, "does not say it is invented"):
            geo.read_tables(real_looking, declared, good)
        # A record for a real source must be the probe's.
        with self.assertRaisesRegex(geo.Refused, "written by"):
            geo.read_tables(tables, declared, dict(good, source="helium public catalog"))

    def test_declaration_must_be_explicit(self):
        for key in ("location_encoding", "time_unit", "time_zone", "partition", "trusted"):
            declared = fixture_declared()
            del declared[key]
            with self.assertRaisesRegex(geo.Refused, "does not say " + key):
                geo.check_declaration(declared)
        with self.assertRaisesRegex(geo.Refused, "Only UTC"):
            geo.check_declaration(dict(fixture_declared(), time_zone="local"))

    def test_time_unit_is_applied_as_declared(self):
        declared, tables = dict(fixture_declared(), time_unit="ms"), fixture_tables()
        for row in tables["heartbeats"]["rows"]:
            row[1], row[2] = row[1] * 1000, row[2] * 1000
        for row in tables["asserted"]["rows"]:
            row[2] = None if row[2] is None else row[2] * 1000
        s = geo.read_tables(tables, declared, geo.fixture_verification(declared))
        self.assertEqual(s.hb, read().hb)

    def test_h3_layout_is_read_by_bit_arithmetic_only(self):
        def index(resolution, base, digits):
            value = (1 << 59) | (resolution << 52) | (base << 45)
            for i in range(15):
                value |= (digits[i] if i < resolution else 7) << (3 * (14 - i))
            return value
        fine = index(3, 20, [1, 2, 3])
        self.assertEqual(geo.h3_parts(fine)[:2], (3, 20))
        self.assertEqual(geo.h3_parent(fine, 1), index(1, 20, [1]))
        self.assertEqual(geo.check_h3_values([fine, index(3, 21, [0, 0, 6])])["resolution"], 3)
        with self.assertRaisesRegex(geo.Refused, "not one H3 resolution"):
            geo.check_h3_values([fine, index(2, 20, [1, 2])])
        for bad in (12345, -1, True, "8a2a1072b59ffff", fine | (7 << 56), index(3, 20, [1, 7, 3])):
            with self.assertRaises(geo.Refused):
                geo.h3_parts(bad)

    def test_parquet_needs_pyarrow_and_says_so(self):
        try:
            import pyarrow  # noqa: F401
        except ImportError:
            with self.assertRaisesRegex(geo.Refused, "pyarrow"):
                geo.read_file("anything.parquet")
        with self.assertRaisesRegex(geo.Refused, "Unknown table file type"):
            geo.read_file("anything.csv")


class Grouping(unittest.TestCase):
    def setUp(self):
        self.source = read()
        self.view = self.source.as_of(CUT)
        self.grouping = geo.group(self.view)

    def category(self, n):
        return self.grouping.rows[S(n)]["category"]

    def test_each_eligible_site_appears_exactly_once_with_the_expected_category(self):
        want = {1: "located", 2: "located", 3: "located", 4: "located", 5: "located", 6: "conflicting", 7: "located", 8: "located", 9: "unmatched",
                10: "missing", 11: "stale", 12: "missing", 13: "located", 14: "missing", 16: "located", 17: "missing", 18: "located"}
        self.assertEqual({s: r["category"] for s, r in self.grouping.rows.items()}, {S(n): c for n, c in want.items()})
        self.assertNotIn(S(15), self.grouping.rows, "a site already 14 days silent at the cutoff is not eligible")
        self.assertEqual(sorted(self.grouping.rows), sorted(self.grouping.eligible))
        self.assertEqual({c: v["sites"] for c, v in self.grouping.totals().items()}, {"located": 10, "missing": 4, "stale": 1, "conflicting": 1, "unmatched": 1})

    def test_counts_and_bytes_reconcile_exactly_with_the_raw_rows(self):
        rows = {}
        for site, day, value in {tuple(r) for r in fixture_tables()["usage"]["rows"]}:
            d = (date.fromisoformat(day) - FIRST).days
            if CUT - 28 <= d < CUT:
                rows[site] = rows.get(site, 0) + value
        del rows[S(15)]
        self.assertEqual({s: e["bytes"] for s, e in self.grouping.eligible.items()}, rows)
        totals = self.grouping.reconcile()
        self.assertEqual(sum(v["sites"] for v in totals.values()), 17)
        self.assertEqual(sum(v["bytes"] for v in totals.values()), sum(rows.values()))
        broken = geo.group(self.view)
        del broken.rows[S(1)]
        with self.assertRaises(geo.ReconcileError):
            broken.reconcile()

    def test_two_sites_in_one_cell_and_the_cells_found(self):
        cells = {}
        for site, row in self.grouping.rows.items():
            if row["category"] == "located":
                cells.setdefault(row["cell"], []).append(site)
        self.assertEqual(cells, {"A1": [S(1), S(2), S(8), S(18)], "B1": [S(3), S(4)], "B2": [S(5), S(13)], "A2": [S(7), S(16)]})

    def test_a_move_is_followed_and_flagged(self):
        row = self.grouping.rows[S(5)]
        self.assertEqual((row["cell"], row["moved"]), ("B2", True))
        self.assertFalse(self.grouping.rows[S(1)]["moved"])
        # One sighting of a new cell is not yet a move: it is a conflict until the cell is seen again.
        early = geo.group(self.source.as_of(32))
        self.assertEqual(early.rows[S(5)]["category"], "conflicting")
        self.assertEqual(geo.group(self.source.as_of(33)).rows[S(5)]["cell"], "B2")

    def test_competing_cells_are_not_resolved_by_a_guess(self):
        self.assertEqual(self.category(6), "conflicting")
        self.assertEqual(self.grouping.rows[S(6)]["cells"], 2)
        same_instant = fixture_tables()
        same_instant["heartbeats"]["rows"].append([S(1), at(41), at(41) + 600, "B1.9", "valid"])
        self.assertEqual(geo.group(read(same_instant).as_of(CUT)).rows[S(1)]["category"], "conflicting")

    def test_a_late_observation_is_not_used_before_it_arrived(self):
        self.assertEqual(self.grouping.rows[S(7)]["cell"], "A2")
        self.assertFalse(self.grouping.rows[S(7)]["moved"])
        self.assertEqual(geo.group(self.source.as_of(52)).rows[S(7)]["cell"], "B1", "once received, the later positions count")
        for site in self.source.hb:
            for observed, received, _, _ in self.view.heartbeats(site):
                self.assertTrue(observed < self.view.cutoff and received < self.view.cutoff)

    def test_an_observation_after_the_cutoff_is_never_used(self):
        self.assertEqual(self.category(10), "missing")
        self.assertEqual(self.view.positions(S(10)), [])
        self.assertTrue(all(p[0] < self.view.cutoff for site in self.source.hb for p in self.view.positions(site)))
        self.assertLess(self.grouping.used_through, self.view.cutoff)
        with self.assertRaises(geo.OutcomeLeak):
            geo.Grouping(CUT, self.view.cutoff, 28, {S(1): {"category": "located", "cell": "A1", "moved": False, "observed": self.view.cutoff}}, {S(1): {"bytes": 1, "limit": CUT}})
        self.assertEqual(len(self.view.usage(S(1))), CUT)

    def test_a_position_seen_after_the_silence_began_is_never_used(self):
        row = self.grouping.rows[S(18)]
        self.assertEqual((row["category"], row["cell"], row["moved"]), ("located", "A1", False))
        self.assertEqual(self.grouping.eligible[S(18)]["limit"], 32)

    def test_untrusted_positionless_and_unlinked_sites_are_missing_not_guessed(self):
        for n in (12, 14, 17):
            self.assertEqual(self.category(n), "missing")
        self.assertEqual(self.category(9), "unmatched")

    def test_null_and_backfilled_asserted_locations_never_place_a_site(self):
        self.assertEqual(self.source.asserted[S(10)], (None, None))
        self.assertEqual(self.category(10), "missing")
        self.assertEqual(self.category(11), "stale", "a backfilled asserted location does not rescue a stale position")
        check = geo.asserted_check(self.source, self.grouping)
        self.assertEqual(check, {"agrees": 1, "differs": 1, "no_asserted_location": 8, "not_usable_backfill": 0, "not_located": 7})
        moved = fixture_tables()
        next(r for r in moved["asserted"]["rows"] if r[0] == S(1))[2] = None        # the same assertion without a time is a backfill
        s = read(moved)
        self.assertEqual(geo.asserted_check(s, geo.group(s.as_of(CUT)))["not_usable_backfill"], 1)

    def test_freshness_window_sensitivity(self):
        runs = geo.sensitivity(self.view, self.grouping.eligible)
        self.assertEqual([r["freshnessDays"] for r in runs], [7, 14, 28, 56])
        self.assertEqual([(r["totals"]["located"]["sites"], r["totals"]["stale"]["sites"]) for r in runs], [(8, 3), (9, 2), (10, 1), (11, 0)])
        for r in runs:
            self.assertEqual(sum(v["sites"] for v in r["totals"].values()), 17)
            self.assertEqual(sum(v["bytes"] for v in r["totals"].values()), sum(e["bytes"] for e in self.grouping.eligible.values()))
        self.assertEqual([r["differs"] for r in runs], [0, 0, 0, 0])
        self.assertEqual([r["moved"] for r in runs], [0, 1, 1, 1])

    def test_a_usage_outage_in_the_baseline_stops_the_period(self):
        s = read(fixture_tables(usage_outage_day=30))
        with self.assertRaisesRegex(geo.Incomplete, "could not be verified"):
            geo.group(s.as_of(CUT))
        with self.assertRaisesRegex(geo.Incomplete, "starts before the data"):
            geo.group(self.source.as_of(20))

    def test_group_reads_only_through_a_decision_view(self):
        with self.assertRaises(geo.OutcomeLeak):
            geo.group(self.source)


class Validation(unittest.TestCase):
    def setUp(self):
        self.source = read()

    def run_join(self, source):
        view = source.as_of(CUT)
        grouping = geo.group(view)
        events = [e for e in geo.find_gaps(source) if CUT <= e["start"] <= LAST and e["site"] in grouping.eligible]
        controls = [s for s in sorted(grouping.eligible) if s not in {e["site"] for e in events}]
        strata = lambda site: [("class", geo.traffic_class(grouping.eligible[site]["bytes"]))]
        return geo.validate(source, events, controls=controls, strata=strata), grouping

    def test_gaps_follow_the_approved_definition(self):
        gaps = {e["site"]: e for e in geo.find_gaps(self.source)}
        self.assertEqual(sorted(gaps), [S(3), S(4), S(13), S(14), S(15), S(18)])
        self.assertEqual({k: gaps[S(3)][k] for k in ("start", "run_from", "declared", "back", "outcome", "observable")},
                         {"start": 44, "run_from": 44, "declared": 57, "back": 60, "outcome": "returned", "observable": False})
        self.assertEqual((gaps[S(4)]["start"], gaps[S(4)]["declared"], gaps[S(4)]["outcome"]), (45, 58, "incomplete"))
        self.assertNotIn(S(16), gaps, "a report of zero bytes is a report")
        self.assertIsNone(geo.observable(self.source, CUT, LAST))
        self.assertIn("past the data", geo.observable(self.source, CUT, LAST + 1))

    def test_three_outcomes(self):
        validation, _ = self.run_join(self.source)
        got = {r["site"]: (r["outcome"], r["why"]) for r in validation.rows}
        self.assertEqual(got, {S(3): ("continued", None), S(4): ("silent", None), S(13): ("continued", None), S(14): ("insufficient", "linkage")})
        self.assertEqual(validation.totals(), {"continued": 2, "silent": 1, "insufficient": 1})

    def test_half_missing_heartbeat_partition_is_insufficient_never_silent(self):
        validation, _ = self.run_join(read(fixture_tables(partial_heartbeat_day=50)))
        self.assertEqual({r["site"]: (r["outcome"], r["why"]) for r in validation.rows},
                         {S(3): ("insufficient", "coverage"), S(4): ("insufficient", "coverage"), S(13): ("insufficient", "coverage"), S(14): ("insufficient", "coverage")})

    def test_a_heartbeat_outage_is_not_read_as_silence(self):
        tables = fixture_tables()
        for row in tables["partitions"]["rows"]:
            if row[0] == "heartbeats" and iso(52) <= row[1] <= iso(54):
                row[2] = "missing"
        tables["heartbeats"]["rows"] = [r for r in tables["heartbeats"]["rows"] if not at(52) <= r[1] < at(55)]
        validation, _ = self.run_join(read(tables))
        self.assertEqual(validation.totals(), {"continued": 0, "silent": 0, "insufficient": 4})

    def test_a_usage_outage_breaks_the_run_and_the_period(self):
        s = read(fixture_tables(usage_outage_day=50))
        self.assertEqual([e["site"] for e in geo.find_gaps(s) if e["start"] >= CUT], [], "a silence is not counted across a day that could not be verified")
        self.assertIn("could not be verified", geo.observable(s, CUT, LAST))

    def test_comparison_with_reporting_sites_of_the_same_traffic_class(self):
        validation, grouping = self.run_join(self.source)
        row = next(r for r in validation.rows if r["site"] == S(4))
        (label, (windows, hits)), = row["controls"].items()
        self.assertEqual(label, ("class", geo.traffic_class(grouping.eligible[S(4)]["bytes"])))
        # Same class, reporting in days 45 to 58, seen in the heartbeat feed before day 45:
        # sites 1, 2, 5, 6, 7, 8, 9, 10, 11, 12 and 17. Sites 11 and 12 have no trusted heartbeat in the window.
        self.assertEqual((windows, hits), (11, 9))
        self.assertEqual(next(r for r in validation.rows if r["site"] == S(14))["controls"], {}, "nothing is compared when the gap could not be checked")

    def test_validation_needs_the_outcome_window_and_can_never_feed_a_planner(self):
        validation, grouping = self.run_join(self.source)
        view = self.source.as_of(CUT)
        with self.assertRaises(geo.GeoError):
            geo.validate(view, [])
        with self.assertRaisesRegex(geo.OutcomeLeak, "outcome window"):
            geo.planner_inputs(view, validation)
        with self.assertRaises(geo.OutcomeLeak):
            geo.planner_inputs(self.source, grouping)
        with self.assertRaises(geo.OutcomeLeak):
            geo.planner_inputs(self.source.as_of(CUT + 1), grouping)
        self.assertNotIn("grouping", validation.kind)

    def test_planner_inputs_do_not_change_when_everything_after_the_cutoff_changes(self):
        def inputs(tables):
            s = read(tables)
            view = s.as_of(CUT)
            return json.dumps(geo.planner_inputs(view, geo.group(view)), sort_keys=True)
        base = inputs(fixture_tables())
        changed = fixture_tables()
        changed["usage"]["rows"] = [r for r in changed["usage"]["rows"] if r[1] < iso(CUT)] + [[S(n), iso(d), 7] for n in (1, 3, 4) for d in range(CUT, DAYS)]
        changed["heartbeats"]["rows"] = [r for r in changed["heartbeats"]["rows"] if r[1] < at(CUT, 0) and r[2] < at(CUT, 0)] + \
            [[S(n), at(d), at(d) + 60, "B2.9", "valid"] for n in range(1, 19) for d in range(CUT, DAYS)]
        self.assertEqual(inputs(changed), base)
        body = json.loads(base)
        self.assertEqual(body["kind"], "decision-time planner inputs")
        self.assertEqual((body["cutoffDay"], body["usedThroughDay"], body["positionsBeforeCutoff"]), (CUT, CUT - 1, True))
        self.assertEqual([s["id"] for s in body["sites"]], [S(1), S(2), S(8), S(7), S(16), S(3), S(4), S(5), S(13)], "site 18 has missing days and is left out")
        self.assertTrue(all(len(s["bytes"]) == 14 for s in body["sites"]))
        self.assertEqual(set(body["sites"][0]), {"id", "region", "bytes"})


class Privacy(unittest.TestCase):
    RULE = staticmethod(geo.passes_main)

    @staticmethod
    def unit(sites, incidents, top=0, bytes_each=GB):
        a = geo.blank_atoms()
        a.update(sites=sites, incidentSites=incidents, incidents=incidents, baselineBytes=sites * bytes_each + top, incidentBytes=incidents * bytes_each,
                 topBaseline=max(top, bytes_each), topIncident=bytes_each, continued=incidents // 2, silent=incidents - incidents // 2)
        return a

    def test_thresholds_are_the_conservative_starting_values(self):
        self.assertEqual((geo.THRESHOLDS["minSites"], geo.THRESHOLDS["minSide"], geo.THRESHOLDS["maxTopSharePct"]), (20, 5, 50))
        self.assertTrue(self.RULE(self.unit(20, 5)))
        self.assertFalse(self.RULE(self.unit(19, 5)))
        self.assertFalse(self.RULE(self.unit(40, 4)), "fewer than 5 on the gap side")
        self.assertFalse(self.RULE(self.unit(40, 36)), "fewer than 5 on the no-gap side")
        self.assertFalse(self.RULE(self.unit(40, 10, top=60 * GB)), "one site carries most of the traffic")
        hb = self.unit(40, 12)
        self.assertTrue(geo.passes_heartbeat(hb))
        self.assertFalse(geo.passes_heartbeat(dict(hb, continued=4, silent=8)))
        self.assertFalse(geo.passes_heartbeat(dict(hb, continued=5, silent=5, insufficient=2)), "one to four unchecked gaps is a small group")
        self.assertTrue(geo.passes_heartbeat(dict(hb, continued=5, silent=5, insufficient=5)))

    def check_protection(self, cells, block_of, hidden, hidden_blocks, region_ok, rule):
        """Whatever is left inside a published total must be at least two units and pass the rule itself."""
        if not region_ok:
            self.assertEqual((hidden, hidden_blocks), (set(cells), set(block_of.values())))
            return
        for b in set(block_of.values()):
            inside = [c for c in cells if block_of[c] == b]
            gone = [c for c in inside if c in hidden]
            if b in hidden_blocks:
                self.assertEqual(gone, inside)
            elif gone:
                self.assertGreaterEqual(len(gone), 2, (b, gone))
                self.assertTrue(rule(geo.add_atoms(cells[c] for c in gone)), (b, gone))
        if hidden_blocks:
            self.assertGreaterEqual(len(hidden_blocks), 2)
            self.assertTrue(rule(geo.add_atoms(cells[c] for c in cells if block_of[c] in hidden_blocks)))
        for c, a in cells.items():
            if c not in hidden:
                self.assertTrue(rule(a), c)

    def test_complementary_suppression_by_hand(self):
        big, small = self.unit(100, 30), self.unit(8, 2)
        # One small cell beside one large cell: showing the large one would give the small one away through the block total.
        cells, block_of = {"X1": big, "X2": small, "Y1": big, "Y2": big}, {"X1": "1", "X2": "1", "Y1": "2", "Y2": "2"}
        hidden, blocks, ok = geo.protect(cells, block_of, self.RULE)
        self.assertEqual((hidden, blocks, ok), ({"X1", "X2"}, set(), True))
        # Three cells: the smallest shown one goes with it, the largest stays.
        cells, block_of = {"X1": big, "X2": small, "X3": self.unit(60, 20)}, {"X1": "1", "X2": "1", "X3": "1"}
        self.assertEqual(geo.protect(cells, block_of, self.RULE)[0], {"X2", "X3"})
        # A block that fails as a whole hides every cell in it, and a second block with it.
        cells = {"X1": small, "X2": small, "Y1": big, "Y2": big, "Z1": self.unit(50, 10), "Z2": self.unit(70, 20)}
        block_of = {"X1": "1", "X2": "1", "Y1": "2", "Y2": "2", "Z1": "3", "Z2": "3"}
        hidden, blocks, ok = geo.protect(cells, block_of, self.RULE)
        self.assertEqual((blocks, ok), ({"1", "3"}, True))
        self.assertEqual(hidden, {"X1", "X2", "Z1", "Z2"})
        # A region with a single small cell cannot be shown at all.
        self.assertEqual(geo.protect({"X1": small}, {"X1": "1"}, self.RULE), ({"X1"}, {"1"}, False))
        self.assertEqual(geo.protect({}, {}, self.RULE), (set(), set(), False))

    def test_complementary_suppression_on_seeded_random_regions(self):
        rng = geo.Rng(7)
        for case in range(300):
            cells, block_of = {}, {}
            for i in range(rng.between(1, 12)):
                sites = rng.between(1, 120)
                incidents = rng.between(0, sites)
                cells["C%02d" % i] = self.unit(sites, incidents, top=rng.pick([8, 1]) * 3 * sites * GB)
                block_of["C%02d" % i] = str(rng.below(4))
            hidden, hidden_blocks, ok = geo.protect(cells, block_of, self.RULE)
            self.check_protection(cells, block_of, hidden, hidden_blocks, ok, self.RULE)
            if not ok:
                continue
            # The attack itself: every published total as an equation, and no hidden cell may be fixed by them.
            rows = [{c: 1} for c in cells if c not in hidden]
            rows += [{c: 1 for c in cells if block_of[c] == b} for b in set(block_of.values()) if b not in hidden_blocks]
            rows += [{c: 1 for c in cells}, {c: 1 for c in hidden}]
            self.assertFalse(determined(rows) & hidden, (case, hidden))

    def test_example_withholds_small_and_lopsided_cells(self):
        ex = example()
        for p in ex["body"]["periods"]:
            detail = ex["private"][p["id"]]
            states = {c["id"]: c for c in p["cells"]}
            self.assertTrue(any(c["state"] == "shown" for c in p["cells"]) and any(c["state"] == "suppressed" for c in p["cells"]) and any(c["state"] == "none" for c in p["cells"]))
            for cell, a in detail["cells"].items():
                if not geo.passes_main(a):
                    self.assertEqual(states[cell], {"id": cell, "state": "suppressed"}, "a cell that fails the rule carries no number and no reason")
            for c in p["cells"]:
                if c["state"] == "shown":
                    self.assertGreaterEqual(c["sites"], 20)
                    self.assertGreaterEqual(min(c["incidentSites"], c["sites"] - c["incidentSites"]), 5)
                    a = detail["cells"][c["id"]]
                    self.assertLessEqual(a["topBaseline"] * 2, a["baselineBytes"])
                    self.assertLessEqual(a["topIncident"] * 2, a["incidentBytes"])
                    hb = c["heartbeat"]
                    if hb["state"] == "shown":
                        self.assertGreaterEqual(min(hb["silent"], hb["determinate"] - hb["silent"]), 5, "both sides of the heartbeat split")
                        unchecked = c["incidentSites"] - hb["determinate"]
                        self.assertTrue(unchecked == 0 or unchecked >= 5, "the unchecked remainder is none or at least 5")
                    else:
                        self.assertEqual(hb, {"state": "suppressed"})
                else:
                    self.assertEqual(sorted(c), ["id", "state"])
            self.assertTrue(any(not geo.passes_main(a) and a["sites"] >= 20 for a in detail["cells"].values()), "the example has a large cell withheld for one dominant site or a thin split")
            self.assertTrue(any(geo.passes_main(detail["cells"][c]) for c in detail["hidden"]), "and a cell withheld only to protect another")

    def test_example_resists_differencing_across_parents_children_metrics_and_split_sides(self):
        ex = example()
        atoms = ("sites", "incidentSites", "baselineBytes", "incidentBytes", "continued", "silent", "insufficient")
        block_of = {c["id"]: c["block"] for c in ex["body"]["grid"]["cells"]}
        for p in ex["body"]["periods"]:
            detail = ex["private"][p["id"]]
            populated = [c["id"] for c in p["cells"] if c["state"] != "none"]
            self.assertEqual(sorted(populated), sorted(detail["cells"]))
            rows = []

            def publish(unit, members):
                """Every number a shown cell, block or region carries, as equations over the cells inside it."""
                for atom in atoms[:4]:
                    rows.append({(c, atom): 1 for c in members})
                if unit["heartbeat"]["state"] == "shown":
                    rows.append({(c, "silent"): 1 for c in members})
                    rows.append({(c, k): 1 for c in members for k in ("continued", "silent")})
            for c in p["cells"]:
                if c["state"] == "shown":
                    publish(c, [c["id"]])
                    self.assertEqual(c["metrics"], geo.metrics(c), "every metric is a function of the published counts, so the metrics add no equation")
            for b in p["blocks"]:
                if b["state"] == "shown":
                    publish(b, [c for c in populated if block_of[c] == b["id"]])
            self.assertEqual(p["region"]["state"], "shown")
            publish(p["region"]["located"], populated)
            hidden = [c["id"] for c in p["cells"] if c["state"] == "suppressed"]
            self.assertEqual(sorted(hidden), sorted(detail["hidden"]))
            rows += [{(c, "sites"): 1 for c in hidden}, {(c, "baselineBytes"): 1 for c in hidden}]
            # What anyone knows without the file: a gap site is checked as continued, silent or insufficient.
            rows += [{(c, "incidentSites"): 1, (c, "continued"): -1, (c, "silent"): -1, (c, "insufficient"): -1} for c in populated]
            fixed = determined(rows)
            for c in hidden:
                self.assertFalse({(c, a) for a in atoms} & fixed, "a withheld cell can be worked out: " + c)
            for c in p["cells"]:
                if c["state"] == "shown" and c["heartbeat"]["state"] != "shown":
                    self.assertFalse({(c["id"], a) for a in ("continued", "silent", "insufficient")} & fixed, "a withheld heartbeat split can be worked out: " + c["id"])
                if c["state"] == "shown":
                    self.assertTrue({(c["id"], a) for a in atoms[:4]} <= fixed, "the check itself sees published values as fixed")
            # Parent and child, stated directly: what a block total leaves over is two or more cells that pass the rule together.
            for b in p["blocks"]:
                gone = [c for c in hidden if block_of[c] == b["id"]]
                if b["state"] == "shown" and gone:
                    rest = geo.add_atoms(detail["cells"][c] for c in gone)
                    self.assertGreaterEqual(len(gone), 2)
                    self.assertTrue(geo.passes_main(rest))
                    shown = [c for c in p["cells"] if c["state"] == "shown" and block_of[c["id"]] == b["id"]]
                    self.assertEqual(b["sites"] - sum(c["sites"] for c in shown), rest["sites"])
            self.assertEqual(p["region"]["suppressed"], {"cells": len(hidden), "sites": sum(detail["cells"][c]["sites"] for c in hidden),
                                                         "baselineBytes": sum(detail["cells"][c]["baselineBytes"] for c in hidden)})

    def test_example_has_no_total_across_periods_to_subtract_from(self):
        body = example()["body"]
        outside = {k: v for k, v in body.items() if k not in ("periods", "experiment", "thresholds", "grid")}
        self.assertNotRegex(json.dumps(outside["sources"]) + json.dumps([k for k in outside]), r"total|allPeriods")
        self.assertTrue(all(isinstance(v, (str, list)) for v in outside.values()), "outside the periods the file holds words only")
        # A cell withheld in one period is not given away by the others: each period has its own cohort and its own totals.
        cohorts = [set(example()["private"][p["id"]]["eligible"]) for p in body["periods"]]
        self.assertTrue(cohorts[0] != cohorts[1] != cohorts[2])
        for p in body["periods"]:
            self.assertEqual(sorted(p), sorted(["id", "label", "firstDay", "lastDay", "cutoff", "region", "blocks", "cells", "sensitivity", "validation"]))

    def test_example_reconciles_exactly(self):
        ex = example()
        for p in ex["body"]["periods"]:
            detail, region = ex["private"][p["id"]], p["region"]
            grouping = detail["grouping"]
            self.assertEqual(sorted(grouping.rows), sorted(detail["eligible"]), "each eligible site exactly once")
            self.assertEqual(region["eligibleSites"], len(detail["eligible"]))
            self.assertEqual(region["eligibleBaselineBytes"], sum(e["bytes"] for e in detail["eligible"].values()))
            self.assertEqual(sum(v["sites"] for v in region["match"].values()), region["eligibleSites"])
            self.assertEqual(sum(v["bytes"] for v in region["match"].values()), region["eligibleBaselineBytes"])
            shown = [c for c in p["cells"] if c["state"] == "shown"]
            for key in ("sites", "baselineBytes"):
                self.assertEqual(sum(c[key] for c in shown) + region["suppressed"][key], region["located"][key])
            self.assertEqual(region["located"]["sites"], region["match"]["located"]["sites"])
            self.assertEqual(region["located"]["baselineBytes"], region["match"]["located"]["bytes"])
            self.assertEqual(sum(b["sites"] for b in p["blocks"] if b["state"] == "shown"), region["located"]["sites"])
            v = p["validation"]
            self.assertEqual(v["continued"] + v["silent"] + v["insufficient"], v["gaps"])
            self.assertEqual(v["gaps"], len(detail["events"]))
            classes = [r for r in v["byClass"] if r["state"] == "shown"]
            if all(r["state"] != "suppressed" for r in v["byClass"]):
                self.assertEqual(sum(r["gaps"] for r in classes), v["gaps"])
            for row in p["sensitivity"]:
                self.assertEqual(sum(part["sites"] for part in row["match"].values()), region["eligibleSites"])
            self.assertLess(grouping.used_through, grouping.cutoff)

    def test_exporter_refuses_what_must_not_leave(self):
        body = example()["body"]
        text = geo.check_public(body, ["inv-site-"])
        self.assertEqual(text, example()["text"])
        self.assertNotIn("inv-site-", text)

        def refused(change, pattern, **extra):
            tampered = copy.deepcopy(body)
            change(tampered)
            with self.assertRaisesRegex(geo.ExportRefused, pattern):
                geo.check_public(tampered, **extra)
        shown = next(i for i, c in enumerate(body["periods"][0]["cells"]) if c["state"] == "shown")
        cell = lambda b: b["periods"][0]["cells"][shown]
        refused(lambda b: cell(b).update(siteIds=["a"]), "not on the allowlist")
        refused(lambda b: b.update(movement=[]), "not on the allowlist")
        refused(lambda b: cell(b).update(sites=3), "fewer than 5 sites")
        refused(lambda b: cell(b)["heartbeat"].update(state="shown", determinate=9, silent=4), "fewer than 5 sites")
        refused(lambda b: b.update(notice="key 1" + "1Zx" * 9 + "Qm"), "looks like a key")
        refused(lambda b: b["grid"].update(extent="centre 00.000, 00.000"), "coordinate pair")
        refused(lambda b: b["thresholds"].update(freshnessSensitivityDays=[0.5, 0.25]), "coordinate pair|whole number")
        refused(lambda b: b.update(recipe="/" + "Users" + "/someone/private/panel"), "home or private path")
        refused(lambda b: b["sources"][0].update(detail="read from ." + "cache/panel"), "home or private path")
        refused(lambda b: cell(b).update(id="inv-site-00001"), "private site id", private_tokens=["inv-site-"])
        refused(lambda b: cell(b).update(id="a/b"), "not a short plain id")
        refused(lambda b: cell(b)["metrics"].update(rate=1.5), "between 0 and 1")
        with self.assertRaisesRegex(geo.ExportRefused, "invented fixture can only be published as an invented example"):
            geo.build_public(example()["source"], [], "regional aggregate", geo.EXAMPLE_TEXTS)
        with self.assertRaisesRegex(geo.ExportRefused, "stays out of the repository"):
            geo.write_private(ROOT / "research", "joins.json", {})
        with self.assertRaisesRegex(geo.ExportRefused, "stays out of the repository"):
            geo.write_private(geo.FIXTURE, "joins.json", {})
        with tempfile.TemporaryDirectory() as folder:
            self.assertTrue(geo.write_private(folder, "joins.json", {"private": True}).exists())

    def test_missing_geography_leaves_the_rest_usable(self):
        small = {"A1": (180, 400, 400, "M"), "A2": (150, 400, 400, "M"), "B1": (120, 400, 400, "L"), "B2": (0, 0, 0, "M")}
        with patch.object(geo, "EXAMPLE_CELLS", small):
            tables = geo.example_tables()
        tables["heartbeats"]["rows"] = []
        declared = geo.example_declared()
        source = geo.read_tables(tables, declared, geo.fixture_verification(declared))
        body, private = geo.build_public(source, geo.EXAMPLE_PERIODS, geo.INVENTED_KIND, geo.EXAMPLE_TEXTS)
        geo.check_public(body, ["inv-site-"])
        for p in body["periods"]:
            region = p["region"]
            self.assertEqual(region["state"], "withheld")
            self.assertGreater(region["eligibleSites"], 300)
            self.assertEqual(region["match"]["missing"], {"sites": region["eligibleSites"], "bytes": region["eligibleBaselineBytes"]})
            self.assertEqual(region["match"]["located"], {"sites": 0, "bytes": 0})
            self.assertTrue(all(c["state"] == "none" for c in p["cells"]))
            self.assertEqual(p["validation"]["state"], "shown", "gaps are still counted without any geography")
            self.assertEqual(p["validation"]["insufficient"], p["validation"]["gaps"], "and none of them is called silent")
            self.assertGreater(p["validation"]["gaps"], 20)
            private[p["id"]]["grouping"].reconcile()


class Deterministic(unittest.TestCase):
    def test_two_runs_are_byte_identical(self):
        again = geo.example_public()[0]
        self.assertEqual(again, example()["text"])
        self.assertEqual(json.dumps(fixture_tables(), sort_keys=True), json.dumps(fixture_tables(), sort_keys=True))
        self.assertNotEqual(geo.example_public(seed=geo.EXAMPLE_SEED + 1)[0], again, "the seed is what makes the example")

    def test_published_file_is_the_build_of_this_code(self):
        run = subprocess.run([sys.executable, "tools/build_geo.py"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        self.assertIn("matches", run.stdout)
        public = json.loads((ROOT / "dist" / "geo.json").read_text(encoding="utf-8"))
        self.assertEqual((public["schema"], public["kind"], public["label"]), (geo.SCHEMA, "invented example", "Example region · invented data"))
        self.assertEqual({k: v for k, v in public.items() if k != "experiment"}, json.loads(json.dumps(example()["body"])))
        self.assertEqual(public["experiment"]["label"], "Experimental · invented data · presence is a proxy")
        unknown = subprocess.run([sys.executable, "tools/build_geo.py", "--bogus"], cwd=ROOT, capture_output=True, text=True)
        self.assertNotEqual(unknown.returncode, 0)

    def test_example_text_carries_no_real_date_place_or_key(self):
        text = example()["text"]
        self.assertNotRegex(text, r"20\d\d-\d\d-\d\d|19\d\d-\d\d-\d\d")
        self.assertNotIn(geo.EXAMPLE_FIRST_DAY, text)
        self.assertIsNone(geo.KEY_LIKE.search(" ".join(v for v in json.loads(text).values() if isinstance(v, str))))


class Probe(unittest.TestCase):
    @staticmethod
    def no_network(*args, **kwargs):
        raise AssertionError("the network was contacted")

    def test_without_the_flag_it_only_says_what_it_would_ask_for(self):
        with patch.object(geo, "urlopen", self.no_network):
            plan = geo.probe()
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(geo.main(["probe"]), 0)
        self.assertFalse(plan["network"])
        self.assertNotIn("record", plan)
        self.assertEqual([r["table"] for r in plan["requests"]], ["hotspots.heartbeats", "rewards.covered_hexes"])
        self.assertTrue(all(r["url"].startswith(geo.CATALOG) and not r["reads_data_files"] for r in plan["requests"]))
        self.assertIn("No network was used", out.getvalue())
        self.assertIn("Documented, not verified", out.getvalue())

    def test_with_a_fake_catalog_it_writes_a_private_record_that_still_cannot_open_the_reader(self):
        # A made-up metadata document. The column names are placeholders, not the real schema.
        fake = {"metadata": {"format-version": 2, "current-schema-id": 0, "default-spec-id": 0, "current-snapshot-id": 9,
                             "schemas": [{"schema-id": 0, "fields": [{"id": 1, "name": "placeholder_key", "type": "string", "required": True},
                                                                     {"id": 2, "name": "placeholder_time", "type": "timestamptz", "required": True},
                                                                     {"id": 3, "name": "placeholder_position", "type": "long", "required": False}]}],
                             "partition-specs": [{"spec-id": 0, "fields": [{"source-id": 2, "transform": "day", "name": "day"}]}],
                             "snapshots": [{"snapshot-id": 9, "timestamp-ms": 1, "summary": {"total-files-size": "1000", "total-data-files": "4", "total-records": "10"}}]}}
        asked = []

        def opener(url):
            asked.append(url)
            return io.BytesIO(json.dumps(fake).encode())
        with tempfile.TemporaryDirectory() as folder, patch.object(geo, "urlopen", self.no_network):
            with self.assertRaisesRegex(geo.Refused, "--out"):
                geo.probe(True, None, opener)
            with self.assertRaisesRegex(geo.ExportRefused, "out of the repository"):
                geo.probe(True, ROOT / "research", opener)
            result = geo.probe(True, folder, opener, today="2001-01-01")
            record = json.loads(Path(result["record"]).read_text())
        self.assertEqual(asked, [r["url"] for r in geo.probe_requests()])
        self.assertEqual(record["checked"], {"schema": True, "partitions": True, "time_zone": True, "availability": True,
                                             "units": False, "location_encoding": False, "trust_semantics": False})
        self.assertEqual(record["tables"]["hotspots.heartbeats"]["total_files_bytes"], 1000)
        self.assertEqual(sorted(record["still_needed"]), ["location_encoding", "trust_semantics", "units"])
        declared = dict(fixture_declared(), location_encoding="h3-uint64", time_unit="us", h3={"cell_resolution": 8, "block_resolution": 5})
        with self.assertRaises(geo.Refused):
            geo.check_verification(record, declared)
        record["declared"].update(location_encoding="h3-uint64", trusted=["valid"])
        with self.assertRaisesRegex(geo.Refused, "Not verified: units, location_encoding, trust_semantics"):
            geo.check_verification(record, declared)

    def test_an_unreachable_catalog_is_recorded_not_hidden(self):
        def opener(url):
            raise OSError("no route")
        with tempfile.TemporaryDirectory() as folder:
            result = geo.probe(True, folder, opener, today="2001-01-01")
        self.assertEqual(result["checked"]["availability"], False)
        self.assertEqual(result["checked"]["schema"], False)

    # ---- what the first real run, on December 31, 2026, exposed. The documents below are still made up.

    @staticmethod
    def made_up(fields, snapshots, current):
        return {"metadata": {"format-version": 2, "current-schema-id": 0, "default-spec-id": 0, "current-snapshot-id": current,
                             "properties": {"created-at": "2001-01-01T00:00:00Z"},
                             "schemas": [{"schema-id": 0, "fields": fields}],
                             "partition-specs": [{"spec-id": 0, "fields": [{"source-id": 2, "transform": "day", "name": "day"}]}],
                             "sort-orders": [{"order-id": 1, "fields": [{"source-id": 1, "transform": "identity"}, {"source-id": 2, "transform": "identity"}]}],
                             "snapshots": snapshots}}

    PLACEHOLDER = [{"id": 1, "name": "placeholder_key", "type": "string", "required": True},
                   {"id": 2, "name": "placeholder_time", "type": "timestamptz", "required": True},
                   {"id": 3, "name": "placeholder_position", "type": "long", "required": False}]
    HOUR = 3600 * 1000

    @classmethod
    def snap(cls, number, operation, parent=None, **summary):
        made = {"snapshot-id": number, "timestamp-ms": number * cls.HOUR, "summary": {"operation": operation, **{k.replace("_", "-"): str(v) for k, v in summary.items()}}}
        if parent is not None:
            made["parent-snapshot-id"] = parent
        return made

    def test_snapshot_totals_that_only_repeat_the_last_write_are_not_used_as_the_size_of_the_table(self):
        # Each write says "total" = what it just added, though the write before it left rows behind. Once a day one partition is rewritten as one file.
        snaps = [self.snap(1, "append", added_records=100, total_records=100, added_files_size=3000, total_files_size=3000, total_data_files=1),
                 self.snap(2, "append", 1, added_records=110, total_records=110, added_files_size=3300, total_files_size=3300, total_data_files=1),
                 self.snap(3, "replace", 2, added_data_files=1, deleted_data_files=2, added_records=210, deleted_records=210, added_files_size=900,
                           removed_files_size=6300, changed_partition_count=1, total_records=110),
                 self.snap(4, "append", 3, added_records=120, total_records=120, added_files_size=3600, total_files_size=3600, total_data_files=1),
                 self.snap(5, "replace", 4, added_data_files=1, deleted_data_files=3, added_records=330, deleted_records=330, added_files_size=1100,
                           removed_files_size=9900, changed_partition_count=1, total_records=120),
                 self.snap(6, "append", 5, added_records=90, total_records=90, added_files_size=2700, total_files_size=2700, total_data_files=1)]
        read = geo.read_metadata(self.made_up(self.PLACEHOLDER, snaps, 6)["metadata"])
        self.assertIs(read["summary_totals_cumulative"], False)
        self.assertEqual(read["operations"], {"append": 4, "replace": 2})
        self.assertEqual((read["snapshot_first_ms"], read["snapshot_last_ms"]), (self.HOUR, 6 * self.HOUR))
        self.assertEqual(read["compaction"], {"snapshots": 2, "median_bytes_after": 1000, "median_bytes_before": 8100, "median_records": 270, "median_files_before": 2})
        self.assertEqual(read["sort_columns"], ["placeholder_key", "placeholder_time"])
        self.assertEqual(read["created_at"], "2001-01-01T00:00:00Z")
        with tempfile.TemporaryDirectory() as folder:
            result = geo.probe(True, folder, lambda url: io.BytesIO(json.dumps(self.made_up(self.PLACEHOLDER, snaps, 6)).encode()), today="2001-01-01")
            record = json.loads(Path(result["record"]).read_text())
        self.assertEqual(record["sizing"]["basis"], "daily rewrites seen in the snapshot list")
        self.assertEqual(record["sizing"]["bytes_per_rewritten_day_partition"], 1000)
        self.assertEqual(record["sizing"]["bytes_per_day_partition_before_rewrite"], 8100)
        self.assertNotIn("bytes_formula", record)

    def test_totals_that_do_add_up_are_reported_as_cumulative_and_one_snapshot_alone_proves_nothing(self):
        adds_up = [self.snap(1, "append", added_records=100, total_records=100), self.snap(2, "append", 1, added_records=10, total_records=110)]
        self.assertIs(geo.read_metadata(self.made_up(self.PLACEHOLDER, adds_up, 2)["metadata"])["summary_totals_cumulative"], True)
        alone = [self.snap(7, "append", 6, added_records=100, total_records=100, total_files_size=5000)]
        read = geo.read_metadata(self.made_up(self.PLACEHOLDER, alone, 7)["metadata"])
        self.assertIsNone(read["summary_totals_cumulative"])
        self.assertIsNone(read["compaction"])
        with tempfile.TemporaryDirectory() as folder:
            result = geo.probe(True, folder, lambda url: io.BytesIO(json.dumps(self.made_up(self.PLACEHOLDER, alone, 7)).encode()), today="2001-01-01")
            record = json.loads(Path(result["record"]).read_text())
        self.assertEqual(record["sizing"]["basis"], "unknown")
        self.assertIsNone(record["sizing"]["bytes_per_rewritten_day_partition"])

    def test_snapshots_made_inside_the_reserved_block_are_counted_and_nothing_else_is_read_from_them(self):
        inside = (date(2026, 11, 1) - geo.EPOCH).days * geo.DAY * 1000
        after = (date(2026, 12, 24) - geo.EPOCH).days * geo.DAY * 1000
        snaps = [{"snapshot-id": 1, "timestamp-ms": inside, "summary": {"operation": "replace", "added-data-files": "1", "deleted-data-files": "9", "added-records": "777",
                                                                         "added-files-size": "55555", "removed-files-size": "99999", "changed-partition-count": "1"}},
                 {"snapshot-id": 2, "timestamp-ms": after, "parent-snapshot-id": 1, "summary": {"operation": "replace", "added-data-files": "1", "deleted-data-files": "4", "added-records": "40",
                                                                                                "added-files-size": "400", "removed-files-size": "1600", "changed-partition-count": "1"}}]
        read = geo.read_metadata(self.made_up(self.PLACEHOLDER, snaps, 2)["metadata"])
        self.assertEqual(read["snapshots_listed"], 2)
        self.assertEqual(read["snapshots_made_in_reserved_block"], 1)
        self.assertEqual(read["compaction"], {"snapshots": 1, "median_bytes_after": 400, "median_bytes_before": 1600, "median_records": 40, "median_files_before": 4})
        self.assertEqual(read["snapshot_first_ms"], after)
        self.assertNotIn("55555", json.dumps(read))

    def test_a_table_that_differs_from_what_the_reader_assumes_is_reported_and_the_pilot_is_held(self):
        # Placeholder names again, chosen only to have the shape that was found: two numbers for the position, a number for trust.
        coordinates = [{"id": 1, "name": "placeholder_key", "type": "string", "required": True},
                       {"id": 2, "name": "placeholder_time", "type": "timestamptz", "required": True},
                       {"id": 3, "name": "lat", "type": "double", "required": True}, {"id": 4, "name": "lon", "type": "double", "required": True},
                       {"id": 5, "name": "placeholder_trust_multiplier", "type": "double", "required": True}]
        snaps = [self.snap(1, "append", added_records=1, total_records=1)]
        with tempfile.TemporaryDirectory() as folder:
            held = json.loads(Path(geo.probe(True, folder, lambda url: io.BytesIO(json.dumps(self.made_up(coordinates, snaps, 1)).encode()), today="2001-01-01")["record"]).read_text())
            plain = json.loads(Path(geo.probe(True, folder, lambda url: io.BytesIO(json.dumps(self.made_up(self.PLACEHOLDER, snaps, 1)).encode()), today="2001-01-01")["record"]).read_text())
        self.assertEqual(len(held["differs_from_assumed"]), 2)
        self.assertRegex(held["differs_from_assumed"][0], r"position .* lat .* lon .* not .* cell")
        self.assertRegex(held["differs_from_assumed"][1], r"placeholder_trust_multiplier .* number")
        self.assertIs(held["pilot_held"], True)
        self.assertEqual(held["checked"]["location_encoding"], False)
        self.assertEqual(plain["differs_from_assumed"], [])
        self.assertIs(plain["pilot_held"], False)

    def test_an_unreachable_catalog_says_what_kind_of_failure_it_was(self):
        import ssl
        from urllib.error import URLError

        def opener(url):
            raise URLError(ssl.SSLCertVerificationError(1, "made-up certificate failure"))
        with tempfile.TemporaryDirectory() as folder:
            result = geo.probe(True, folder, opener, today="2001-01-01")
            record = json.loads(Path(result["record"]).read_text())
            out = io.StringIO()
            with patch.object(geo, "urlopen", lambda url, timeout=None: opener(url)), redirect_stdout(out):
                geo.main(["probe", "--allow-network", "--out", folder])
        self.assertEqual(record["tables"]["hotspots.heartbeats"], {"reached": False, "error": "URLError", "reason": "SSLCertVerificationError"})
        self.assertNotIn("made-up certificate failure", json.dumps(record))
        self.assertIn("could not verify the catalog's certificate", out.getvalue())
        self.assertIn("Nothing was received", out.getvalue())

    def test_the_command_says_what_the_real_probe_found_and_what_is_still_unknown(self):
        out = io.StringIO()
        with patch.object(geo, "urlopen", self.no_network), redirect_stdout(out):
            geo.main(["probe"])
        text = out.getvalue()
        self.assertIn("Found by the probe of December 31, 2026", text)
        self.assertIn("lat and lon", text)
        self.assertIn("Documented, not verified", text)

    def test_pilot_plan_is_bounded_and_stays_out_of_the_reserved_days(self):
        days = sum(step["partitions"] for step in geo.PILOT["steps"])
        self.assertEqual(days, 55)
        self.assertIn("55 day partitions", geo.PILOT["total"])
        text = json.dumps(geo.PILOT)
        self.assertNotRegex(text, r"2026-1[12]-\d\d|2026-10-(0[6-9]|[123]\d)")
        self.assertIn("Step 1 ran", geo.PILOT["status"])
        self.assertIn("Step 2 ran", geo.PILOT["status"])
        self.assertIn("stop rule was met", geo.PILOT["status"])
        self.assertIn("Step 3: approved by Richard on December 31, 2026", geo.PILOT["status"])
        self.assertIn("The grouping join ran once", geo.PILOT["status"])
        self.assertIn("365,291,346 bytes", geo.PILOT["steps"][2]["bytes"])
        self.assertIn("Step 4: not approved, not run, and held", geo.PILOT["status"])
        self.assertIn("540,546 bytes", geo.PILOT["steps"][0]["bytes"])
        self.assertIn("13,274,284 bytes", geo.PILOT["steps"][1]["bytes"])
        self.assertTrue(all("Estimate, not confirmed" in step["bytes"] for step in geo.PILOT["steps"][3:]))
        found = geo.STEP_2
        self.assertEqual((found["day"], found["rows"], found["sites"]), ("2026-09-07", 1351747, 14234))
        self.assertEqual(sum(found["trust_values"].values()), found["rows"])
        self.assertEqual(sum(k["keys"] for k in found["usage_keys_by_kind"].values()), found["usage_keys"]["asked"])
        self.assertEqual(sum(k["with_a_heartbeat"] for k in found["usage_keys_by_kind"].values()), found["usage_keys"]["with_a_heartbeat"])
        self.assertLess(found["usage_keys"]["share"], 0.9)
        old_rule, new_rule = [rule for rule in geo.PILOT["stop_if"] if "90%" in rule]
        self.assertIn("met on December 31, 2026: 80.8%", old_rule)
        self.assertIn("Replaced", old_rule)
        self.assertIn("kind of key appears in the heartbeat table", new_rule)
        self.assertNotIn("stop rule that was met", " ".join(geo.PILOT["held_until"]))
        self.assertIn("2026-08-10 to 2026-09-06", geo.PILOT["manifest"])
        self.assertGreaterEqual(len(geo.PILOT["held_until"]), 4)

    def test_the_plan_records_the_approved_grid_trust_rule_and_manifest_read(self):
        grid = geo.PILOT["grid"]
        self.assertEqual(geo.check_grid_declaration(grid["approved"]), {"cells_per_degree": 10, "cells_per_block": 5})
        self.assertIn("Approved by Richard on December 31, 2026", grid["status"])
        self.assertIn("before any heartbeat row", grid["status"])
        self.assertIn("not equal in area", grid["limits"])
        held = " ".join(geo.PILOT["held_until"])
        self.assertNotIn("the reader has none", held)
        self.assertNotIn("approves the proposed grid", held)
        self.assertNotIn("approves the proposed trust rule", held)
        self.assertNotIn("approves reading the one wide manifest", held)
        trust = geo.PILOT["trust"]
        self.assertEqual(geo.check_trust_declaration(trust["approved"]), {"at_least": 0.25})
        self.assertIn("Approved by Richard on December 31, 2026", trust["status"])
        self.assertIn("before any heartbeat row", trust["status"])
        self.assertIn("2026-09-07", geo.PILOT["manifest"])
        self.assertIn("not a statement about the dates of the pilot", trust["source"])
        self.assertIn("0, 0", " ".join(geo.PILOT["stop_if"]))
        fields = [{"name": "lat", "type": "double"}, {"name": "lon", "type": "double"}]
        said = " ".join(geo.differs_from_assumed(fields))
        self.assertIn("latlon-grid", said)
        self.assertNotIn("no rule", said)


# ---- the latitude and longitude grid. Every coordinate below is made up and lies in the open South Pacific, far from any land,
# so that no invented site can be mistaken for a real one.

NEMO = (-48.87, -123.39)    # an invented anchor near the point of the ocean farthest from land
PER_DEGREE, PER_BLOCK = 20, 2


def grid_declared():
    return dict(fixture_declared(), location_encoding="latlon-grid", grid={"cells_per_degree": PER_DEGREE, "cells_per_block": PER_BLOCK})


def as_coordinates(tables):
    """The invented fixture again, with every abstract cell replaced by made-up coordinates. Cells A1, A2, B1, B2 and Z9 become five
    grid cells side by side; A1 and A2 share a block and so do B1 and B2. The fine cell number becomes a different point inside the cell."""
    column = {"A1": 0, "A2": 1, "B1": 2, "B2": 3, "Z9": 6}
    row0, col0 = int((NEMO[0] + 90) * PER_DEGREE) // 2 * 2, int((NEMO[1] + 180) * PER_DEGREE) // 4 * 4

    def point(cell):
        if cell is None:
            return None, None
        coarse, fine = cell.split(".")
        return ((row0 + (int(fine) + 0.5) / 10) / PER_DEGREE - 90, (col0 + column[coarse] + (int(fine) + 0.5) / 10) / PER_DEGREE - 180)
    beats = [[site, observed, received, *point(cell), trust] for site, observed, received, cell, trust in tables["heartbeats"]["rows"]]
    out = {k: v for k, v in tables.items() if k in ("usage", "partitions")}
    out["heartbeats"] = {"invented": True, "note": NOTE, "table": "heartbeats", "columns": ["site", "observed", "received", "lat", "lon", "trust"], "rows": beats}
    return out


class LatLonGrid(unittest.TestCase):
    def test_a_point_becomes_one_cell_by_a_rule_that_can_be_worked_by_hand(self):
        cell = geo.grid_cell
        self.assertEqual(cell(-90.0, -180.0, 20), "g20.0.0")
        self.assertEqual(cell(0.0, 0.0, 20), "g20.1800.3600")
        self.assertEqual(cell(89.99, 179.99, 20), "g20.3599.7199")
        self.assertEqual(cell(37, -122, 1), "g1.127.58")                       # whole numbers are fine
        self.assertEqual(cell(90.0, 0.0, 20), "g20.3599.3600", "the pole belongs to the top row: there is no row above it")
        self.assertEqual(cell(10.0, 180.0, 20), cell(10.0, -180.0, 20), "180 east and 180 west are the same line")
        # A point exactly on a line belongs to the cell to its north and east. 0.25 is stored exactly.
        self.assertEqual(cell(0.25, 0.25, 4), "g4.361.721")
        self.assertEqual(cell(math.nextafter(0.25, 0), math.nextafter(0.25, 0), 4), "g4.360.720")

    def test_the_cell_is_decided_by_exact_arithmetic_on_the_number_as_stored(self):
        exact = lambda lat, lon, n: "g%d.%d.%d" % (n, min(math.floor((Fraction(lat) + 90) * n), 180 * n - 1), math.floor((Fraction(lon) + 180) * n) % (360 * n))
        # -64.2 cannot be stored exactly: the stored number is a hair south of the line at -64.2, so it lies in row 515.
        # Plain floating-point arithmetic rounds on the way and says 516.
        self.assertEqual(math.floor((-64.2 + 90.0) * 20), 516)
        self.assertEqual(geo.grid_cell(-64.2, 0.0, 20), "g20.515.3600")
        r = random.Random(20261231)
        points = [(r.uniform(-90, 90), r.uniform(-180, 180)) for _ in range(20000)]
        for n in (1, 3, 20, 100):
            for k in range(0, 180 * n + 1, max(1, 180 * n // 400)):            # values on, just under and just over cell lines
                lat, lon = k / n - 90, 2 * k / n - 180
                points += [(a, b) for a in (lat, math.nextafter(lat, -100), math.nextafter(lat, 100)) if -90 <= a <= 90
                           for b in (lon, math.nextafter(lon, -200), math.nextafter(lon, 200)) if -180 <= b <= 180]
        for n in (1, 3, 20, 100):
            self.assertEqual([geo.grid_cell(a, b, n) for a, b in points], [exact(a, b, n) for a, b in points])

    def test_anything_that_is_not_a_place_on_earth_is_refused_and_the_value_is_not_repeated_back(self):
        for lat, lon in ((90.5, 0.0), (-90.001, 0.0), (0.0, 180.5), (0.0, -181.0), (float("nan"), 0.0), (0.0, float("inf")), (True, 0.0), ("12", 0.0), (None, 0.0), (0.0, None)):
            with self.assertRaises(geo.Refused) as caught:
                geo.grid_cell(lat, lon, 20)
            self.assertNotRegex(str(caught.exception), r"\d\.\d", "an error message must never carry a coordinate")
        for n in (0, -1, 101, 2.5, True, "20", None):
            with self.assertRaisesRegex(geo.Refused, "whole number from 1 to 100"):
                geo.grid_cell(1.0, 1.0, n)

    def test_a_block_is_a_square_of_cells_and_every_point_of_a_cell_is_in_the_same_block(self):
        self.assertEqual(geo.grid_block("g20.823.1132", 2), "g20b2.411.566")
        self.assertEqual(geo.grid_block("g20.822.1133", 2), "g20b2.411.566")
        self.assertEqual(geo.grid_block("g20.824.1132", 2), "g20b2.412.566")
        self.assertEqual(geo.grid_block("g20.3599.7199", 7), "g20b7.514.1028", "the last block of a row or column may be smaller; it is still one block")
        for bad in ("g20.3600.0", "g20.0.7200", "g0.0.0", "B4", "g20.1.2.3", "g20.-1.0", 12, None):
            with self.assertRaises(geo.Refused):
                geo.grid_block(bad, 2)
        for per_block in (1, 0, 2.5, True, None):
            with self.assertRaisesRegex(geo.Refused, "whole number of cells, 2 or more"):
                geo.grid_block("g20.0.0", per_block)

    def test_a_cell_knows_its_edges_and_its_area_and_cells_are_not_equal_in_area(self):
        b = geo.grid_bounds(geo.grid_cell(*NEMO, 20))
        self.assertTrue(b["south"] <= NEMO[0] < b["north"] and b["west"] <= NEMO[1] < b["east"])
        self.assertAlmostEqual(b["north"] - b["south"], 0.05)
        self.assertAlmostEqual(b["east"] - b["west"], 0.05)
        whole = sum(geo.grid_area_km2("g1.%d.%d" % (row, col)) for row in range(180) for col in range(360))
        self.assertAlmostEqual(whole / (4 * math.pi * geo.EARTH_RADIUS_KM ** 2), 1, places=9)
        equator, north = geo.grid_area_km2(geo.grid_cell(0.01, 10.0, 20)), geo.grid_area_km2(geo.grid_cell(60.01, 10.0, 20))
        self.assertTrue(30 < equator < 31.5, equator)                          # about 5.6 km by 5.6 km
        self.assertTrue(0.49 < north / equator < 0.51, "a cell at 60 degrees is about half as wide, so about half the area")

    def test_sample_values_are_the_evidence_for_the_encoding_check(self):
        got = geo.check_grid_values([NEMO, (NEMO[0] + 0.001, NEMO[1]), (0.0, 0.0), (0, 0), (-48.0, -120.0)], 20)
        self.assertEqual(got, {"encoding": "latlon-grid", "cells_per_degree": 20, "values_checked": 5, "distinct_cells": 3, "at_zero_zero": 2})
        with self.assertRaises(geo.Refused):
            geo.check_grid_values([NEMO, (91.0, 0.0)], 20)
        with self.assertRaisesRegex(geo.Refused, "no sample"):
            geo.check_grid_values([], 20)

    def test_the_declaration_must_name_the_grid_and_a_record_about_another_grid_opens_nothing(self):
        for grid in (None, {}, {"cells_per_degree": 20}, {"cells_per_degree": 0, "cells_per_block": 2}, {"cells_per_degree": 20, "cells_per_block": 1}, {"cells_per_degree": 20.0, "cells_per_block": 2}):
            with self.assertRaisesRegex(geo.Refused, "latitude and longitude grid needs"):
                geo.check_declaration(dict(grid_declared(), grid=grid))
        declared = grid_declared()
        record = geo.fixture_verification(declared)
        self.assertEqual(record["declared"]["grid"], {"cells_per_degree": 20, "cells_per_block": 2})
        finer = dict(declared, grid={"cells_per_degree": 50, "cells_per_block": 2})
        with self.assertRaisesRegex(geo.Refused, "different grid"):
            geo.check_verification(record, finer)
        real = dict(record, source="helium public catalog")
        with self.assertRaisesRegex(geo.Refused, "must be the one written by"):
            geo.check_verification(real, declared)


class LatLonReader(unittest.TestCase):
    """The same invented sites as the fixture, given as made-up coordinates: the joins must come out the same."""
    @classmethod
    def setUpClass(cls):
        cls.abstract = read()
        cls.declared = grid_declared()
        cls.source = geo.read_tables(as_coordinates(fixture_tables()), cls.declared, geo.fixture_verification(cls.declared))

    def test_the_joins_give_the_same_answer_as_on_the_abstract_grid(self):
        old, new = geo.group(self.abstract.as_of(CUT)), geo.group(self.source.as_of(CUT))
        self.assertEqual(sorted(old.rows), sorted(new.rows))
        pairs = set()
        for site in old.rows:
            if site == S(9):
                continue        # on the abstract grid its position is off the grid; on a latitude and longitude grid every valid point is in a cell
            self.assertEqual(old.rows[site]["category"], new.rows[site]["category"], site)
            pairs.add((old.rows[site].get("cell"), new.rows[site].get("cell")))
        self.assertEqual(len({a for a, _ in pairs}), len(pairs), "each abstract cell maps to one grid cell")
        self.assertEqual(len({b for _, b in pairs}), len(pairs), "and each grid cell to one abstract cell")
        self.assertEqual(new.rows[S(9)]["category"], "located")
        block = {a: (self.abstract.block(a), self.source.block(b)) for a, b in pairs if a}
        self.assertEqual(block["A1"][1], block["A2"][1])
        self.assertEqual(block["B1"][1], block["B2"][1])
        self.assertNotEqual(block["A1"][1], block["B1"][1])
        self.assertEqual(sum(v["sites"] for v in new.reconcile().values()), sum(v["sites"] for v in old.reconcile().values()))
        self.assertEqual(sum(v["bytes"] for v in new.reconcile().values()), sum(v["bytes"] for v in old.reconcile().values()))

    def test_coordinates_are_turned_into_cells_as_they_are_read_and_are_not_kept(self):
        positions = {h[2] for line in self.source.hb.values() for h in line}
        self.assertIn(None, positions)
        self.assertTrue(all(p is None or geo.GRID_ID.match(p) for p in positions), positions)
        kept = repr((self.source.hb, self.source.asserted, self.source.grid, self.source._coarse, self.source.stats))
        for row in as_coordinates(fixture_tables())["heartbeats"]["rows"]:
            if row[3] is not None:
                self.assertNotIn(repr(row[3]), kept)
                self.assertNotIn(repr(row[4]), kept)
        self.assertEqual(self.source.stats["heartbeat_rows"], self.abstract.stats["heartbeat_rows"])
        self.assertEqual(self.source.stats["heartbeat_duplicates"], self.abstract.stats["heartbeat_duplicates"])
        self.assertEqual(self.source.stats["heartbeat_no_position"], self.abstract.stats["heartbeat_no_position"])
        self.assertEqual(self.source.stats["heartbeat_at_zero_zero"], 0)

    def test_a_bad_coordinate_stops_the_read_and_zero_zero_is_counted_not_hidden(self):
        def with_row(lat, lon):
            tables = as_coordinates(fixture_tables())
            tables["heartbeats"]["rows"].append([S(1), at(3, 7200), at(3, 7800), lat, lon, "valid"])
            return geo.read_tables(tables, self.declared, geo.fixture_verification(self.declared))
        for lat, lon in ((95.0, 0.0), (0.0, 200.0), (float("nan"), 1.0), ("1", 1.0)):
            with self.assertRaises(geo.Refused):
                with_row(lat, lon)
        with self.assertRaisesRegex(geo.SchemaError, "both a latitude and a longitude, or neither"):
            with_row(None, 1.0)
        self.assertEqual(with_row(0.0, 0.0).stats["heartbeat_at_zero_zero"], 1)
        self.assertEqual(with_row(None, None).stats["heartbeat_no_position"], self.source.stats["heartbeat_no_position"] + 1)

    def test_two_points_in_one_cell_at_one_moment_are_two_rows_and_only_an_identical_row_is_a_repeat(self):
        tables = as_coordinates(fixture_tables())
        first = next(r for r in tables["heartbeats"]["rows"] if r[0] == S(1))
        nearby = first[:3] + [first[3] + 0.0001, first[4]] + first[5:]
        self.assertEqual(geo.grid_cell(first[3], first[4], PER_DEGREE), geo.grid_cell(nearby[3], nearby[4], PER_DEGREE))
        tables["heartbeats"]["rows"] += [nearby, list(first)]
        got = geo.read_tables(tables, self.declared, geo.fixture_verification(self.declared))
        self.assertEqual(got.stats["heartbeat_duplicates"], self.source.stats["heartbeat_duplicates"] + 1)
        self.assertEqual(len(got.hb[S(1)]), len(self.source.hb[S(1)]) + 1)

    def test_a_trust_column_of_numbers_is_refused_unless_the_declaration_gives_a_numeric_rule(self):
        tables = as_coordinates(fixture_tables())
        tables["heartbeats"]["rows"] = [r[:5] + [1.0] for r in tables["heartbeats"]["rows"]]
        with self.assertRaisesRegex(geo.SchemaError, "trust must be text"):
            geo.read_tables(tables, self.declared, geo.fixture_verification(self.declared))

    def numeric(self, value_of=None, at_least=0.25):
        """The fixture with its trust labels turned into numbers: 'valid' becomes 1.0 and anything else 0.0, unless value_of says otherwise."""
        value_of = value_of or (lambda row: 1.0 if row[5] == "valid" else 0.0)
        tables = as_coordinates(fixture_tables())
        tables["heartbeats"]["rows"] = [r[:5] + [value_of(r)] for r in tables["heartbeats"]["rows"]]
        declared = dict(self.declared, trusted={"at_least": at_least})
        return tables, declared

    def test_a_numeric_trust_rule_gives_the_same_joins_as_the_labels_it_replaces(self):
        tables, declared = self.numeric()
        got = geo.read_tables(tables, declared, geo.fixture_verification(declared))
        self.assertEqual(got.hb, self.source.hb)
        kept = self.source.stats["heartbeat_rows"] - self.source.stats["heartbeat_duplicates"]
        untrusted = self.source.stats["heartbeat_untrusted"]
        self.assertGreater(untrusted, 0)
        self.assertEqual(got.stats, dict(self.source.stats, heartbeat_trust_values={"0": untrusted, "1": kept - untrusted}))
        self.assertEqual(geo.group(got.as_of(CUT)).rows, geo.group(self.source.as_of(CUT)).rows)

    def test_the_cut_off_is_inclusive_and_each_value_is_counted(self):
        value = lambda row: 0.0 if row[5] != "valid" else (0.25 if row[0] == S(2) else 1.0)
        tables, declared = self.numeric(value, 0.25)
        loose = geo.read_tables(tables, declared, geo.fixture_verification(declared))
        self.assertTrue(all(h[3] for h in loose.hb[S(2)]), "0.25 meets a cut-off of 0.25")
        self.assertEqual(sorted(loose.stats["heartbeat_trust_values"]), ["0", "0.25", "1"])
        self.assertEqual(sum(loose.stats["heartbeat_trust_values"].values()), loose.stats["heartbeat_rows"] - loose.stats["heartbeat_duplicates"])
        tables, declared = self.numeric(value, 1.0)
        strict = geo.read_tables(tables, declared, geo.fixture_verification(declared))
        self.assertFalse(any(h[3] for h in strict.hb[S(2)]), "0.25 does not meet a cut-off of 1")
        self.assertEqual(strict.stats["heartbeat_untrusted"], loose.stats["heartbeat_untrusted"] + len(strict.hb[S(2)]))
        self.assertEqual(geo.group(strict.as_of(CUT)).rows[S(2)]["category"], "missing")

    def test_a_numeric_rule_refuses_labels_bad_numbers_and_a_record_about_another_rule(self):
        for rule in ({}, {"at_least": 0}, {"at_least": 1.5}, {"at_least": "1"}, {"at_least": True}, {"at_least": float("nan")}, {"at_least": 0.25, "other": 1}, {"min": 0.25}):
            with self.assertRaisesRegex(geo.Refused, "numeric trust rule"):
                geo.check_declaration(dict(self.declared, trusted=rule))
        tables, declared = self.numeric()
        for bad in ("valid", None, True, float("nan"), -0.1, 1.5):
            broken = dict(tables, heartbeats=dict(tables["heartbeats"], rows=tables["heartbeats"]["rows"] + [[S(1), at(3, 7200), at(3, 7800), NEMO[0], NEMO[1], bad]]))
            with self.assertRaisesRegex(geo.SchemaError, "trust must be a number from 0 to 1"):
                geo.read_tables(broken, declared, geo.fixture_verification(declared))
        with self.assertRaisesRegex(geo.Refused, "different trusted"):
            geo.read_tables(tables, declared, geo.fixture_verification(dict(declared, trusted={"at_least": 1.0})))
        with self.assertRaisesRegex(geo.Refused, "different trusted"):
            geo.read_tables(tables, declared, geo.fixture_verification(self.declared))

    def test_the_tables_must_be_the_coordinate_layout_and_an_asserted_location_cannot_be_compared(self):
        tables = as_coordinates(fixture_tables())
        with self.assertRaisesRegex(geo.SchemaError, "Unexpected: \\['asserted'\\]"):
            geo.read_tables(dict(tables, asserted=fixture_tables()["asserted"]), self.declared, geo.fixture_verification(self.declared))
        with self.assertRaisesRegex(geo.SchemaError, "missing column"):
            geo.read_tables(dict(tables, heartbeats=fixture_tables()["heartbeats"]), self.declared, geo.fixture_verification(self.declared))
        check = geo.asserted_check(self.source, geo.group(self.source.as_of(CUT)))
        self.assertEqual(check["agrees"] + check["differs"] + check["no_asserted_location"] + check["not_usable_backfill"], 0)
        self.assertGreater(check["not_compared_on_this_grid"], 0)

    def test_the_whole_invented_region_gives_the_same_published_numbers_on_grid_cells(self):
        """The example region (a few thousand made-up sites) run twice: as abstract cells, and as made-up coordinates placed so that
        each abstract cell is one grid cell and each abstract block one grid block. Both joins, the privacy gate and every metric must agree."""
        tables, declared = geo.example_tables(), geo.example_declared()
        where = {cell: (col, row) for cell, _, col, row in tables["grid"]["rows"]}
        # The example has one place that is off its abstract grid. A latitude and longitude grid has no "off the grid", so those
        # heartbeats are left out of both runs; test_the_joins_give_the_same_answer... covers what happens to such a place.
        beats = [r for r in tables["heartbeats"]["rows"] if r[3] is None or r[3].split(".")[0] in where]
        self.assertLess(len(beats), len(tables["heartbeats"]["rows"]))
        per_degree, per_block = 10, 3                      # an abstract block is 3 cells wide and 2 tall: it fills two rows of a 3 by 3 grid block
        row0, col0 = int((NEMO[0] + 90) * per_degree) // per_block * per_block, int((NEMO[1] + 180) * per_degree) // per_block * per_block

        def point(cell):
            if cell is None:
                return None, None
            (col, row), fine = where[cell.split(".")[0]], int(cell.split(".")[1])
            return (row0 + row // 2 * per_block + row % 2 + (fine + 0.5) / 10) / per_degree - 90, (col0 + col + (fine + 0.5) / 10) / per_degree - 180
        on_grid = dict(declared, location_encoding="latlon-grid", grid={"cells_per_degree": per_degree, "cells_per_block": per_block})
        old = geo.read_tables(dict(tables, heartbeats=dict(tables["heartbeats"], rows=beats)), declared, geo.fixture_verification(declared))
        new = geo.read_tables({"usage": tables["usage"], "partitions": tables["partitions"],
                               "heartbeats": dict(tables["heartbeats"], columns=list(geo.GRID_TABLES["heartbeats"]), rows=[r[:3] + [*point(r[3])] + r[4:] for r in beats])},
                              on_grid, geo.fixture_verification(on_grid))
        cell_name = {geo.grid_cell(*point(cell + ".1"), per_degree): cell for cell in where}
        block_name = {geo.grid_block(g, per_block): tables["grid"]["rows"][[r[0] for r in tables["grid"]["rows"]].index(cell)][1] for g, cell in cell_name.items()}
        self.assertEqual((len(cell_name), len(block_name)), (36, 6))
        for period in geo.EXAMPLE_PERIODS:
            want, got = geo.period_public(old, period)[0], geo.period_public(new, period)[0]
            for unit in got["cells"]:
                unit["id"] = cell_name[unit["id"]]
            for unit in got["blocks"]:
                unit["id"] = block_name[unit["id"]]
            got["cells"].sort(key=lambda u: u["id"])
            got["blocks"].sort(key=lambda u: u["id"])
            # The abstract grid lists its cells that hold no site; a latitude and longitude grid has no list of cells to be empty.
            empty = [u for u in want["cells"] if u["state"] == "none"]
            self.assertEqual(len(empty), want["region"]["cellsWithoutSites"])
            want["cells"] = [u for u in want["cells"] if u["state"] != "none"]
            self.assertEqual(got["region"].pop("cellsWithoutSites"), 0)
            want["region"].pop("cellsWithoutSites")
            self.assertEqual(got, want, period["id"])
            self.assertGreater(sum(u["state"] == "shown" for u in got["cells"]), 10)
            self.assertEqual(got["region"]["match"]["unmatched"]["sites"], 0)

    def test_real_cells_still_cannot_be_drawn_or_published(self):
        with self.assertRaisesRegex(geo.ExportRefused, "Only the abstract grid can be drawn"):
            geo.build_public(self.source, [], geo.INVENTED_KIND, {})


class OneDay(unittest.TestCase):
    """Finding one day's files in a manifest that also lists other days, and checking one day of heartbeats. Everything here is made up."""
    @staticmethod
    def listed(day, name="a", size=1000, rows=10, status=1, content=0, fmt="PARQUET", key="received_timestamp_day"):
        return {"status": status, "data_file": {"content": content, "file_format": fmt, "file_path": "made-up/%s/%s.parquet" % (day, name),
                                                "partition": {key: date.fromisoformat(day)}, "file_size_in_bytes": size, "record_count": rows,
                                                "lower_bounds": {"secret": "do not keep"}}}

    def test_only_the_files_of_the_day_asked_for_are_kept(self):
        manifest = [self.listed("2026-09-06", "before"), self.listed("2026-09-07", "one", 500, 5), self.listed("2026-09-07", "two", 700, 7, status=0),
                    self.listed("2026-09-07", "gone", 900, 9, status=2), self.listed("2026-10-05", "closed", 111, 1), self.listed("2026-12-20", "closed2", 222, 2),
                    self.listed("2026-12-31", "after")]
        got = geo.day_files(manifest, "2026-09-07")
        self.assertEqual(got, {"day": "2026-09-07", "files": [{"path": "made-up/2026-09-07/one.parquet", "bytes": 500, "rows": 5},
                                                              {"path": "made-up/2026-09-07/two.parquet", "bytes": 700, "rows": 7}],
                               "bytes": 1200, "rows": 12, "removed_entries_for_that_day": 1})
        text = json.dumps(got)
        for nothing in ("closed", "before", "after", "2026-10", "2026-12", "111", "222", "secret", "entries_read", "other"):
            self.assertNotIn(nothing, text, "nothing about any other day may be kept, counted or reported")

    def test_a_day_in_the_closed_block_is_refused_before_anything_is_read(self):
        def never():
            raise AssertionError("the manifest was read")
            yield
        for day in ("2026-10-05", "2026-11-11", "2026-12-20"):
            with self.assertRaisesRegex(geo.Refused, "stays closed"):
                geo.day_files(never(), day)
        self.assertEqual(geo.day_files([], "2026-10-04")["files"], [])
        self.assertEqual(geo.day_files([], "2026-12-21")["files"], [])

    def test_a_delete_file_or_another_format_or_partition_rule_for_that_day_stops_it(self):
        with self.assertRaisesRegex(geo.Refused, "delete file"):
            geo.day_files([self.listed("2026-09-07", content=1)], "2026-09-07")
        with self.assertRaisesRegex(geo.Refused, "not Parquet"):
            geo.day_files([self.listed("2026-09-07", fmt="ORC")], "2026-09-07")
        with self.assertRaisesRegex(geo.Refused, "partition"):
            geo.day_files([self.listed("2026-09-07", key="some_other_rule")], "2026-09-07")
        self.assertEqual(geo.day_files([self.listed("2026-10-05", content=1, fmt="ORC")], "2026-09-07")["files"], [], "another day's entries are not even inspected")

    # ---- the check of one day of heartbeats
    T0 = (date(2026, 9, 7) - geo.EPOCH).days * geo.DAY

    def rows(self):
        """(site, observed seconds, received seconds, lat, lon, trust, source). Three made-up sites in the open South Pacific."""
        a, b = (NEMO[0], NEMO[1]), (NEMO[0] + 1.0, NEMO[1] + 1.0)
        t = self.T0
        return [("inv-a", t + 10, t + 70, *a, 1.0, "gps"), ("inv-a", t + 3600, t + 3660, *a, 1.0, "gps"), ("inv-a", t + 3600, t + 3660, *a, 1.0, "gps"),       # one exact repeat
                ("inv-b", t + 20, t + 80, *a, 0.25, "skyhook"), ("inv-b", t + 7200, t + 9000, *b, 0.0, "skyhook"),                                             # seen in two cells
                ("inv-c", t - 30, t + 5, 0.0, 0.0, 0.0, "unknown"),                                                                                            # at 0, 0; observed the day before
                ("inv-d", t + 50, t + 60, 95.0, 10.0, 1.0, "gps"), ("inv-e", t + 50, t + 60, None, 10.0, 1.0, "gps")]                                           # not places on Earth

    def test_the_day_check_counts_and_never_keeps_a_key_a_coordinate_or_a_cell(self):
        got = geo.day_check(self.rows(), "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25}, usage_keys={"inv-a", "inv-b", "inv-z"}, min_sites=2)
        self.assertEqual(got["rows"], 8)
        self.assertEqual(got["repeated_rows"], 1)
        self.assertEqual(got["sites"], 5)
        self.assertEqual(got["positions"], {"placed": 5, "at_zero_zero": 1, "not_a_place_on_earth": 1, "half_given": 1, "none_given": 0})
        self.assertEqual(got["trust_values"], {"0": 2, "0.25": 1, "1": 4})
        self.assertEqual(got["trusted_rows"], {"proposed_rule": 3, "strict_rule_1_only": 2})
        self.assertEqual(got["sites_with_a_trusted_position"], {"proposed_rule": 2, "strict_rule_1_only": 1})
        self.assertEqual(got["location_source"], {"gps": 4, "skyhook": 2, "unknown": 1})
        self.assertEqual(got["sites_seen_in_more_than_one_cell"], {"sites": 1, "of_sites_with_a_position": 3, "share": 0.333333})
        self.assertEqual(got["cells"], {"with_a_site": 3, "with_at_least_min_sites": 1, "min_sites": 2, "sites_in_those_cells": 2, "share_of_placed_sites": 0.666667})
        self.assertEqual(got["observed_on_another_day"], 1)
        self.assertEqual(got["received_after_observed_seconds"], {"median": 60, "largest": 1800, "over_one_hour": 0, "negative": 0})
        self.assertEqual(got["usage_keys"], {"asked": 3, "with_a_heartbeat": 2, "share": 0.666667})
        self.assertEqual(got["blocks"], {"with_a_site": 3, "with_at_least_min_sites": 1, "min_sites": 2, "sites_in_those_blocks": 2, "share_of_placed_sites": 0.666667})
        self.assertEqual(got["heartbeat_sites_with_usage"], {"sites": 2, "of_sites": 5, "share": 0.4})
        weighed = geo.day_check(self.rows(), "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25}, usage_keys={"inv-a": 600, "inv-b": 300, "inv-z": 100}, min_sites=2)
        self.assertEqual(weighed["usage_keys"], {"asked": 3, "with_a_heartbeat": 2, "share": 0.666667, "bytes": 1000, "bytes_with_a_heartbeat": 900, "share_of_bytes": 0.9,
                                                 "with_a_trusted_position": 2, "bytes_with_a_trusted_position": 900})
        self.assertEqual(got["heartbeats_per_site"], {"median": 1, "largest": 2})
        text = json.dumps(got)
        for nothing in ("inv-", "g10.", repr(NEMO[0]), repr(NEMO[1])):
            self.assertNotIn(nothing, text)

    def test_the_day_check_refuses_a_day_in_the_closed_block_and_needs_no_usage_keys(self):
        with self.assertRaisesRegex(geo.Refused, "stays closed"):
            geo.day_check(self.rows(), "2026-10-05", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25})
        got = geo.day_check(self.rows()[:2], "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25})
        self.assertIsNone(got["usage_keys"])
        self.assertIsNone(got["heartbeat_sites_with_usage"])
        self.assertEqual(got["cells"]["min_sites"], 20)


class DaysHeld(unittest.TestCase):
    """Which days a table still holds, read from a snapshot's manifest list: a
    metadata file with one entry per manifest and no data row. Entries here are made up."""
    @staticmethod
    def entry(first, last=None, added=0, existing=1, rows=1000, content=0, spec=0, deleted=0):
        bound = lambda iso: None if iso is None else (date.fromisoformat(iso) - geo.EPOCH).days.to_bytes(4, "little", signed=True)
        return {"manifest_path": "made-up", "manifest_length": 7000, "partition_spec_id": spec, "content": content,
                "added_files_count": added, "existing_files_count": existing, "deleted_files_count": deleted,
                "added_rows_count": rows if added else 0, "existing_rows_count": rows if existing else 0, "deleted_rows_count": 0,
                "partitions": [{"contains_null": False, "lower_bound": bound(first), "upper_bound": bound(last or first)}]}

    def test_a_day_with_its_own_manifest_is_held_a_day_inside_a_wider_one_is_only_possible_and_a_day_with_none_is_missing(self):
        entries = [self.entry("2026-08-09", rows=5), self.entry("2026-08-10", rows=1100), self.entry("2026-08-10", added=2, existing=0, rows=40),
                   self.entry("2026-08-12", "2026-08-13", rows=2000), self.entry("2026-08-14", existing=0, deleted=3, rows=0), self.entry("2026-12-30", rows=9)]
        got = geo.days_held(entries, "2026-08-10", "2026-08-14")
        self.assertEqual((got["first_day"], got["last_day"], got["manifests"]), ("2026-08-09", "2026-12-30", 6))
        self.assertEqual(got["asked"], {"first": "2026-08-10", "last": "2026-08-14", "days": 5})
        self.assertEqual(got["days"], [
            {"day": "2026-08-10", "status": "held", "files": 3, "rows": 1140},
            {"day": "2026-08-11", "status": "not held", "files": 0, "rows": 0},
            {"day": "2026-08-12", "status": "inside a wider manifest", "files": None, "rows": None},
            {"day": "2026-08-13", "status": "inside a wider manifest", "files": None, "rows": None},
            {"day": "2026-08-14", "status": "not held", "files": 0, "rows": 0}])
        self.assertEqual(got["counts"], {"held": 1, "inside a wider manifest": 2, "not held": 2})
        self.assertEqual(got["delete_manifests"], 0)
        self.assertEqual(got["other_partition_rules"], 0)

    def test_nothing_is_reported_about_a_day_that_was_not_asked_for_and_the_reserved_block_cannot_be_asked_for(self):
        entries = [self.entry("2026-09-07", rows=1000), self.entry("2026-11-01", rows=777777), self.entry("2026-10-04", "2026-10-06", rows=888888), self.entry("2026-12-31", rows=5)]
        got = geo.days_held(entries, "2026-09-07", "2026-09-07")
        self.assertEqual(got["days"], [{"day": "2026-09-07", "status": "held", "files": 1, "rows": 1000}])
        self.assertNotIn("777777", json.dumps(got))
        self.assertNotIn("888888", json.dumps(got))
        self.assertNotRegex(json.dumps(got), r"2026-1[01]-\d\d")
        for first, last in (("2026-10-01", "2026-10-05"), ("2026-12-20", "2026-12-25"), ("2026-11-01", "2026-11-02"), ("2026-09-01", "2026-12-31")):
            with self.assertRaisesRegex(geo.Refused, "October 5 to December 20, 2026 stays closed"):
                geo.days_held(entries, first, last)
        with self.assertRaisesRegex(geo.Refused, "first day is after the last"):
            geo.days_held(entries, "2026-09-08", "2026-09-07")

    def test_a_wide_manifest_that_also_covers_reserved_days_still_makes_the_asked_days_possible_and_gives_nothing_but_that(self):
        # Found on the first real reading (December 31, 2026): one manifest spanned most of the table's life. Skipping it whole
        # made every asked day read "not held", which that evidence does not support.
        entries = [self.entry("2026-03-26", "2026-12-29", rows=999999), self.entry("2026-12-30", rows=5), self.entry("2026-11-02", "2026-12-31", rows=444444)]
        got = geo.days_held(entries, "2026-09-07", "2026-09-08")
        self.assertEqual(got["days"], [{"day": "2026-09-07", "status": "inside a wider manifest", "files": None, "rows": None},
                                       {"day": "2026-09-08", "status": "inside a wider manifest", "files": None, "rows": None}])
        self.assertEqual(got["manifests_touching_reserved_block"], 2)
        self.assertEqual((got["first_day"], got["last_day"]), ("2026-03-26", "2026-12-31"))    # a bound that falls inside the block is never reported
        self.assertNotRegex(json.dumps(got), r"999999|444444|2026-1[01]-\d\d")
        self.assertEqual(geo.days_held(entries, "2026-03-01", "2026-03-02")["counts"]["not held"], 2)

    def test_delete_manifests_other_partition_rules_and_missing_bounds_are_counted_not_guessed(self):
        entries = [self.entry("2026-09-07"), self.entry("2026-09-07", content=1), self.entry("2026-09-07", spec=1), self.entry(None)]
        got = geo.days_held(entries, "2026-09-07", "2026-09-07")
        self.assertEqual((got["delete_manifests"], got["other_partition_rules"], got["manifests_without_bounds"]), (1, 1, 1))
        self.assertEqual(got["days"][0], {"day": "2026-09-07", "status": "held", "files": 1, "rows": 1000})

    def test_the_pilot_days_are_the_default_question(self):
        got = geo.days_held([self.entry("2026-08-10"), self.entry("2026-10-03")])
        self.assertEqual(got["asked"], {"first": "2026-08-10", "last": "2026-10-03", "days": 55})
        self.assertEqual(got["counts"], {"held": 2, "inside a wider manifest": 0, "not held": 53})


class CommandLine(unittest.TestCase):
    def run_geo(self, *args):
        return subprocess.run([sys.executable, "pipeline/geo.py", *args], cwd=ROOT, capture_output=True, text=True)

    def test_fixture_and_gaps_commands(self):
        run = self.run_geo("fixture")
        self.assertEqual(run.returncode, 0, run.stderr)
        body = json.loads(run.stdout)
        self.assertIs(body["invented"], True)
        self.assertEqual(body["eligible"], 17)
        self.assertEqual(body["grouping"]["located"]["sites"], 10)
        gaps = json.loads(self.run_geo("gaps").stdout)
        self.assertEqual(len(gaps["gaps"]), 6)
        self.assertEqual(self.run_geo("plan").returncode, 0)
        self.assertIn("No network was used", self.run_geo("probe").stdout)


def write_fixture():
    geo.FIXTURE.mkdir(parents=True, exist_ok=True)
    for name, text in fixture_files().items():
        (geo.FIXTURE / name).write_text(text)
    print("Wrote %d invented fixture files to pipeline/fixtures/geo/" % len(fixture_files()))


class KeyKinds(unittest.TestCase):
    """Telling one kind of site key from another by the type written inside the key. Every key here is made up."""
    ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

    @classmethod
    def made_up(cls, tag, key_bytes, seed=0, version=0):
        import hashlib
        body = bytes([version, tag]) + bytes(random.Random(seed * 1000 + tag).randrange(1, 256) for _ in range(key_bytes))
        raw = body + hashlib.sha256(hashlib.sha256(body).digest()).digest()[:4]
        n, text = int.from_bytes(raw, "big"), ""
        while n:
            n, r = divmod(n, 58)
            text = cls.ALPHABET[r] + text
        return "1" * (len(raw) - len(raw.lstrip(b"\0"))) + text

    def test_the_kind_is_read_from_the_type_written_inside_the_key(self):
        self.assertEqual(geo.key_kind(self.made_up(0, 32)), "ecc_compact")
        self.assertEqual(geo.key_kind(self.made_up(1, 32)), "ed25519")
        self.assertEqual(geo.key_kind(self.made_up(3, 32)), "secp256k1")
        long_key = self.made_up(4, 263)
        self.assertEqual(geo.key_kind(long_key), "rsa")
        self.assertIn(len(long_key), (366, 367))
        self.assertIn(len(self.made_up(1, 32)), (50, 51, 52))

    def test_anything_that_does_not_check_out_is_not_given_a_kind(self):
        good = self.made_up(1, 32)
        swapped = good[:-1] + ("2" if good[-1] != "2" else "3")
        for text in (swapped, "inv-a", "", "0OIl", None, 7, self.made_up(1, 32, version=1), self.made_up(2, 32), self.made_up(9, 32), self.made_up(0x11, 32), "1" * 40):
            self.assertEqual(geo.key_kind(text), "not recognised", text)

    def test_the_day_check_counts_usage_sites_by_kind_of_key(self):
        long_keys, short_keys = [self.made_up(4, 263, i) for i in range(3)], [self.made_up(1, 32, i) for i in range(2)]
        start = (date(2026, 9, 7) - date(1970, 1, 1)).days * 86400
        rows = [(k, start + 60, start + 61, 10.01, 20.01, 1.0, "gps") for k in long_keys[:2]] + [(long_keys[0], start + 960, start + 961, 10.01, 20.01, 1.0, "gps")]
        usage = {long_keys[0]: 500, long_keys[1]: 200, long_keys[2]: 100, short_keys[0]: 150, short_keys[1]: 50}
        got = geo.day_check(rows, "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25}, usage_keys=usage, min_sites=2)
        self.assertEqual(got["usage_keys_by_kind"], {"ed25519": {"keys": 2, "with_a_heartbeat": 0, "share": 0.0, "share_of_all_usage_bytes": 0.2},
                                                     "rsa": {"keys": 3, "with_a_heartbeat": 2, "share": 0.666667, "share_of_all_usage_bytes": 0.8}})
        self.assertEqual(got["heartbeat_sites_by_kind"], {"rsa": 2})
        self.assertFalse(any(k in json.dumps(got) for k in long_keys + short_keys))
        plain = geo.day_check(rows, "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25}, usage_keys=set(usage), min_sites=2)
        self.assertEqual(plain["usage_keys_by_kind"], {"ed25519": {"keys": 2, "with_a_heartbeat": 0, "share": 0.0}, "rsa": {"keys": 3, "with_a_heartbeat": 2, "share": 0.666667}})
        self.assertIsNone(geo.day_check(rows, "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25})["usage_keys_by_kind"])

    def test_a_row_that_was_paid_but_sent_no_usage_report_is_not_a_usage_site(self):
        start = (date(2026, 9, 7) - date(1970, 1, 1)).days * 86400
        a, b, c = self.made_up(4, 263, 1), self.made_up(4, 263, 2), self.made_up(1, 32, 3)
        rows = [(k, start + 60, start + 61, 10.01, 20.01, 1.0, "gps") for k in (a, b)]
        got = geo.day_check(rows, "2026-09-07", {"cells_per_degree": 10, "cells_per_block": 5}, {"at_least": 0.25}, usage_keys={a: 0, b: None, c: None}, min_sites=2)
        self.assertEqual(got["usage_keys"]["asked"], 1)
        self.assertEqual(got["usage_keys"]["no_usage_report"], 2)
        self.assertEqual(got["usage_keys_by_kind"], {"rsa": {"keys": 1, "with_a_heartbeat": 1, "share": 1.0, "share_of_all_usage_bytes": None}})
        for step in (geo.STEP_2, geo.STEP_3):
            self.assertIn("sent no usage report", step["correction"])

    def test_the_record_of_step_3_says_what_was_fetched_and_what_has_not_run(self):
        got = geo.STEP_3
        self.assertEqual((got["days"], got["day_count"], got["files"], got["bytes"]), (["2026-08-10", "2026-09-06"], 28, 28, 365291346))
        self.assertLess(got["days"][1], "2026-10-05")
        self.assertLess(got["largest_day_bytes"], 500_000_000)
        self.assertEqual((got["repeated_rows"], got["positions_not_placed"], got["positions_at_zero_zero"]), (0, 0, 0))
        self.assertLess(got["sites_in_more_than_one_cell_share"][1], 0.01)
        self.assertGreaterEqual(got["rsa_share_with_a_heartbeat"][0], 0.9)
        self.assertEqual((got["heartbeat_site_kinds"], got["ed25519_site_days_with_a_heartbeat"]), (["rsa"], 0))
        self.assertEqual(got["stop_rules_met"], [])
        join = got["grouping_join"]
        for t in (join["by_category"], join["strict_trust_1_only"], join["fresh_7_days"], join["fresh_14_days"]):
            self.assertEqual((sum(v[0] for v in t.values()), sum(v[1] for v in t.values())), tuple(join["eligible"]))
        for i in (0, 1):
            self.assertEqual(sum(v[i] for kind in join["by_kind_of_key"].values() for v in kind.values()), join["eligible"][i])
        self.assertEqual(join["by_kind_of_key"]["ed25519"]["missing"], [3927, 471997937388453])
        self.assertEqual(join["heartbeat_rows"], got["rows"])
        self.assertIn("Nothing after the cutoff", join["note"])

    def test_the_plan_records_what_the_two_kinds_of_key_are_and_what_is_not_proven(self):
        kinds = geo.STEP_2["usage_keys_by_kind"]
        self.assertEqual({k: (v["keys"], v["with_a_heartbeat"]) for k, v in kinds.items()}, {"rsa": (10075, 9800), "ed25519": (2061, 0)})
        self.assertEqual(geo.STEP_2["heartbeat_sites_by_kind"], {"rsa": 14234})
        found = geo.KEY_KINDS
        self.assertIn("not proven", found["status"].lower())
        change = found["change_to_the_stop_rule"]
        self.assertIn("Approved by Richard on December 31, 2026, as proposed", change["status"])
        self.assertIn("stay on record", change["status"])
        self.assertEqual(change["on_2026_09_07"], {"kind": "rsa", "keys": 10075, "with_a_heartbeat": 9800, "share": 0.972705, "line": 0.9, "met": False})
        self.assertEqual(change["left_outside_that_day"], {"share_of_sites": 0.169825, "share_of_bytes": 0.201609})
        self.assertTrue(all(source.startswith("https://") for source in found["sources"]))


class SignOff(unittest.TestCase):
    """A person's sign-off on the three checks metadata cannot settle. Every record here is made up and lives in a temporary folder."""
    YES = {c: "I confirm " + c for c in ("units", "location_encoding", "trust_semantics")}

    @staticmethod
    def probe_record(**change):
        record = {"schema": geo.VERIFICATION_SCHEMA, "source": "helium public catalog", "written_by": geo.PROBE_NAME, "made": "2001-01-01",
                  "declared": {"location_encoding": None, "time_unit": "us", "time_zone": "UTC", "partition": "utc-day", "trusted": None},
                  "checked": {"schema": True, "partitions": True, "time_zone": True, "availability": True, "units": False, "location_encoding": False, "trust_semantics": False}}
        return dict(record, **change)

    @staticmethod
    def real(**change):
        declared = {"location_encoding": "latlon-grid", "grid": {"cells_per_degree": 10, "cells_per_block": 5}, "time_unit": "us", "time_zone": "UTC", "partition": "utc-day",
                    "trusted": {"at_least": 0.25}, "first_day": "2026-08-10", "last_day": "2026-09-06"}
        return dict(declared, **change)

    def sign(self, folder, record=None, answers=None, by="A. Person"):
        source = Path(folder) / "geo-verification.json"
        source.write_text(json.dumps(record or self.probe_record()))
        return geo.sign_off(source, self.YES if answers is None else answers, by, today="2001-01-02")

    def test_a_signed_record_opens_the_gate_and_the_probes_own_record_is_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            path = self.sign(folder)
            before = (Path(folder) / "geo-verification.json").read_text()
            signed = json.loads(Path(path).read_text())
        self.assertEqual(Path(path).name, "geo-verification-signed.json")
        self.assertEqual(before, json.dumps(self.probe_record()))
        self.assertIs(geo.check_verification(signed, self.real()), signed)
        self.assertTrue(all(signed["checked"][c] for c in geo.ALL_CHECKS))
        self.assertEqual((signed["sign_off"]["by"], signed["sign_off"]["on"]), ("A. Person", "2001-01-02"))
        self.assertEqual(signed["sign_off"]["statements"], {c: geo.SIGN_OFF[c]["statement"] for c in self.YES})
        self.assertEqual(signed["sign_off"]["days"], ["2026-08-10", "2026-09-07"])
        self.assertEqual(signed["declared"]["grid"], geo.PILOT["grid"]["approved"])
        self.assertEqual(signed["declared"]["trusted"], geo.PILOT["trust"]["approved"])

    def test_every_check_needs_its_own_exact_words_or_nothing_is_written(self):
        for check in self.YES:
            for said in (None, "", "yes", "I confirm", "i confirm " + check, self.YES[check] + " "):
                answers = dict(self.YES)
                if said is None:
                    del answers[check]
                else:
                    answers[check] = said
                with tempfile.TemporaryDirectory() as folder:
                    with self.assertRaisesRegex(geo.Refused, "Not confirmed: " + check):
                        self.sign(folder, answers=answers)
                    self.assertEqual([p.name for p in Path(folder).iterdir()], ["geo-verification.json"])
        for by in ("", "   ", None):
            with tempfile.TemporaryDirectory() as folder, self.assertRaisesRegex(geo.Refused, "name"):
                self.sign(folder, by=by)

    def test_only_the_probes_own_finished_record_can_be_signed_and_only_once(self):
        for bad in (self.probe_record(written_by="somebody"), self.probe_record(source=geo.INVENTED), self.probe_record(schema="other"),
                    self.probe_record(checked=dict(self.probe_record()["checked"], partitions=False)), self.probe_record(sign_off={"by": "x"}),
                    self.probe_record(declared=dict(self.probe_record()["declared"], time_unit="ms"))):
            with tempfile.TemporaryDirectory() as folder, self.assertRaises(geo.Refused):
                self.sign(folder, record=bad)
        with tempfile.TemporaryDirectory() as folder:
            path = self.sign(folder)
            first = Path(path).read_text()
            with self.assertRaisesRegex(geo.Refused, "already"):
                self.sign(folder, by="Another Person")
            self.assertEqual(Path(path).read_text(), first)

    def test_a_record_that_says_checked_without_a_sign_off_opens_nothing(self):
        with tempfile.TemporaryDirectory() as folder:
            signed = json.loads(Path(self.sign(folder)).read_text())
        for spoil in (lambda r: r.pop("sign_off"), lambda r: r["sign_off"].pop("by"), lambda r: r["sign_off"]["statements"].pop("units"),
                      lambda r: r["sign_off"]["statements"].update(trust_semantics="Something else was confirmed.")):
            record = json.loads(json.dumps(signed))
            spoil(record)
            with self.assertRaisesRegex(geo.Refused, "sign-off"):
                geo.check_verification(record, self.real())

    def test_the_sign_off_covers_the_days_that_were_checked_and_the_approved_rules_only(self):
        with tempfile.TemporaryDirectory() as folder:
            signed = json.loads(Path(self.sign(folder)).read_text())
        geo.check_verification(signed, self.real(last_day="2026-09-07"))
        for days in ({"first_day": "2026-08-09"}, {"last_day": "2026-09-08"}, {"last_day": "2026-10-05"}, {"first_day": "2026-10-05", "last_day": "2026-10-06"}):
            with self.assertRaisesRegex(geo.Refused, "days"):
                geo.check_verification(signed, self.real(**days))
        for other in ({"grid": {"cells_per_degree": 20, "cells_per_block": 5}}, {"trusted": {"at_least": 1}}, {"time_unit": "ms"}):
            with self.assertRaisesRegex(geo.Refused, "different"):
                geo.check_verification(signed, self.real(**other))

    def test_the_command_shows_the_checks_and_signs_only_at_a_keyboard(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "geo-verification.json"
            source.write_text(json.dumps(self.probe_record()))
            shown = io.StringIO()
            with contextlib.redirect_stdout(shown):
                self.assertEqual(geo.main(["sign-off", "--record", str(source)]), 0)
            for check in self.YES:
                self.assertIn(geo.SIGN_OFF[check]["statement"], shown.getvalue())
            self.assertIn("Nothing was signed", shown.getvalue())
            with patch.object(sys, "stdin", io.StringIO("\n".join([*self.YES.values(), "A. Person"]) + "\n")), contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaisesRegex(geo.Refused, "keyboard"):
                    geo.main(["sign-off", "--record", str(source), "--confirm"])
            self.assertEqual([p.name for p in Path(folder).iterdir()], ["geo-verification.json"])
            typed = iter([*self.YES.values(), "A. Person"])
            with patch.object(geo, "at_a_keyboard", lambda: True), patch("builtins.input", lambda prompt="": next(typed)), contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(geo.main(["sign-off", "--record", str(source), "--confirm"]), 0)
            self.assertTrue((Path(folder) / "geo-verification-signed.json").exists())

    def test_what_is_put_to_the_person_is_the_evidence_that_was_counted(self):
        self.assertEqual(sorted(geo.SIGN_OFF), sorted(geo.PERSON_CHECKS))
        found = geo.SIGN_OFF_EVIDENCE
        self.assertEqual(found["rows"], geo.STEP_2["rows"] + geo.STEP_3["rows"])
        self.assertEqual(sum(r["rows"] for r in found["distance_and_trust"]), found["rows"])
        for row in found["distance_and_trust"]:
            want = 0 if not row["validated"] or row["meters"] == "over 400" else {"0 to 300": 1, "301 to 400": 0.25}[row["meters"]]
            self.assertEqual(row["trust"], want)
        for check in geo.SIGN_OFF.values():
            self.assertTrue(check["statement"] and check["evidence"] and check["not_shown"])


class GroupingRun(unittest.TestCase):
    """The run of join 1 on many rows: split by site, each part through the full reader, then added up. Everything here is made up."""
    def setUp(self):
        import geo_join
        self.run = geo_join
        self.declared = grid_declared()
        self.tables = as_coordinates(fixture_tables())
        self.record = geo.fixture_verification(self.declared)

    def whole(self):
        return self.run.join_part(self.tables, self.declared, self.record, CUT)

    def test_splitting_by_site_gives_the_same_counts_as_one_read(self):
        whole = self.run.finish([self.whole()], min_sites=2)
        for parts in (2, 3, 7):
            split = [self.run.join_part(self.run.only_part(self.tables, i, parts), self.declared, self.record, CUT) for i in range(parts)]
            self.assertEqual(self.run.finish(split, min_sites=2), whole)
        grouping = geo.group(geo.read_tables(self.tables, self.declared, self.record).as_of(CUT))
        self.assertEqual(whole["eligible"]["sites"], len(grouping.eligible))
        self.assertEqual({c: whole["by_category"][c] for c in geo.CATEGORIES}, grouping.totals())
        self.assertEqual(whole["reader"]["heartbeat_rows"], len(self.tables["heartbeats"]["rows"]))

    def test_every_site_lands_in_exactly_one_part(self):
        sites = ["made-up-%d" % i for i in range(500)]
        parts = [self.run.part_of(s, 7) for s in sites]
        self.assertEqual(sorted(set(parts)), list(range(7)))
        self.assertEqual(parts, [self.run.part_of(s, 7) for s in sites])

    def test_the_result_holds_counts_and_no_site_or_cell(self):
        text = json.dumps(self.run.finish([self.whole()], min_sites=2))
        self.assertNotRegex(text, r"g\d+\.\d+|g\d+b\d+|inv-")
        self.assertEqual(set(json.loads(text)), {"eligible", "by_category", "by_kind_of_key", "moved", "freshness", "cells", "blocks", "reader", "strict_trust_1_only"})

    def test_parts_that_share_a_site_or_lose_bytes_are_refused(self):
        part = self.whole()
        with self.assertRaisesRegex(geo.ReconcileError, "two parts"):
            self.run.finish([part, part], min_sites=2)
        broken = copy.deepcopy(part)
        broken["by_category"]["located"]["bytes"] += 1
        with self.assertRaises(geo.ReconcileError):
            self.run.finish([broken], min_sites=2)

    def test_the_strict_rule_is_the_same_join_with_partly_trusted_rows_left_out(self):
        declared = dict(self.declared, trusted={"at_least": 0.25})
        tables = copy.deepcopy(self.tables)
        rows, trusted = tables["heartbeats"]["rows"], set(self.declared["trusted"])
        base = geo.group(geo.read_tables(self.tables, self.declared, self.record).as_of(CUT))
        partly = [s for s, r in sorted(base.rows.items()) if r["category"] == "located"][:2]       # two sites whose position is only ever partly trusted
        for i, row in enumerate(rows):
            row[5] = (0.25 if row[0] in partly or i % 3 == 0 else 1) if row[5] in trusted else 0
        record = geo.fixture_verification(declared)
        got = self.run.finish([self.run.join_part(tables, declared, record, CUT)], min_sites=2)
        for row in rows:
            row[5] = 1 if row[5] == 1 else 0
        strict = geo.group(geo.read_tables(tables, declared, record).as_of(CUT)).totals()
        self.assertEqual(got["strict_trust_1_only"], strict)
        self.assertEqual(got["by_category"], base.totals())
        self.assertGreaterEqual(strict["missing"]["sites"], base.totals()["missing"]["sites"] + 2)

    def test_cells_and_blocks_are_counted_by_the_rule_for_showing_a_place(self):
        source = geo.read_tables(self.tables, self.declared, self.record)
        grouping = geo.group(source.as_of(CUT))
        places = {"cells": {}, "blocks": {}}
        for site, row in grouping.rows.items():
            if row["category"] == "located":
                for name, place in (("cells", row["cell"]), ("blocks", source.block(row["cell"]))):
                    places[name].setdefault(place, []).append(grouping.eligible[site]["bytes"])
        self.assertLess(len(places["blocks"]), len(places["cells"]))
        sizes = sorted({len(v) for name in places for v in places[name].values()})
        for least in sizes + [sizes[-1] + 1]:
            for top in (10, 30, 50, 100):
                got = self.run.finish([self.whole()], min_sites=least, top=top)
                for name in places:
                    enough = [v for v in places[name].values() if len(v) >= least]
                    even = [v for v in enough if max(v) * 100 <= top * sum(v)]
                    self.assertEqual(got[name], {"with_a_located_site": len(places[name]), "min_sites": least, "with_min_sites": len(enough), "sites_in_them": sum(map(len, enough)),
                                                 "also_no_site_above_%d_percent_of_bytes" % top: len(even), "sites_in_those": sum(map(len, even))})

    def test_nothing_is_opened_without_a_signed_record_and_a_finished_run_is_not_repeated(self):
        with tempfile.TemporaryDirectory() as folder:
            unsigned = Path(folder) / "geo-verification.json"
            unsigned.write_text(json.dumps(SignOff.probe_record()))
            with patch.object(self.run, "load_part", side_effect=AssertionError("a data file was opened")), patch.object(self.run, "check_files", side_effect=AssertionError("a data file was opened")):
                for record in (unsigned, Path(folder) / "no-such-file.json"):
                    with self.assertRaises(geo.Refused):
                        self.run.run(record, folder)
                signed = geo.sign_off(unsigned, SignOff.YES, "A. Person")
                (Path(folder) / self.run.RESULT).write_text("{}")
                with self.assertRaisesRegex(geo.Refused, "already"):
                    self.run.run(signed, folder)

    def test_the_declared_days_are_the_28_days_of_step_3(self):
        d = self.run.DECLARED
        self.assertEqual((d["first_day"], d["last_day"], d["grid"], d["trusted"]), ("2026-08-10", "2026-09-06", geo.PILOT["grid"]["approved"], geo.PILOT["trust"]["approved"]))
        self.assertEqual(geo.check_declaration(d)[1], 28)


if __name__ == "__main__":
    if sys.argv[1:] == ["--write-fixture"]:
        write_fixture()
    else:
        unittest.main()
