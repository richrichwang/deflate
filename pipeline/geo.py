"""Geography for Deflate: an offline reader, two separate joins and a public export.

    python3 pipeline/geo.py probe                  no network: prints what a metadata probe would ask for
    python3 pipeline/geo.py probe --allow-network --out FOLDER
                                                   metadata only, saved to a private folder outside the repository
    python3 pipeline/geo.py plan                   the bounded development-only pilot, as a plan. Nothing is fetched
    python3 pipeline/geo.py days --manifest-list FILE
                                                   no network: whether a saved manifest list shows the pilot's days are held
    python3 pipeline/geo.py fixture                run both joins on the tiny invented fixture and print totals
    python3 pipeline/geo.py gaps                   the 14-day reporting gaps found in the invented fixture

Standard library only. Nothing here contacts the network unless `probe` is
given --allow-network. That flag was used once, on December 31, 2026, with a
person's approval: two metadata documents, no data rows. One more metadata file,
the snapshot's manifest list, was fetched the same day with the project's
existing reader and read by days_held(). What they showed is in KNOWN below and
in research/GEOGRAPHY.md. The real table is NOT what the reader
first assumed: its position is lat and lon, not a cell index, and its trust
column is a number. The reader has since been given a latitude and longitude
grid for the first and a numeric trust rule for the second, both tested on
invented rows. One real day has been read, with a person's approval: the
heartbeats of September 7, 2026, checked by day_check() as counts only
(STEP_2 below). The 28 days before it followed, and on
those join 1 ran once (STEP_3, pipeline/geo_join.py), after a person signed the
three checks. Join 2 has still met invented tables only.

Three rules shape the code.

1. Nothing is converted on a guess. The reader takes a declared location
   encoding, time unit, time zone and partition rule, and refuses to read a
   single row unless a verification record says each of them was checked. An
   integer is never turned into a place by assuming what it means.

2. Two joins that never mix.
   group()     Where was each eligible site, as far as anyone could know at
               the decision cutoff? It reads through a DecisionView, which
               cannot return a heartbeat observed or received at or after
               the cutoff. Its result may feed a planner.
   validate()  Did a 14-day usage-report gap coincide with heartbeats that
               carried on? It reads the outcome window on purpose. Its result
               is a Validation, and planner_inputs() refuses one.

3. Positions, keys, aliases and movement never leave memory, except into a
   folder the caller names outside the repository. The public file is built by
   build_public() and passed through check_public(): an allowlist of fields,
   coarse cells only, small and concentrated cells withheld, and enough extra
   cells withheld that a hidden cell cannot be worked out by subtraction.

A missing usage report is "no report". It is never read as a closure.
"""
from datetime import date, timedelta
from pathlib import Path
from urllib.request import urlopen
import argparse
import hashlib
import json
import math
import re
import statistics
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FIXTURE = HERE / "fixtures" / "geo"

SCHEMA = "deflate-geo-1"
VERIFICATION_SCHEMA = "signal-geo-verification-1"
INVENTED = "invented fixture"
INVENTED_KIND = "invented example"
LABEL = "Example region · invented data"
PROBE_NAME = "pipeline/geo.py probe"
SIGNED_NAME = "geo-verification-signed.json"
DAY = 86400
EPOCH = date(1970, 1, 1)

# The reporting-gap rule is the approved one in research/gaps.js: 14 calendar
# days in a row with no usage report, every one of them covered. A report of
# zero bytes is a report.
GAP_DAYS, PRE_DAYS, RETURN_DAYS = 14, 28, 28
# Daily traffic over the 28 baseline days, in GB. Same classes as research/gaps.js.
CLASSES = (("no traffic", 1e-12), ("under 1 GB a day", 1), ("1 to 12.5 GB a day", 12.5), ("12.5 GB a day or more", float("inf")))

# Conservative starting values from the brief. Lower values need a reason in writing.
THRESHOLDS = {
    "minSites": 20,            # distinct eligible sites in a displayed cell, per period
    "minSide": 5,              # sites on each side of any published two-way split
    "maxTopSharePct": 50,      # one site may carry at most this share of a published byte total
    "freshnessDays": 28,       # a position older than this, measured back from the cutoff, is stale
    "freshnessSensitivityDays": [7, 14, 28, 56],
    "settleObservations": 2,   # a move counts once the new cell has been seen this many times
    "gapDays": GAP_DAYS, "baselineDays": PRE_DAYS, "returnDays": RETURN_DAYS,
    "minHeartbeatDays": 1,     # validated heartbeat days inside a gap that count as "continued"
}

# The neutral columns the joins use. A real table maps onto these names through
# declared["columns"]; any column that is not declared is refused.
TABLES = {
    "heartbeats": ("site", "observed", "received", "cell", "trust"),
    "asserted": ("site", "asserted_cell", "asserted_at"),
    "usage": ("site", "day", "bytes"),
    "partitions": ("feed", "day", "state"),
    "grid": ("cell", "block", "col", "row"),
}
FEEDS = ("usage", "heartbeats")
STATES = ("complete", "partial", "missing")
REQUIRED_CHECKS = ("schema", "units", "time_zone", "partitions", "location_encoding", "trust_semantics")
ALL_CHECKS = REQUIRED_CHECKS + ("availability",)
TIME_UNITS = {"s": 1, "ms": 1000, "us": 1000000}


class GeoError(Exception):
    """Something this module will not do. Nothing is worked around."""


class Refused(GeoError):
    """The reader will not read this input as declared."""


class SchemaError(Refused):
    """A table does not have exactly the declared columns, or a value has the wrong shape."""


class Incomplete(GeoError):
    """A period that cannot be reported: part of what it needs is not in the data or not verified."""


class ReconcileError(GeoError):
    """Sites or bytes were lost or counted twice. The join result is not used."""


class OutcomeLeak(GeoError):
    """Something from an outcome window was about to reach a planner."""


class ExportRefused(GeoError):
    """The public file would carry a field or a value it must not carry."""


# ---------------------------------------------------------------- location encodings

ABSTRACT = re.compile(r"^([A-Z][0-9]{1,2})\.([0-9])$")


def abstract_coarse(value):
    """'B4.3' -> 'B4'. Abstract fixture cells only: a letter row, a column number, a fine cell number."""
    if not isinstance(value, str):
        raise Refused("A position that is not text cannot be an abstract cell. Coordinates are never inferred from an unknown number.")
    m = ABSTRACT.match(value)
    if not m:
        raise Refused("Not an abstract cell id: " + repr(value)[:40])
    return m.group(1)


def h3_parts(index):
    """Read the documented H3 cell layout out of a 64-bit number: 1 reserved bit,
    4 mode bits, 3 reserved bits, 4 resolution bits, 7 base-cell bits, then 15
    digits of 3 bits each. Returns (resolution, base cell, digits) or raises.
    This reads a layout. It does not produce a coordinate, and it has not been
    compared with the H3 library (not installed here)."""
    if isinstance(index, bool) or not isinstance(index, int) or not 0 < index < 1 << 63:
        raise Refused("Not a 63-bit positive integer, so not an H3 cell index")
    mode, reserved, res, base = (index >> 59) & 15, (index >> 56) & 7, (index >> 52) & 15, (index >> 45) & 127
    digits = [(index >> (3 * (14 - i))) & 7 for i in range(15)]
    if mode != 1 or reserved or base > 121 or any(d == 7 for d in digits[:res]) or any(d != 7 for d in digits[res:]):
        raise Refused("The bits do not form an H3 cell index")
    return res, base, digits


def h3_parent(index, resolution):
    """The coarser cell that contains an H3 cell, by bit arithmetic alone."""
    res, _, _ = h3_parts(index)
    if not 0 <= resolution <= res:
        raise Refused("An H3 cell at resolution %d has no parent at resolution %d" % (res, resolution))
    out = (index & ~(15 << 52)) | (resolution << 52)
    for i in range(resolution, 15):
        out |= 7 << (3 * (14 - i))
    return out


def check_h3_values(values):
    """Evidence for the 'location_encoding' check, from sample values: every one
    must be a valid H3 cell index and all must share one resolution."""
    seen = set()
    for v in values:
        seen.add(h3_parts(v)[0])
    if len(seen) != 1:
        raise Refused("The sample is not one H3 resolution: " + str(sorted(seen)))
    return {"encoding": "h3-uint64", "resolution": seen.pop(), "values_checked": len(values)}


# A latitude and longitude grid. The rule, in full:
#
#     row    = floor((latitude + 90)   * cells_per_degree)      the pole itself goes in the top row
#     column = floor((longitude + 180) * cells_per_degree)      180 east is the same line as 180 west
#     cell   = "g<cells_per_degree>.<row>.<column>"
#     block  = the square of cells_per_block by cells_per_block cells that contains the cell
#
# It is worked in whole-number arithmetic on the number exactly as it is stored,
# so a point one floating-point step from a cell line cannot land in the wrong
# cell. It needs no library and no network, and a person can check it by hand.
#
# What it is not. The cells are not equal in area: they keep their height and
# narrow toward the poles (grid_area_km2 gives the area). They are squares, not
# hexagons, and they are not H3 cells, so nothing placed by this rule can be
# matched to a table that stores H3 indexes. A site that sits near a cell line
# and whose reported position wobbles will appear in two cells.
GRID_MAX_PER_DEGREE = 100     # about 1.1 km north to south. Nothing finer: a cell is for counting sites, not for finding one
EARTH_RADIUS_KM = 6371.0088   # the mean radius, for areas only
GRID_ID = re.compile(r"^g([1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$")


def _per_degree(n):
    if type(n) is not int or not 1 <= n <= GRID_MAX_PER_DEGREE:
        raise Refused("Cells per degree must be a whole number from 1 to %d" % GRID_MAX_PER_DEGREE)
    return n


def _degrees(value, limit, what):
    """A coordinate as an exact fraction. The message never repeats the value: a coordinate is private."""
    if type(value) not in (int, float) or value != value or not -limit <= value <= limit:
        raise Refused("%s must be a number from -%d to %d. Nothing was converted." % (what, limit, limit))
    return value.as_integer_ratio()


def grid_cell(lat, lon, cells_per_degree):
    """The grid cell that contains a point, by the rule above."""
    n = _per_degree(cells_per_degree)
    (p, q), (r, t) = _degrees(lat, 90, "Latitude"), _degrees(lon, 180, "Longitude")
    return "g%d.%d.%d" % (n, min((p + 90 * q) * n // q, 180 * n - 1), (r + 180 * t) * n // t % (360 * n))


def grid_parts(cell):
    """'g20.822.1132' -> (20, 822, 1132), or Refused if it is not a cell of this kind of grid."""
    m = GRID_ID.match(cell) if isinstance(cell, str) else None
    if m:
        n, row, col = (int(g) for g in m.groups())
        if n <= GRID_MAX_PER_DEGREE and row < 180 * n and col < 360 * n:
            return n, row, col
    raise Refused("Not a cell of a latitude and longitude grid")


def grid_block(cell, cells_per_block):
    """The block a cell belongs to. At the top row and the last column a block may hold fewer cells."""
    if type(cells_per_block) is not int or cells_per_block < 2:
        raise Refused("A block must be a whole number of cells, 2 or more, on each side")
    n, row, col = grid_parts(cell)
    return "g%db%d.%d.%d" % (n, cells_per_block, row // cells_per_block, col // cells_per_block)


def grid_bounds(cell):
    """The edges of a cell, in degrees. A cell holds its south and west edges, not its north and east ones."""
    n, row, col = grid_parts(cell)
    return {"south": row / n - 90, "north": (row + 1) / n - 90, "west": col / n - 180, "east": (col + 1) / n - 180}


def grid_area_km2(cell):
    """The area of a cell on a sphere. Cells of one grid differ: a count per cell is not a density."""
    b = grid_bounds(cell)
    return EARTH_RADIUS_KM ** 2 * math.radians(b["east"] - b["west"]) * (math.sin(math.radians(b["north"])) - math.sin(math.radians(b["south"])))


def check_grid_values(values, cells_per_degree):
    """Evidence for the 'location_encoding' check when the position is two
    numbers: every (latitude, longitude) pair in the sample must be a place on
    Earth. Pairs at exactly 0, 0 are counted, because that point is open ocean
    and is a common stand-in for "no position"; a person decides what they mean."""
    cells, zero, count = set(), 0, 0
    for lat, lon in values:
        cells.add(grid_cell(lat, lon, cells_per_degree))
        zero += lat == 0 and lon == 0
        count += 1
    if not count:
        raise Refused("There is no sample to check")
    return {"encoding": "latlon-grid", "cells_per_degree": cells_per_degree, "values_checked": count, "distinct_cells": len(cells), "at_zero_zero": zero}


def check_grid_declaration(grid):
    ok = isinstance(grid, dict) and sorted(grid) == ["cells_per_block", "cells_per_degree"] and type(grid["cells_per_degree"]) is int \
        and 1 <= grid["cells_per_degree"] <= GRID_MAX_PER_DEGREE and type(grid["cells_per_block"]) is int and grid["cells_per_block"] >= 2
    if not ok:
        raise Refused("A latitude and longitude grid needs exactly two whole numbers: cells_per_degree (1 to %d) and cells_per_block (2 or more)" % GRID_MAX_PER_DEGREE)
    return grid


ENCODINGS = ("abstract-cell", "h3-uint64", "latlon-grid")
# With a latitude and longitude grid the heartbeat table carries two numbers in
# place of a cell, and there is no asserted table: the real asserted location
# is text in an encoding nobody has checked, so it is not compared.
GRID_TABLES = {"heartbeats": ("site", "observed", "received", "lat", "lon", "trust")}
GRID_ABSENT = ("grid", "asserted")


# ---------------------------------------------------------------- the reader

def check_declaration(declared):
    if not isinstance(declared, dict):
        raise Refused("The reader needs an explicit declaration of the encoding, units, time zone and partitioning")
    for key in ("location_encoding", "time_unit", "time_zone", "partition", "trusted", "first_day", "last_day"):
        if key not in declared:
            raise Refused("The declaration does not say " + key)
    if declared["location_encoding"] not in ENCODINGS:
        raise Refused("Unknown location encoding %r. Known: %s. Nothing was converted." % (declared["location_encoding"], ", ".join(ENCODINGS)))
    if declared["time_unit"] not in TIME_UNITS:
        raise Refused("Unknown time unit %r" % (declared["time_unit"],))
    if declared["time_zone"] != "UTC" or declared["partition"] != "utc-day":
        raise Refused("Only UTC timestamps and UTC-day partitions are supported")
    if isinstance(declared["trusted"], dict):
        check_trust_declaration(declared["trusted"])
    elif not isinstance(declared["trusted"], list) or not declared["trusted"] or not all(isinstance(t, str) for t in declared["trusted"]):
        raise Refused("The declaration must list the trust values that count as validated, or give a numeric trust rule")
    if declared["location_encoding"] == "h3-uint64":
        h3 = declared.get("h3") or {}
        if not all(isinstance(h3.get(k), int) for k in ("cell_resolution", "block_resolution")) or h3["block_resolution"] > h3["cell_resolution"]:
            raise Refused("An H3 declaration needs a cell resolution and a coarser block resolution")
    if declared["location_encoding"] == "latlon-grid":
        check_grid_declaration(declared.get("grid"))
    first, last = date.fromisoformat(declared["first_day"]), date.fromisoformat(declared["last_day"])
    if last < first:
        raise Refused("The declared days run backwards")
    return first, (last - first).days + 1


def check_trust_declaration(rule):
    """A trust column of numbers needs a rule of one number: a heartbeat is trusted when its value is at least that."""
    v = rule.get("at_least") if isinstance(rule, dict) and list(rule) == ["at_least"] else None
    if type(v) not in (int, float) or not 0 < v <= 1:
        raise Refused("A numeric trust rule needs exactly one number, at_least, above 0 and at most 1")
    return rule


def check_verification(record, declared, tables=None):
    """The gate in front of every read. The record must say that the schema,
    units, time zone, partitioning, location encoding and trust rules were each
    checked, and it must be a record about exactly this declaration."""
    if not isinstance(record, dict) or record.get("schema") != VERIFICATION_SCHEMA:
        raise Refused("No verification record. The probe writes one; without it nothing is read or converted.")
    stated = record.get("declared") or {}
    for key in ("location_encoding", "time_unit", "time_zone", "partition", "trusted"):
        if stated.get(key) != declared[key]:
            raise Refused("The verification record is about a different " + key + " (%r, declared %r)" % (stated.get(key), declared[key]))
    if declared["location_encoding"] == "latlon-grid" and stated.get("grid") != declared["grid"]:
        raise Refused("The verification record is about a different grid. Nothing was read.")
    checked = record.get("checked") or {}
    missing = [c for c in REQUIRED_CHECKS if checked.get(c) is not True]
    if missing:
        raise Refused("Not verified: " + ", ".join(missing) + ". Nothing was read.")
    if record.get("source") == INVENTED:
        if tables is not None and not all(t.get("invented") is True and "invented" in str(t.get("note", "")).lower() for t in tables.values()):
            raise Refused("A verification record for the invented fixture was used with a table that does not say it is invented")
    elif record.get("written_by") != PROBE_NAME:
        raise Refused("A verification record for a real source must be the one written by " + PROBE_NAME)
    else:
        check_sign_off(record, declared)
    return record


def check_sign_off(record, declared):
    """A real table also needs a person's sign-off on the three checks metadata
    cannot settle: in the words that are in this file now, and for no day whose
    rows were not checked."""
    signed = record.get("sign_off")
    if not isinstance(signed, dict) or not signed.get("by") or not signed.get("on"):
        raise Refused("This record has no person's sign-off. Nothing was read. See: python3 pipeline/geo.py sign-off --record FILE")
    if signed.get("statements") != {c: SIGN_OFF[c]["statement"] for c in SIGN_OFF}:
        raise Refused("The sign-off is about other statements than the ones in this file. Nothing was read.")
    first, last = signed.get("days") or (None, None)
    if not first or not last or declared["first_day"] < first or declared["last_day"] > last:
        raise Refused("The sign-off covers the days %s to %s and no others. Nothing was read." % (first, last))


class Source:
    """Everything read from one set of tables. Private: it holds site keys,
    fine cells and movement. It is never written into the repository."""

    def __init__(self):
        self.first = None          # date of day 0
        self.days = 0
        self.usage_ok = []         # per day: was the usage feed complete?
        self.hb_state = []         # per day: 'complete', 'partial' or 'missing'
        self.bytes = {}            # site -> one entry per day: whole bytes, or None for no report
        self.hb = {}               # site -> heartbeats sorted by (observed, received, cell): (observed, received, cell, trusted)
        self.asserted = {}         # site -> (cell or None, time or None)
        self.grid = {}             # coarse cell -> {"block", "col", "row"}
        self.declared = None
        self.invented = False
        self.stats = {}
        self._coarse = {}          # fine position -> (coarse cell, on the grid?)
        self._memo = {}            # results that depend only on the tables, which are never changed after reading

    def day_start(self, index):
        return ((self.first - EPOCH).days + index) * DAY

    def day_of(self, seconds):
        return seconds // DAY - (self.first - EPOCH).days

    def day_index(self, iso):
        return (date.fromisoformat(iso) - self.first).days

    def coarse(self, cell):
        """A fine position to (coarse cell, on the grid?). The coarse id of an
        off-grid position is kept so two different off-grid places still differ."""
        hit = self._coarse.get(cell)
        if hit is None:
            if self.declared["location_encoding"] == "abstract-cell":
                c = abstract_coarse(cell)
                hit = (c, c in self.grid)
            elif self.declared["location_encoding"] == "latlon-grid":
                hit = (cell, True)      # the reader already turned the coordinates into a cell; every place on Earth is in one
            else:
                hit = ("%x" % h3_parent(cell, self.declared["h3"]["cell_resolution"]), True)
            self._coarse[cell] = hit
        return hit

    def block(self, cell):
        if self.declared["location_encoding"] == "abstract-cell":
            return self.grid[cell]["block"]
        if self.declared["location_encoding"] == "latlon-grid":
            return grid_block(cell, self.declared["grid"]["cells_per_block"])
        return "%x" % h3_parent(int(cell, 16), self.declared["h3"]["block_resolution"])

    def as_of(self, cutoff_day):
        return DecisionView(self, cutoff_day)


def read_tables(tables, declared, verification):
    """Check the declaration, the verification record and every table, then
    build a Source. `tables` maps a table name to {"columns": [...], "rows": [...]}."""
    first, days = check_declaration(declared)
    check_verification(verification, declared, tables)
    on_grid = declared["location_encoding"] == "latlon-grid"
    layout = dict(TABLES, **GRID_TABLES) if on_grid else TABLES
    need = [t for t in TABLES if not (t in GRID_ABSENT if on_grid else t == "grid" and declared["location_encoding"] != "abstract-cell")]
    missing = [t for t in need if t not in tables]
    extra = [t for t in tables if t not in (need if on_grid else TABLES)]
    if missing or extra:
        raise SchemaError("Tables do not match the declaration. Missing: %s. Unexpected: %s." % (missing or "none", extra or "none"))
    mapping = declared.get("columns") or {}

    def rows(name):
        want = mapping.get(name) or {c: c for c in layout[name]}
        if sorted(want) != sorted(layout[name]):
            raise SchemaError("The column mapping for %s must name exactly %s" % (name, ", ".join(layout[name])))
        got = tables[name].get("columns")
        if not isinstance(got, list) or len(set(got)) != len(got):
            raise SchemaError(name + " has no usable column list")
        unexpected, absent = sorted(set(got) - set(want.values())), sorted(set(want.values()) - set(got))
        if unexpected or absent:
            raise SchemaError("%s: unexpected column(s) %s, missing column(s) %s. Nothing was read." % (name, unexpected or "none", absent or "none"))
        order, width = [got.index(want[c]) for c in layout[name]], len(got)
        straight = order == list(range(width))
        for row in tables[name].get("rows") or []:
            if not isinstance(row, (list, tuple)) or len(row) != width:
                raise SchemaError(name + " has a row of the wrong width")
            yield row if straight else [row[i] for i in order]

    def whole(v, what):
        if isinstance(v, bool) or not isinstance(v, int) or v < 0:
            raise SchemaError(what + " must be a whole number that is not negative")
        return v

    def text(v, what):
        if not isinstance(v, str) or not v:
            raise SchemaError(what + " must be text")
        return v

    s = Source()
    s.first, s.days, s.declared, s.invented = first, days, declared, verification.get("source") == INVENTED
    scale = TIME_UNITS[declared["time_unit"]]
    seconds = lambda v, what: whole(v, what) // scale
    by_number = isinstance(declared["trusted"], dict)
    trusted, at_least = (set(), declared["trusted"]["at_least"]) if by_number else (set(declared["trusted"]), None)
    abstract = declared["location_encoding"] == "abstract-cell"
    stats = {"heartbeat_rows": 0, "heartbeat_duplicates": 0, "heartbeat_untrusted": 0, "heartbeat_no_position": 0, "usage_rows": 0, "usage_duplicates": 0}

    if abstract:
        for cell, block, col, row in rows("grid"):
            if not re.match(r"^[A-Z][0-9]{1,2}$", text(cell, "grid cell")) or cell in s.grid:
                raise SchemaError("Bad or repeated grid cell " + repr(cell)[:20])
            s.grid[cell] = {"block": text(block, "grid block"), "col": whole(col, "grid column"), "row": whole(row, "grid row")}

    state = {f: ["missing"] * days for f in FEEDS}
    listed = set()
    for feed, day, value in rows("partitions"):
        d = (date.fromisoformat(text(day, "partition day")) - first).days
        if feed not in FEEDS or value not in STATES or not 0 <= d < days or (feed, d) in listed:
            raise SchemaError("Bad or repeated partition row: %r %r %r" % (feed, day, value))
        listed.add((feed, d))
        state[feed][d] = value
    s.usage_ok, s.hb_state = [v == "complete" for v in state["usage"]], state["heartbeats"]

    index_of = {(first + timedelta(days=d)).isoformat(): d for d in range(days)}
    for site, day, value in rows("usage"):
        stats["usage_rows"] += 1
        d = index_of.get(day)
        if d is None:
            raise SchemaError("A usage row is not on one of the declared days: " + repr(day)[:20])
        line = s.bytes.get(site)
        if line is None:
            line = s.bytes[text(site, "site")] = [None] * days
        if type(value) is not int or value < 0:
            raise SchemaError("bytes must be a whole number that is not negative")
        if line[d] is None:
            line[d] = value
        elif line[d] == value:
            stats["usage_duplicates"] += 1
        else:
            raise Refused("Two different usage reports for one site and day. The reader does not pick one.")

    seen, known_cells = set(), set()
    if by_number:
        values = stats["heartbeat_trust_values"] = {}      # how many distinct rows carry each trust number
    if on_grid:
        # Coordinates stop here. Each pair is checked and turned into a cell as it is read; only the cell is kept.
        # `seen` and `cell_of` hold the numbers while the table is read and are dropped when this function returns.
        per_degree, cell_of = declared["grid"]["cells_per_degree"], {}
        stats["heartbeat_at_zero_zero"] = 0

        def heartbeat_rows():
            for site, observed, received, lat, lon, trust in rows("heartbeats"):
                if (lat is None) != (lon is None):
                    raise SchemaError("A heartbeat must have both a latitude and a longitude, or neither")
                cell, raw = None, (type(lat), lat, type(lon), lon)
                if lat is not None:
                    cell = cell_of.get(raw)
                    if cell is None:
                        cell = cell_of[raw] = grid_cell(lat, lon, per_degree)
                    stats["heartbeat_at_zero_zero"] += lat == 0 and lon == 0
                yield site, observed, received, cell, trust, raw
    else:
        def heartbeat_rows():
            for site, observed, received, cell, trust in rows("heartbeats"):
                yield site, observed, received, cell, trust, cell
    for site, observed, received, cell, trust, raw in heartbeat_rows():
        stats["heartbeat_rows"] += 1
        if type(observed) is not int or type(received) is not int or observed < 0 or received < 0:
            raise SchemaError("observed and received times must be whole numbers that are not negative")
        if scale != 1:
            observed, received = observed // scale, received // scale
        if by_number:
            if type(site) is not str or not site:
                raise SchemaError("site must be text")
            if type(trust) not in (int, float) or not 0 <= trust <= 1:
                raise SchemaError("trust must be a number from 0 to 1")
        elif type(site) is not str or not site or type(trust) is not str or not trust:
            raise SchemaError("site and trust must be text")
        if cell is not None and not on_grid and cell not in known_cells:
            # Every distinct position is checked against the declared encoding, once.
            if abstract:
                abstract_coarse(cell)
            else:
                h3_parts(cell)
            known_cells.add(cell)
        key = (site, observed, received, raw, trust)     # a repeat is the same row again, not another point in the same cell
        if key in seen:
            stats["heartbeat_duplicates"] += 1
            continue
        seen.add(key)
        ok = trust >= at_least if by_number else trust in trusted
        if by_number:
            label = "%g" % trust
            values[label] = values.get(label, 0) + 1
        if not ok:
            stats["heartbeat_untrusted"] += 1
        if cell is None:
            stats["heartbeat_no_position"] += 1
        s.hb.setdefault(site, []).append((observed, received, cell, ok))
    for line in s.hb.values():
        line.sort(key=lambda h: (h[0], h[1], str(h[2]), h[3]))

    for site, cell, at in (() if on_grid else rows("asserted")):
        if text(site, "site") in s.asserted:
            raise SchemaError("Two asserted locations for one site")
        if cell is not None:
            abstract_coarse(cell) if abstract else h3_parts(cell)
        s.asserted[site] = (cell, None if at is None else seconds(at, "asserted time"))
    s.stats = stats
    return s


def read_file(path):
    """One table from disk. JSON always; Parquet only if pyarrow happens to be installed."""
    path = Path(path)
    if path.suffix == ".json":
        return json.loads(path.read_text())
    if path.suffix == ".parquet":
        try:
            import pyarrow.parquet as pq
        except ImportError:
            raise Refused("Reading Parquet needs pyarrow, which is not installed. JSON tables need nothing.")
        table = pq.read_table(path)
        columns = table.column_names
        return {"columns": columns, "rows": [list(r) for r in zip(*(table.column(c).to_pylist() for c in columns))]}
    raise Refused("Unknown table file type: " + path.name)


def load(folder=FIXTURE):
    """Read a folder holding declared.json, verification.json and one file per table."""
    folder = Path(folder)
    declared, verification = (json.loads((folder / n).read_text()) for n in ("declared.json", "verification.json"))
    tables = {}
    for name in TABLES:
        for suffix in (".json", ".parquet"):
            if (folder / (name + suffix)).exists():
                tables[name] = read_file(folder / (name + suffix))
    return read_tables(tables, declared, verification)


# ---------------------------------------------------------------- what was knowable at the cutoff

class DecisionView:
    """The data as it stood at 00:00 UTC on the cutoff day. It has no method
    that returns a usage day at or after the cutoff, or a heartbeat that was
    observed or received at or after it. group() and planner_inputs() read
    only through this, so later data cannot reach them."""

    def __init__(self, source, cutoff_day):
        if not 0 <= cutoff_day <= source.days:
            raise Incomplete("The cutoff is outside the data")
        self._source, self.cutoff_day, self.cutoff = source, cutoff_day, source.day_start(cutoff_day)

    def sites(self):
        return sorted(self._source.bytes)

    def usage(self, site):
        return self._source.bytes[site][:self.cutoff_day]

    def usage_ok(self):
        return self._source.usage_ok[:self.cutoff_day]

    def heartbeats(self, site):
        return [h for h in self._source.hb.get(site, ()) if h[0] < self.cutoff and h[1] < self.cutoff]

    def positions(self, site, limit_day=None):
        """Trusted positions of one site that were visible at the cutoff and
        observed before `limit_day`: (observed, coarse cell, on the grid?)."""
        limit = self.cutoff if limit_day is None else min(self.cutoff, self.day_start(limit_day))
        cutoff, coarse = self.cutoff, self._source.coarse
        return [(h[0],) + coarse(h[2]) for h in self._source.hb.get(site, ()) if h[0] < limit and h[1] < cutoff and h[3] and h[2] is not None]

    def day_start(self, index):
        return self._source.day_start(min(index, self.cutoff_day))

    def coarse(self, cell):
        return self._source.coarse(cell)

    def block(self, cell):
        return self._source.block(cell)


def cohort(view, pre=PRE_DAYS, gap=GAP_DAYS):
    """The eligible sites of a period, fixed before it starts. Same rule as the
    monthly cohort in research/gaps.js: a usage report in the `pre` days before
    the cutoff, all of them verified, and not already `gap` days into a silence.
    Returns {site: {"bytes": baseline bytes, "limit": day a position must come before}}."""
    first, lo = view.cutoff_day, view.cutoff_day - pre
    if lo < 0:
        raise Incomplete("the %d-day baseline starts before the data" % pre)
    if not all(view.usage_ok()[lo:first]):
        raise Incomplete("a day in the %d-day baseline could not be verified" % pre)
    out = {}
    for site in view.sites():
        past = view.usage(site)[lo:first]
        reported = [i for i, v in enumerate(past) if v is not None]
        if not reported or pre - 1 - reported[-1] >= gap:
            continue
        # A site already silent at the cutoff: no position from its silent days is used.
        out[site] = {"bytes": sum(v or 0 for v in past), "limit": lo + reported[-1] + 1}
    return out


def traffic_class(baseline_bytes, pre=PRE_DAYS):
    daily = baseline_bytes / 1e9 / pre
    return next(i for i, (_, below) in enumerate(CLASSES) if daily < below)


# ---------------------------------------------------------------- join 1: geographic grouping

CATEGORIES = ("located", "missing", "stale", "conflicting", "unmatched")


def locate(view, site, freshness_days, limit_day=None, settle=THRESHOLDS["settleObservations"]):
    """The most recent trustworthy, unambiguous position of one site, seen
    before the cutoff. Returns a dict with a category and, if located, a cell.

    missing      no trustworthy position was visible at the cutoff
    stale        the latest one is older than the freshness window
    conflicting  the window holds competing cells: two cells at the latest
                 instant, a cell that was left and came back, or a new cell
                 seen fewer than `settle` times
    unmatched    the latest position is not on the grid
    located      one cell. `moved` is true if the window also holds an earlier, different cell
    """
    return place(view.positions(site, limit_day), view.cutoff, freshness_days, settle)


def place(seen, cutoff, freshness_days, settle):
    """The rule itself, on positions already limited to what was visible."""
    if not seen:
        return {"category": "missing"}
    latest, oldest = seen[-1][0], cutoff - freshness_days * DAY
    if latest < oldest:
        return {"category": "stale", "observed": latest}
    runs, at_latest = [], set()     # runs: [coarse cell, on the grid, observations]
    for observed, coarse, on_grid in seen:
        if observed < oldest:
            continue
        if observed == latest:
            at_latest.add(coarse)
        if runs and runs[-1][0] == coarse:
            runs[-1][2] += 1
        else:
            runs.append([coarse, on_grid, 1])
    names = [r[0] for r in runs]
    if len(at_latest) > 1 or len(set(names)) < len(names) or (len(runs) > 1 and runs[-1][2] < settle):
        return {"category": "conflicting", "observed": latest, "cells": len(set(names))}
    if not runs[-1][1]:
        return {"category": "unmatched", "observed": latest}
    return {"category": "located", "cell": runs[-1][0], "moved": len(runs) > 1, "observed": latest}


class Grouping:
    """Where each eligible site was, as known at the cutoff. Safe for a planner."""
    kind = "grouping"

    def __init__(self, cutoff_day, cutoff, freshness_days, rows, eligible):
        self.cutoff_day, self.cutoff, self.freshness_days, self.rows, self.eligible = cutoff_day, cutoff, freshness_days, rows, eligible
        used = [r["observed"] for r in rows.values() if "observed" in r]
        self.used_through = max(used) if used else None
        if self.used_through is not None and self.used_through >= cutoff:
            raise OutcomeLeak("A position observed at or after the cutoff reached the grouping join")
        self.reconcile()

    def totals(self):
        """Sites and baseline bytes by category. Whole numbers."""
        out = {c: {"sites": 0, "bytes": 0} for c in CATEGORIES}
        for site, row in self.rows.items():
            out[row["category"]]["sites"] += 1
            out[row["category"]]["bytes"] += self.eligible[site]["bytes"]
        return out

    def reconcile(self):
        """Every eligible site exactly once, and not one byte more or less."""
        if sorted(self.rows) != sorted(self.eligible):
            raise ReconcileError("The grouped sites are not exactly the eligible sites")
        t = self.totals()
        if sum(v["sites"] for v in t.values()) != len(self.eligible) or sum(v["bytes"] for v in t.values()) != sum(e["bytes"] for e in self.eligible.values()):
            raise ReconcileError("Counts or bytes do not add up to the input totals")
        return t


def group(view, eligible=None, freshness_days=THRESHOLDS["freshnessDays"], settle=THRESHOLDS["settleObservations"], positions=None):
    """Join 1. Decision-time only: `view` must be a DecisionView."""
    if not isinstance(view, DecisionView):
        raise OutcomeLeak("group() reads only through a DecisionView, so nothing after the cutoff can enter")
    eligible = cohort(view) if eligible is None else eligible
    positions = positions or {site: view.positions(site, e["limit"]) for site, e in eligible.items()}
    rows = {site: place(positions[site], view.cutoff, freshness_days, settle) for site in eligible}
    return Grouping(view.cutoff_day, view.cutoff, freshness_days, rows, eligible)


def sensitivity(view, eligible, windows=THRESHOLDS["freshnessSensitivityDays"], reference=THRESHOLDS["freshnessDays"], positions=None):
    """The same join at several freshness windows. `differs` counts located
    sites whose cell is not the cell the reference window gives."""
    positions = positions or {site: view.positions(site, e["limit"]) for site, e in eligible.items()}
    base = group(view, eligible, reference, positions=positions)
    out = []
    for days in windows:
        g = base if days == reference else group(view, eligible, days, positions=positions)
        differs = sum(1 for s, r in g.rows.items() if r["category"] == "located" and base.rows[s].get("cell") not in (None, r["cell"]))
        out.append({"freshnessDays": days, "totals": g.totals(), "differs": differs,
                    "moved": sum(1 for r in g.rows.values() if r.get("moved"))})
    return out


def asserted_check(source, grouping):
    """A cross-check only. The asserted location is a backfill: it says where a
    site is asserted to be now, not where it was. It is never used to place a
    site in a past period. An asserted location with its own time, earlier than
    the cutoff, can be compared with the heartbeat cell; nothing else is."""
    out = {"agrees": 0, "differs": 0, "no_asserted_location": 0, "not_usable_backfill": 0, "not_located": 0}
    if source.declared["location_encoding"] == "latlon-grid":
        located = sum(row["category"] == "located" for row in grouping.rows.values())
        return dict(out, not_located=len(grouping.rows) - located, not_compared_on_this_grid=located)
    for site, row in grouping.rows.items():
        cell, at = source.asserted.get(site, (None, None))
        if row["category"] != "located":
            out["not_located"] += 1
        elif cell is None:
            out["no_asserted_location"] += 1
        elif at is None or at >= grouping.cutoff:
            out["not_usable_backfill"] += 1
        else:
            out["agrees" if source.coarse(cell)[0] == row["cell"] else "differs"] += 1
    return out


# ---------------------------------------------------------------- reporting gaps (outcome data)

def find_gaps(source, threshold=GAP_DAYS, pre=PRE_DAYS, return_within=RETURN_DAYS):
    """Every reporting gap, by the rules of research/gaps.js find(): a silence
    of `threshold` covered days in a row at a site that had reported before,
    counted once, on the day it qualifies. Follow-up is by calendar days."""
    key = ("gaps", threshold, pre, return_within)
    if key in source._memo:
        return [dict(e) for e in source._memo[key]]
    n, events = source.days, []
    for site in sorted(source.bytes):
        line = source.bytes[site]
        run, since, seen, counted = 0, None, False, False
        for d in range(n):
            if not source.usage_ok[d]:
                run = 0
                continue
            if line[d] is not None:
                run, since, seen, counted = 0, None, True, False
                continue
            if not seen:
                continue
            if since is None:
                since = d
            run += 1
            if run < threshold or counted:
                continue
            counted = True
            back, unknown = None, False
            for x in range(d + 1, d + return_within + 1):
                if x >= n or not source.usage_ok[x]:
                    unknown = True
                    continue
                if line[x] is not None:
                    back = x
                    break
            observable = d + return_within < n and all(source.usage_ok[d + 1:d + return_within + 1])
            events.append({"site": site, "start": since, "run_from": d - threshold + 1, "declared": d, "back": back, "observable": observable,
                           "outcome": "returned" if back is not None else "incomplete" if unknown else "not returned"})
    source._memo[key] = [dict(e) for e in events]
    return events


def observable(source, first, last, threshold=GAP_DAYS):
    """Can a period's gaps be counted? Every day of it and the follow-up a
    silence starting on its last day needs must be in the data and verified."""
    end = last + threshold - 1
    if first < 0 or end >= source.days:
        return "the period or its follow-up runs past the data"
    if not all(source.usage_ok[first:end + 1]):
        return "a day in the period or its follow-up could not be verified"
    return None


# ---------------------------------------------------------------- join 2: heartbeat validation

OUTCOMES = ("continued", "silent", "insufficient")


class Validation:
    """What the heartbeat feed showed during usage-report gaps. It is built from
    outcome windows, so it can check a proxy and can never feed a planner."""
    kind = "validation (outcome window)"

    def __init__(self, rows):
        self.rows = rows

    def totals(self):
        out = {o: 0 for o in OUTCOMES}
        for r in self.rows:
            out[r["outcome"]] += 1
        return out


def validate(source, events, min_days=THRESHOLDS["minHeartbeatDays"], controls=(), strata=None):
    """Join 2. For each gap, look at the heartbeat feed over the same 14 silent days.

    continued     at least `min_days` days in the window carry a validated heartbeat
    silent        both feeds were complete for the whole window and neither has anything
    insufficient  a heartbeat partition in the window is partial or missing (coverage),
                  or the site was never seen in the heartbeat feed before the gap (linkage)

    `controls` are contemporaneous reporting sites: sites with a usage report
    inside the same 14 days, seen in the heartbeat feed before them. `strata`
    gives the groups a site belongs to (its traffic class, its block). Each
    checked gap carries, for each of its own groups, how many such sites there
    were and how many had a validated heartbeat in the window."""
    if isinstance(source, DecisionView):
        raise GeoError("validate() needs the outcome window, which a DecisionView cannot give")
    n = source.days
    valid, usage, first_seen = (source._memo.setdefault(k, {}) for k in ("valid heartbeat days", "usage report days", "first heartbeat"))
    strata = strata or (lambda site: ())
    labels = {}

    def prepare(site):
        """Running totals per day, so any window is one subtraction."""
        if site in valid:
            return
        line, flags = source.hb.get(site, ()), [0] * n
        for h in line:
            d = source.day_of(h[0])
            if h[3] and 0 <= d < n:
                flags[d] = 1
        total, sums = 0, [0]
        for f in flags:
            total += f
            sums.append(total)
        valid[site], first_seen[site] = sums, (line[0][0] if line else None)
        total, sums = 0, [0]
        for v in source.bytes.get(site) or [None] * n:
            total += v is not None
            sums.append(total)
        usage[site] = sums

    for c in controls:
        prepare(c)
        labels[c] = strata(c)
    rows, memo = [], {}
    for e in events:
        lo, hi, site = e["run_from"], e["declared"], e["site"]
        prepare(site)
        row = {**e, "returned": e["outcome"], "why": None, "controls": {}}
        if any(source.hb_state[d] != "complete" for d in range(lo, hi + 1)):
            row["outcome"], row["why"] = "insufficient", "coverage"
        elif first_seen[site] is None or first_seen[site] >= source.day_start(e["start"]):
            row["outcome"], row["why"] = "insufficient", "linkage"
        else:
            row["outcome"] = "continued" if valid[site][hi + 1] - valid[site][lo] >= min_days else "silent"
            if lo not in memo:
                tally, start = {}, source.day_start(lo)
                for c in controls:
                    if first_seen[c] is None or first_seen[c] >= start or usage[c][hi + 1] == usage[c][lo]:
                        continue
                    hit = valid[c][hi + 1] - valid[c][lo] >= min_days
                    for label in labels[c]:
                        t = tally.setdefault(label, [0, 0])
                        t[0] += 1
                        t[1] += hit
                memo[lo] = tally
            row["controls"] = {label: tuple(memo[lo].get(label, (0, 0))) for label in strata(site)}
        rows.append(row)
    return Validation(rows)


# ---------------------------------------------------------------- the only door to a planner

def planner_inputs(view, grouping, regions=None, per_region=None, days=14):
    """Decision-time inputs for the experimental planner: for located eligible
    sites, the region and the last `days` days of traffic before the cutoff.
    Sites with a missing report in those days are left out, which favours
    steady reporters. Nothing from an outcome window can pass through here."""
    if not isinstance(grouping, Grouping):
        raise OutcomeLeak("planner_inputs() takes a Grouping. A " + type(grouping).__name__ + " comes from an outcome window and is refused.")
    if not isinstance(view, DecisionView) or view.cutoff_day != grouping.cutoff_day:
        raise OutcomeLeak("planner_inputs() needs the DecisionView of the same cutoff")
    if grouping.used_through is not None and grouping.used_through >= view.cutoff:
        raise OutcomeLeak("The grouping used a position from the cutoff or later")
    by_region = {}
    for site in sorted(grouping.rows):
        row = grouping.rows[site]
        if row["category"] != "located" or (regions is not None and row["cell"] not in regions):
            continue
        history = view.usage(site)[-days:]
        if len(history) != days or any(v is None for v in history):
            continue
        by_region.setdefault(row["cell"], []).append({"id": site, "region": row["cell"], "bytes": history})
    sites = [s for cell in sorted(by_region) for s in (by_region[cell] if per_region is None else by_region[cell][:per_region])]
    return {"kind": "decision-time planner inputs", "cutoffDay": view.cutoff_day, "usedThroughDay": view.cutoff_day - 1,
            "positionsBeforeCutoff": True, "sites": sites}


# ---------------------------------------------------------------- aggregates and the privacy gate

ATOMS = ("sites", "incidentSites", "baselineBytes", "incidentBytes")
HB_ATOMS = ("incidents", "continued", "silent", "insufficient")


def blank_atoms():
    return {"sites": 0, "incidentSites": 0, "baselineBytes": 0, "incidentBytes": 0, "topBaseline": 0, "topIncident": 0,
            "incidents": 0, "continued": 0, "silent": 0, "insufficient": 0}


def add_atoms(parts):
    out = blank_atoms()
    for p in parts:
        for k, v in p.items():
            out[k] = max(out[k], v) if k.startswith("top") else out[k] + v
    return out


def passes_main(a, t=THRESHOLDS):
    """May this aggregate be shown? At least minSites sites, at least minSide on
    each side of the gap / no gap split, and no single site carrying more than
    maxTopSharePct of either byte total."""
    return (a["sites"] >= t["minSites"] and a["incidentSites"] >= t["minSide"] and a["sites"] - a["incidentSites"] >= t["minSide"]
            and a["topBaseline"] * 100 <= t["maxTopSharePct"] * a["baselineBytes"] and a["topIncident"] * 100 <= t["maxTopSharePct"] * a["incidentBytes"])


def passes_heartbeat(a, t=THRESHOLDS):
    """May the heartbeat split be shown? Both outcomes hold at least minSide
    sites. Insufficient coverage is a fact about the feed: none is fine, but
    one to four sites is a small group and blocks the split."""
    return (passes_main(a, t) and a["continued"] >= t["minSide"] and a["silent"] >= t["minSide"]
            and (a["insufficient"] == 0 or a["insufficient"] >= t["minSide"]))


def protect(cells, block_of, rule, forced_cells=(), forced_blocks=(), region_forced=False):
    """Decide what is hidden so that nothing hidden can be found by subtraction.

    `cells` maps each cell that holds at least one site to its aggregate. A
    block total and the region total are published when they pass `rule`, so
    whatever is hidden inside a published total is known as a remainder. That
    remainder must itself be showable and must be made of at least two cells.
    While it is not, the smallest shown cell is hidden as well. The same is
    then done one level up, for blocks inside the region. A hidden block hides
    every cell in it. Returns (hidden cells, hidden blocks, region shown?)."""
    size = lambda units, k: (units[k]["sites"], k)
    hidden = {c for c, a in cells.items() if c in forced_cells or not rule(a)}
    blocks, members = {}, {}
    for c in sorted(cells):
        members.setdefault(block_of[c], []).append(c)
    hidden_blocks = set()
    for b, inside in members.items():
        while True:
            gone, shown = [c for c in inside if c in hidden], [c for c in inside if c not in hidden]
            if not gone or (len(gone) >= 2 and rule(add_atoms(cells[c] for c in gone))) or not shown:
                break
            hidden.add(min(shown, key=lambda c: size(cells, c)))
        blocks[b] = add_atoms(cells[c] for c in inside)
        gone = [c for c in inside if c in hidden]
        # A block whose only cell is hidden would give that cell away.
        if b in forced_blocks or not rule(blocks[b]) or (len(gone) == 1 and len(inside) == 1):
            hidden_blocks.add(b)
    while True:
        gone, shown = sorted(hidden_blocks), [b for b in blocks if b not in hidden_blocks]
        if not gone or (len(gone) >= 2 and rule(add_atoms(blocks[b] for b in gone))) or not shown:
            break
        hidden_blocks.add(min(shown, key=lambda b: size(blocks, b)))
    for b in hidden_blocks:
        hidden.update(members[b])
    region = add_atoms(blocks.values())
    region_ok = bool(cells) and not region_forced and rule(region) and not (len(hidden_blocks) == 1 and len(blocks) == 1)
    if not region_ok:
        hidden, hidden_blocks = set(cells), set(blocks)
    return hidden, hidden_blocks, region_ok


def aggregate(source, grouping, incidents, validation):
    """Private per-cell aggregates for one period: located eligible sites only.
    A site with a gap counts once, with the heartbeat outcome of its first gap."""
    outcome = {}
    for r in validation.rows:
        outcome.setdefault(r["site"], r["outcome"])
    cells = {}
    for site, row in grouping.rows.items():
        if row["category"] != "located":
            continue
        a = cells.setdefault(row["cell"], blank_atoms())
        b = grouping.eligible[site]["bytes"]
        a["sites"] += 1
        a["baselineBytes"] += b
        a["topBaseline"] = max(a["topBaseline"], b)
        if site in incidents:
            a["incidentSites"] += 1
            a["incidentBytes"] += b
            a["topIncident"] = max(a["topIncident"], b)
            a["incidents"] += 1
            a[outcome[site]] += 1
    return cells


def metrics(a):
    """The five region metrics, from one shown aggregate. Rates are fractions of 1."""
    hb = a.get("heartbeat")
    return {"count": a["incidentSites"],
            "rate": round(a["incidentSites"] / a["sites"], 6),
            "gapGb": round(a["incidentBytes"] / 1e9, 3),
            "share": round(a["incidentBytes"] / a["baselineBytes"], 6) if a["baselineBytes"] else None,
            "agreement": round(hb["silent"] / hb["determinate"], 6) if hb and hb.get("state") == "shown" and hb["determinate"] else None}


METRICS = [
    {"id": "count", "label": "Sites with a gap", "short": "Gap sites", "unit": "sites",
     "denominator": "Eligible sites placed in the cell whose usage reports stopped for 14 days in a row, starting in the period. Each site counts once."},
    {"id": "rate", "label": "Gap rate", "short": "Gap rate", "unit": "% of sites",
     "denominator": "Sites with a gap, out of all eligible sites placed in the cell for the period."},
    {"id": "gapGb", "label": "Prior GB at gap sites", "short": "Prior GB", "unit": "GB over 28 days",
     "denominator": "Traffic the gap sites reported in the 28 days before the period. It is earlier traffic, not traffic lost."},
    {"id": "share", "label": "Share of the cell's baseline GB", "short": "Share of GB", "unit": "% of baseline GB",
     "denominator": "Prior GB at gap sites, out of the 28-day baseline GB of every eligible site placed in the cell."},
    {"id": "agreement", "label": "Heartbeat agreement", "short": "Heartbeat", "unit": "% of checked gaps",
     "denominator": "Gaps where the heartbeat feed was silent too, out of gaps where both feeds were complete for all 14 days."},
]


def shown_unit(a, hb_shown, matched=None, min_side=THRESHOLDS["minSide"]):
    """One published cell, block or region. `matched` is (reporting sites in the
    same windows, of which with a validated heartbeat), given for blocks only."""
    out = {"state": "shown", **{k: a[k] for k in ATOMS}}
    out["heartbeat"] = ({"state": "shown", "determinate": a["continued"] + a["silent"], "silent": a["silent"]} if hb_shown else {"state": "suppressed"})
    if hb_shown and matched and min(matched[1], matched[0] - matched[1]) >= min_side:
        out["heartbeat"]["reportingSiteWindows"], out["heartbeat"]["reportingWithHeartbeat"] = matched
    out["metrics"] = metrics(out)
    return out


def pooled(parts, min_side):
    """Category counts for publication. A category holding one to four sites is
    folded into 'other'. If 'other' is still that small, the next smallest
    category joins it. Returns the parts, or None if no safe split exists."""
    parts = {k: dict(v) for k, v in parts.items()}
    small = lambda v: 0 < v["sites"] < min_side
    if small(parts["located"]):
        return None
    other = {"sites": 0, "bytes": 0}
    for k in [k for k in parts if k != "located" and small(parts[k])]:
        v = parts.pop(k)
        other = {"sites": other["sites"] + v["sites"], "bytes": other["bytes"] + v["bytes"]}
    while small(other):
        rest = sorted((k for k in parts if k != "located" and parts[k]["sites"]), key=lambda k: (parts[k]["sites"], k))
        if not rest:
            return None
        v = parts.pop(rest[0])
        other = {"sites": other["sites"] + v["sites"], "bytes": other["bytes"] + v["bytes"]}
    if other["sites"]:
        parts["other"] = other
    return parts


def period_public(source, period, t=THRESHOLDS):
    """Run both joins for one period and return (public section, private detail)."""
    first, last = period["first"], period["last"]
    view = source.as_of(first)
    eligible = cohort(view, t["baselineDays"], t["gapDays"])
    why = observable(source, first, last, t["gapDays"])
    if why:
        raise Incomplete(period["id"] + ": " + why)
    positions = {site: view.positions(site, e["limit"]) for site, e in eligible.items()}
    grouping = group(view, eligible, t["freshnessDays"], t["settleObservations"], positions)
    events = [e for e in find_gaps(source, t["gapDays"], t["baselineDays"], t["returnDays"]) if first <= e["start"] <= last and e["site"] in eligible]
    firsts = {}
    for e in events:
        firsts.setdefault(e["site"], e)
    incident_events = [firsts[s] for s in sorted(firsts)]
    controls = [s for s in sorted(eligible) if s not in firsts]

    def strata(site):
        row = grouping.rows[site]
        return [("class", traffic_class(eligible[site]["bytes"], t["baselineDays"]))] + ([("block", source.block(row["cell"]))] if row["category"] == "located" else [])
    validation = validate(source, incident_events, t["minHeartbeatDays"], controls, strata)
    matched = {}
    for r in validation.rows:
        for label, (windows, hits) in r["controls"].items():
            if label[0] == "block":
                m = matched.setdefault(label[1], [0, 0])
                m[0] += windows
                m[1] += hits
    cells = aggregate(source, grouping, firsts, validation)
    block_of = {c: source.block(c) for c in cells}
    hidden, hidden_blocks, region_ok = protect(cells, block_of, lambda a: passes_main(a, t))
    hb_hidden, hb_hidden_blocks, hb_region_ok = protect(cells, block_of, lambda a: passes_heartbeat(a, t), hidden, hidden_blocks, not region_ok)

    all_cells = sorted(source.grid) if source.grid else sorted(cells)
    out_cells = []
    for c in all_cells:
        if c not in cells:
            out_cells.append({"id": c, "state": "none"})
        elif c in hidden:
            out_cells.append({"id": c, "state": "suppressed"})
        else:
            out_cells.append({"id": c, **shown_unit(cells[c], c not in hb_hidden, None, t["minSide"])})
    all_blocks = sorted({v["block"] for v in source.grid.values()}) if source.grid else sorted(set(block_of.values()))
    block_atoms = {b: add_atoms(a for c, a in cells.items() if block_of[c] == b) for b in set(block_of.values())}
    out_blocks = []
    for b in all_blocks:
        if b not in block_atoms:
            out_blocks.append({"id": b, "state": "none"})
        elif b in hidden_blocks:
            out_blocks.append({"id": b, "state": "suppressed"})
        else:
            out_blocks.append({"id": b, **shown_unit(block_atoms[b], b not in hb_hidden_blocks, matched.get(b), t["minSide"])})

    totals = grouping.reconcile()
    located = add_atoms(cells.values())
    gone = add_atoms(cells[c] for c in hidden)
    match = pooled(totals, t["minSide"])
    region = {"state": "shown" if region_ok else "withheld",
              "eligibleSites": len(eligible), "eligibleBaselineBytes": sum(e["bytes"] for e in eligible.values())}
    if len(eligible) < t["minSites"]:
        region = {"state": "withheld"}
    else:
        region["match"] = None if match is None else {k: {"sites": v["sites"], "bytes": v["bytes"]} for k, v in match.items()}
    if region_ok:
        region["located"] = shown_unit(located, hb_region_ok, None, t["minSide"])
        del region["located"]["state"]
        region["suppressed"] = {"cells": len(hidden), "sites": gone["sites"], "baselineBytes": gone["baselineBytes"]}
        region["cellsShown"] = len(cells) - len(hidden)
        region["cellsWithoutSites"] = len(all_cells) - len(cells)

    sens = []
    for row in sensitivity(view, eligible, t["freshnessSensitivityDays"], t["freshnessDays"], positions):
        parts = pooled(row["totals"], t["minSide"])
        guard = lambda v: v if v == 0 or v >= t["minSide"] else None
        sens.append({"freshnessDays": row["freshnessDays"], "match": None if parts is None or len(eligible) < t["minSites"] else parts,
                     "differs": guard(row["differs"]), "moved": guard(row["moved"])})

    public = {"id": period["id"], "label": period["label"], "firstDay": first + 1, "lastDay": last + 1,
              "cutoff": "00:00 UTC at the start of day %d" % (first + 1),
              "region": region, "blocks": out_blocks, "cells": out_cells, "sensitivity": sens,
              "validation": validation_public(source, eligible, validation, t)}
    private = {"grouping": grouping, "validation": validation, "cells": cells, "hidden": hidden, "hidden_blocks": hidden_blocks,
               "hb_hidden": hb_hidden, "eligible": eligible, "block_of": block_of, "events": incident_events, "view": view,
               "asserted": asserted_check(source, grouping)}
    return public, private


def validation_public(source, eligible, validation, t=THRESHOLDS):
    """The heartbeat check for the whole region, and by prior-traffic class.
    Counts are gaps at eligible sites, placed in a cell or not."""
    side, total = t["minSide"], validation.totals()
    ok = lambda v: v == 0 or v >= side
    gaps = sum(total.values())
    if gaps < t["minSites"] or not all(ok(v) for v in total.values()):
        return {"state": "withheld"}
    by_class = {i: {"sites": 0, "continued": 0, "silent": 0, "insufficient": 0, "windows": 0, "withHeartbeat": 0, "followed": 0, "returned": 0} for i in range(len(CLASSES))}
    cls = lambda site: traffic_class(eligible[site]["bytes"], t["baselineDays"])
    for r in validation.rows:
        row = by_class[cls(r["site"])]
        row["sites"] += 1
        row[r["outcome"]] += 1
        if r["observable"]:
            row["followed"] += 1
            row["returned"] += r["returned"] == "returned"
        windows, hits = r["controls"].get(("class", cls(r["site"])), (0, 0))
        row["windows"] += windows
        row["withHeartbeat"] += hits

    def rule(a):
        return (a["sites"] >= t["minSites"] and all(ok(a[o]) for o in OUTCOMES) and ok(a["returned"]) and ok(a["followed"] - a["returned"])
                and ok(a["withHeartbeat"]) and ok(a["windows"] - a["withHeartbeat"]))
    summed = lambda rows: {k: sum(r[k] for r in rows) for k in next(iter(by_class.values()))}
    add_plain = lambda parts: summed(list(parts))
    hidden = {k for k, a in by_class.items() if a["sites"] and not rule(a)}
    while True:
        shown = [k for k, a in by_class.items() if a["sites"] and k not in hidden]
        if not hidden or not shown or (len(hidden) >= 2 and rule(add_plain(by_class[k] for k in hidden))):
            break
        hidden.add(min(shown, key=lambda k: (by_class[k]["sites"], k)))
    rows = []
    for i, (name, _) in enumerate(CLASSES):
        a = by_class[i]
        if not a["sites"]:
            rows.append({"class": name, "state": "none"})
        elif i in hidden:
            rows.append({"class": name, "state": "suppressed"})
        else:
            rows.append({"class": name, "state": "shown", "gaps": a["sites"], "continued": a["continued"], "silent": a["silent"], "insufficient": a["insufficient"],
                         "followed": a["followed"], "returned": a["returned"],
                         "reportingSiteWindows": a["windows"], "reportingWithHeartbeat": a["withHeartbeat"]})
    whole = summed(by_class.values())
    if not (ok(whole["returned"]) and ok(whole["followed"] - whole["returned"]) and ok(whole["withHeartbeat"]) and ok(whole["windows"] - whole["withHeartbeat"])):
        return {"state": "withheld"}
    return {"state": "shown", "gaps": gaps, "continued": total["continued"], "silent": total["silent"], "insufficient": total["insufficient"],
            "followed": whole["followed"], "returned": whole["returned"],
            "reportingSiteWindows": whole["windows"], "reportingWithHeartbeat": whole["withHeartbeat"], "byClass": rows}


# ---------------------------------------------------------------- the public file

LIMITS = [
    "Every number here is made up. It shows how the screen and the privacy rules work, not anything about a real network.",
    "A gap is 14 days in a row with no usage report. It is not a closure, and nothing here says why a site was silent.",
    "Positive traffic is not radio coverage. A cell with traffic says a report was filed there, not that a phone could connect across it.",
    "A cell is an abstract hexagon. No place name was geocoded and no cell stands for a real location.",
    "Presence in a region is a proxy. Real radio reach, overlapping service areas and traffic moving to another site need other evidence.",
]


def build_public(source, periods, kind, texts, t=THRESHOLDS, experiment=None):
    """Both joins, the privacy gate and the metrics, for every period. Returns
    (public file body, private detail by period). The body still has to pass check_public()."""
    if kind == INVENTED_KIND and not source.invented:
        raise ExportRefused("Only an invented fixture can be published as an invented example")
    if kind != INVENTED_KIND and source.invented:
        raise ExportRefused("An invented fixture can only be published as an invented example")
    if source.declared["location_encoding"] != "abstract-cell":
        raise ExportRefused("Only the abstract grid can be drawn. Real cells need locally licensed geometry and a reviewed cell size first.")
    out_periods, private = [], {}
    for p in periods:
        public, private[p["id"]] = period_public(source, p, t)
        out_periods.append(public)
    cells = [{"id": c, "block": v["block"], "col": v["col"], "row": v["row"]} for c, v in sorted(source.grid.items())]
    blocks = sorted({v["block"] for v in source.grid.values()})
    body = {
        "schema": SCHEMA, "kind": kind, "label": LABEL if kind == INVENTED_KIND else texts["label"],
        "notice": texts["notice"], "clock": texts["clock"], "population": texts["population"], "recipe": texts["recipe"],
        "sources": texts["sources"], "limits": LIMITS,
        "thresholds": {k: t[k] for k in ("minSites", "minSide", "maxTopSharePct", "freshnessDays", "freshnessSensitivityDays", "settleObservations",
                                         "gapDays", "baselineDays", "returnDays", "minHeartbeatDays")},
        "grid": {"kind": "abstract hexagonal grid", "rows": 1 + max(c["row"] for c in cells), "cols": 1 + max(c["col"] for c in cells),
                 "extent": texts["extent"], "attribution": texts["attribution"],
                 "blocks": [{"id": b, "label": "Block " + b} for b in blocks], "cells": cells},
        "metrics": METRICS,
        "periods": out_periods,
    }
    if experiment is not None:
        body["experiment"] = experiment
    return body, private


COUNT, BYTES, TEXT, IDENT, RATE, NUMBER, INT, FLAG = "count", "bytes", "text", "id", "rate", "number", "int", "flag"
_HB = {"state": IDENT, "determinate": COUNT, "silent": COUNT, "reportingSiteWindows": COUNT, "reportingWithHeartbeat": COUNT}
_METRICS = {"count": COUNT, "rate": RATE, "gapGb": NUMBER, "share": RATE, "agreement": RATE}
_UNIT = {"id": IDENT, "state": IDENT, "sites": COUNT, "incidentSites": COUNT, "baselineBytes": BYTES, "incidentBytes": BYTES, "heartbeat": _HB, "metrics": _METRICS}
_PART = {"sites": COUNT, "bytes": BYTES}
_MATCH = {"located": _PART, "missing": _PART, "stale": _PART, "conflicting": _PART, "unmatched": _PART, "other": _PART}
_PLAN = {"id": IDENT, "label": TEXT, "rule": TEXT, "servedBytes": BYTES, "demandBytes": BYTES, "regionsOpen": INT, "sitesOpenDay14": INT,
         "sitesFunded": INT, "scheduledHnt": INT, "paidHnt": NUMBER, "unpaidHnt": NUMBER}
# The allowlist. A field that is not written here cannot be published.
ALLOWED = {
    "schema": TEXT, "kind": TEXT, "label": TEXT, "notice": TEXT, "clock": TEXT, "population": TEXT, "recipe": TEXT,
    "sources": [{"name": TEXT, "detail": TEXT}], "limits": [TEXT],
    "thresholds": {"minSites": INT, "minSide": INT, "maxTopSharePct": INT, "freshnessDays": INT, "freshnessSensitivityDays": [INT], "settleObservations": INT,
                   "gapDays": INT, "baselineDays": INT, "returnDays": INT, "minHeartbeatDays": INT},
    "grid": {"kind": TEXT, "rows": INT, "cols": INT, "extent": TEXT, "attribution": TEXT, "blocks": [{"id": IDENT, "label": TEXT}],
             "cells": [{"id": IDENT, "block": IDENT, "col": INT, "row": INT}]},
    "metrics": [{"id": IDENT, "label": TEXT, "short": TEXT, "unit": TEXT, "denominator": TEXT}],
    "periods": [{
        "id": IDENT, "label": TEXT, "firstDay": INT, "lastDay": INT, "cutoff": TEXT,
        "region": {"state": IDENT, "eligibleSites": COUNT, "eligibleBaselineBytes": BYTES, "match": _MATCH,
                   "located": {k: v for k, v in _UNIT.items() if k not in ("id", "state")},
                   "suppressed": {"cells": INT, "sites": COUNT, "baselineBytes": BYTES}, "cellsShown": INT, "cellsWithoutSites": INT},
        "blocks": [_UNIT], "cells": [_UNIT],
        "sensitivity": [{"freshnessDays": INT, "match": _MATCH, "differs": COUNT, "moved": COUNT}],
        "validation": {"state": IDENT, "gaps": COUNT, "continued": COUNT, "silent": COUNT, "insufficient": COUNT, "followed": COUNT, "returned": COUNT,
                       "reportingSiteWindows": COUNT, "reportingWithHeartbeat": COUNT,
                       "byClass": [{"class": TEXT, "state": IDENT, "gaps": COUNT, "continued": COUNT, "silent": COUNT, "insufficient": COUNT,
                                    "followed": COUNT, "returned": COUNT, "reportingSiteWindows": COUNT, "reportingWithHeartbeat": COUNT}]},
    }],
    "experiment": {"label": TEXT, "status": TEXT, "note": TEXT, "period": IDENT, "budgetHnt": INT, "sites": COUNT, "regions": INT,
                   "settings": {"dailyCostUsd": NUMBER, "priceUsdPerHnt": NUMBER, "days": INT, "feePerGbUsd": NUMBER, "reserveUsd": NUMBER},
                   "solver": TEXT, "plans": [_PLAN], "noGrants": _PLAN},
}

KEY_LIKE = re.compile(r"[A-Za-z0-9]{24,}|\b8[0-9a-f]{14}\b|\b0x[0-9a-fA-F]{12,}\b")
COORDINATES = re.compile(r"-?\d{1,3}\.\d{2,}\s*[,;/ ]\s*-?\d{1,3}\.\d{2,}")
HOME_PATH = re.compile(r"/Users/|/home/|~/|[A-Za-z]:\\\\?Users|/private/|/var/folders/|\.cache")
IDENT_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,23}$")


def check_public(body, private_tokens=(), min_side=THRESHOLDS["minSide"], allowed=ALLOWED):
    """Refuse a public file that carries a field off the allowlist, a count of
    one to four sites, or anything that looks like a key, a coordinate pair, a
    home path or one of the private site ids. Returns the file text."""
    def walk(value, spec, path):
        if isinstance(spec, dict):
            if not isinstance(value, dict):
                raise ExportRefused(path + " must be an object")
            for k, v in value.items():
                if k not in spec:
                    raise ExportRefused("Field not on the allowlist: " + path + "." + str(k))
                walk(v, spec[k], path + "." + k)
        elif isinstance(spec, list):
            if not isinstance(value, list):
                raise ExportRefused(path + " must be a list")
            if len(value) == 2 and all(isinstance(v, float) and not v.is_integer() for v in value) and abs(value[0]) <= 90 and abs(value[1]) <= 180:
                raise ExportRefused(path + " looks like a coordinate pair")
            for i, v in enumerate(value):
                walk(v, spec[0], path + "[%d]" % i)
        elif value is None:
            return
        elif spec == TEXT or spec == IDENT:
            if not isinstance(value, str):
                raise ExportRefused(path + " must be text")
            if spec == IDENT and not IDENT_OK.match(value):
                raise ExportRefused(path + " is not a short plain id")
            for what, pattern in (("a key", KEY_LIKE), ("a coordinate pair", COORDINATES), ("a home or private path", HOME_PATH)):
                if pattern.search(value):
                    raise ExportRefused(path + " looks like " + what)
        elif spec in (COUNT, BYTES, INT):
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                raise ExportRefused(path + " must be a whole number that is not negative")
            if spec == COUNT and 0 < value < min_side:
                raise ExportRefused(path + " is a count of fewer than %d sites" % min_side)
        elif spec == RATE:
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 1:
                raise ExportRefused(path + " must be a share between 0 and 1")
        elif spec == NUMBER:
            if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or value in (float("inf"), float("-inf")):
                raise ExportRefused(path + " must be a number")
        else:
            raise ExportRefused("No rule for " + path)
    walk(body, allowed, "geo")
    text = json.dumps(body, separators=(",", ":"), allow_nan=False, ensure_ascii=False) + "\n"
    for token in private_tokens:
        if token and token in text:
            raise ExportRefused("A private site id appears in the public file")
    # Field names are on the allowlist and every text value was tested above.
    # The whole text is searched once more for what could sit across values.
    for what, pattern in (("a coordinate pair", COORDINATES), ("a home or private path", HOME_PATH)):
        hit = pattern.search(text)
        if hit:
            raise ExportRefused("The public file holds something that looks like " + what + ": " + hit.group(0)[:16])
    return text


def write_private(folder, name, value):
    """Save private join output where the caller says, never inside the repository."""
    folder = Path(folder).expanduser().resolve()
    if folder == ROOT or ROOT in folder.parents:
        raise ExportRefused("Private output stays out of the repository. Give a folder outside " + ROOT.name + ".")
    if not re.match(r"^[a-z0-9-]+\.json$", name):
        raise ExportRefused("A private output file needs a plain name ending in .json")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_text(json.dumps(value, indent=1, sort_keys=True) + "\n")
    return path


# ---------------------------------------------------------------- the invented example region

class Rng:
    """SplitMix64 on whole numbers only, so the example is the same on every machine."""

    def __init__(self, seed):
        self.state = seed & 0xFFFFFFFFFFFFFFFF

    def next(self):
        self.state = (self.state + 0x9E3779B97F4A7C15) & 0xFFFFFFFFFFFFFFFF
        z = self.state
        z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & 0xFFFFFFFFFFFFFFFF
        z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & 0xFFFFFFFFFFFFFFFF
        return z ^ (z >> 31)

    def below(self, n):
        return self.next() % n

    def between(self, low, high):
        return low + self.below(high - low + 1)

    def chance(self, per_mille):
        return self.below(1000) < per_mille

    def pick(self, weights):
        roll, total = self.below(sum(weights)), 0
        for i, w in enumerate(weights):
            total += w
            if roll < total:
                return i


EXAMPLE_SEED = 20261230
EXAMPLE_FIRST_DAY = "2001-01-01"      # an arbitrary start for an invented calendar. The public file shows day numbers only.
EXAMPLE_DAYS = 159
EXAMPLE_PERIODS = [{"id": "p1", "label": "Period 1", "first": 28, "last": 57}, {"id": "p2", "label": "Period 2", "first": 58, "last": 87},
                   {"id": "p3", "label": "Period 3", "first": 88, "last": 117}]
# Heartbeat partitions that are not complete: one half-written day and a two-day outage.
# A 14-day gap window that touches any of them cannot be checked.
EXAMPLE_HEARTBEAT_STATE = {34: "partial", 93: "missing", 94: "missing"}
# One row per cell: sites, chance per 1,000 that a silence starts in a period,
# chance per 1,000 that heartbeats carry on through it, and a traffic mix.
# Hand-written so the example has large, small, empty and lopsided cells.
EXAMPLE_CELLS = {
    "A1": (0, 0, 0, "M"), "A2": (94, 420, 450, "M"), "A3": (118, 380, 380, "M"), "A4": (131, 340, 420, "M"), "A5": (97, 460, 600, "L"), "A6": (9, 300, 400, "L"),
    "B1": (86, 360, 400, "L"), "B2": (142, 430, 300, "H"), "B3": (106, 400, 550, "M"), "B4": (188, 410, 350, "H"), "B5": (114, 330, 500, "M"), "B6": (17, 300, 450, "L"),
    "C1": (93, 470, 250, "L"), "C2": (156, 380, 400, "H"), "C3": (121, 350, 480, "M"), "C4": (205, 370, 440, "H"), "C5": (134, 440, 280, "M"), "C6": (91, 340, 520, "L"),
    "D1": (16, 300, 400, "M"), "D2": (102, 400, 320, "M"), "D3": (0, 0, 0, "M"), "D4": (149, 390, 360, "M"), "D5": (26, 40, 400, "L"), "D6": (110, 420, 410, "M"),
    "E1": (5, 300, 400, "L"), "E2": (98, 360, 470, "L"), "E3": (127, 450, 300, "M"), "E4": (163, 400, 330, "H"), "E5": (116, 370, 560, "M"), "E6": (14, 300, 400, "L"),
    "F1": (0, 0, 0, "M"), "F2": (45, 380, 400, "G"), "F3": (109, 350, 390, "M"), "F4": (99, 430, 290, "L"), "F5": (137, 360, 450, "M"), "F6": (23, 400, 400, "L"),
}
# Chance per 1,000 of each traffic class: no traffic, under 1 GB, 1 to 12.5 GB, 12.5 GB or more a day.
EXAMPLE_MIX = {"L": (80, 640, 250, 30), "M": (40, 440, 400, 120), "H": (20, 300, 440, 240), "G": (60, 700, 240, 0)}
# Megabytes a day, low and high end of each class. The top class is kept narrow.
EXAMPLE_DAILY_MB = ((0, 0), (20, 950), (1000, 12000), (12600, 18000))
EXAMPLE_PLAN = {"period": "p2", "cells": ["A5", "B2", "B4", "C1", "C5", "D5", "E2", "F4"], "perCell": 3, "budgetHnt": 20}


def example_tables(seed=EXAMPLE_SEED):
    """The invented example region as tables, in the same shape the reader takes
    from disk. A few thousand made-up sites on a 6 by 6 abstract grid."""
    rng, first, n = Rng(seed), date.fromisoformat(EXAMPLE_FIRST_DAY), EXAMPLE_DAYS
    iso = [(first + timedelta(days=d)).isoformat() for d in range(n)]
    start0 = (first - EPOCH).days * DAY
    rows = sorted({c[0] for c in EXAMPLE_CELLS})
    grid = [[c, str(1 + (rows.index(c[0]) // 2) * 2 + (int(c[1:]) - 1) // 3), int(c[1:]) - 1, rows.index(c[0])] for c in sorted(EXAMPLE_CELLS)]
    live = [c for c in sorted(EXAMPLE_CELLS) if EXAMPLE_CELLS[c][0]]
    usage, heartbeats, asserted, number = [], [], [], 0
    for cell in sorted(EXAMPLE_CELLS):
        count, gap_pm, carry_pm, mix = EXAMPLE_CELLS[cell]
        for k in range(count):
            number += 1
            site = "inv-site-%05d" % number
            cls = rng.pick(EXAMPLE_MIX[mix])
            low, high = EXAMPLE_DAILY_MB[cls]
            mean = rng.between(low, high) * 1000000
            if mix == "G" and k == 0:
                cls, mean = 3, 95000 * 1000000          # one very large site in a small cell
            born = rng.between(40, 100) if rng.chance(40) else 0
            kind = rng.pick([905, 20, 20, 30, 15, 10])   # ordinary, never linked, stale, mover, competing, off the grid
            home = "%s.%d" % (cell, rng.between(1, 7))
            other = live[(live.index(cell) + 1) % len(live)] + ".%d" % rng.between(1, 7)
            # Silences: at most one start per period.
            silent, carries, until = [False] * n, [True] * n, born
            for p in EXAMPLE_PERIODS:
                pm = gap_pm // 2 if cls == 3 else gap_pm
                if not rng.chance(pm):
                    continue
                begin = p["first"] + rng.below(p["last"] - p["first"] + 1)
                shape = rng.below(100)
                length = rng.between(3, 12) if shape < 20 else rng.between(14, 38) if shape < 82 else n
                carry = rng.chance(carry_pm)
                if begin < until:
                    continue
                for d in range(begin, min(n, begin + length)):
                    silent[d], carries[d] = True, carry
                until = begin + length + 1
            moved_on = rng.between(10, 110)
            stale_from = rng.between(0, 20)
            clash = EXAMPLE_PERIODS[rng.below(3)]["first"]
            offset = rng.below(DAY)
            for d in range(born, n):
                # One draw a day, cut into independent pieces: 10 bits is a 1-in-1,024 scale.
                r = rng.next()
                if not silent[d] and (r & 1023) >= 5:
                    usage.append([site, iso[d], mean * (70 + ((r >> 10) & 63) % 61) // 100])
                if kind == 1 or (kind == 2 and d > stale_from) or not carries[d]:
                    continue
                where = home
                if kind == 3 and d >= moved_on:
                    where = other
                if kind == 4 and clash - 10 <= d <= clash + 3 and d % 2:
                    where = other
                if kind == 5:
                    where = "Z9.1"
                if ((r >> 16) & 1023) < 10:
                    where = None
                observed = start0 + d * DAY + offset
                late, lag = (r >> 26) & 127, 60 + ((r >> 33) & 4095) % 3541
                if late == 0:
                    lag = (10 + ((r >> 45) & 15) % 11) * DAY
                elif late < 6:
                    lag = (1 + ((r >> 45) & 3) % 3) * DAY
                row = [site, observed, observed + lag, where, "invalid" if ((r >> 49) & 1023) < 30 else "valid"]
                heartbeats.append(row)
                if ((r >> 59) & 31) == 0 and (r & 3) == 0:
                    heartbeats.append(list(row))
            roll = rng.below(10)
            asserted.append([site, None if roll == 0 else home, start0 + rng.between(0, 20) * DAY if roll == 1 else None])
    partitions = [["usage", iso[d], "complete"] for d in range(n)] + [["heartbeats", iso[d], EXAMPLE_HEARTBEAT_STATE.get(d, "complete")] for d in range(n)]
    note = "INVENTED FIXTURE. Made up by pipeline/geo.py from seed %d. Not Helium data, not a real place." % seed
    table = lambda name, body: {"invented": True, "note": note, "table": name, "columns": list(TABLES[name]), "rows": body}
    return {"heartbeats": table("heartbeats", heartbeats), "asserted": table("asserted", asserted), "usage": table("usage", usage),
            "partitions": table("partitions", partitions), "grid": table("grid", grid)}


def example_declared():
    last = (date.fromisoformat(EXAMPLE_FIRST_DAY) + timedelta(days=EXAMPLE_DAYS - 1)).isoformat()
    return {"location_encoding": "abstract-cell", "time_unit": "s", "time_zone": "UTC", "partition": "utc-day", "trusted": ["valid"],
            "first_day": EXAMPLE_FIRST_DAY, "last_day": last}


def fixture_verification(declared):
    """The record that lets the reader open an invented fixture. It stands in
    for the probe's record and can never open a real table: the reader then
    requires every table to say it is invented."""
    return {"schema": VERIFICATION_SCHEMA, "source": INVENTED, "written_by": "the fixture itself",
            "note": "INVENTED FIXTURE. These checks are true by construction, because the fixture defines its own columns, units and cells.",
            "declared": {k: declared[k] for k in ("location_encoding", "time_unit", "time_zone", "partition", "trusted", "grid") if k in declared},
            "checked": {c: True for c in ALL_CHECKS}}


def example_source(seed=EXAMPLE_SEED):
    declared = example_declared()
    return read_tables(example_tables(seed), declared, fixture_verification(declared))


EXAMPLE_TEXTS = {
    "notice": "Every site, cell and number in this file is invented. It was generated from a fixed seed to show how the geography screen and its privacy rules work. It is not Helium data and it describes no real place.",
    "clock": "An invented calendar of %d days. Day numbers only, with day boundaries at 00:00 UTC. No real dates. Three 30-day periods; each period's decision cutoff is 00:00 UTC on its first day." % EXAMPLE_DAYS,
    "population": "Invented sites that filed a usage report in the 28 days before a period and were not already 14 days into a silence. A site is placed in a cell only by a trusted heartbeat position seen before the cutoff and no more than 28 days old.",
    "recipe": "python3 tools/build_geo.py --write",
    "sources": [{"name": "Invented fixture generator", "detail": "pipeline/geo.py example_tables(), seed %d. No network, no private data." % EXAMPLE_SEED}],
    "extent": "A 6 by 6 abstract grid of hexagons. No scale, no north, no coastline.",
    "attribution": "No basemap and no map provider. The page draws the hexagons itself.",
}


def example_public(experiment=None, seed=EXAMPLE_SEED):
    """The whole public example: (file text, body, private detail, source)."""
    source = example_source(seed)
    body, private = build_public(source, EXAMPLE_PERIODS, INVENTED_KIND, EXAMPLE_TEXTS, experiment=experiment)
    return check_public(body, private_tokens=["inv-site-"]), body, private, source


def example_plan_inputs(source=None, private=None):
    """Decision-time inputs for the experimental planner on the invented region."""
    if source is None:
        _, _, private, source = example_public()
    detail = private[EXAMPLE_PLAN["period"]]
    return {**planner_inputs(detail["view"], detail["grouping"], set(EXAMPLE_PLAN["cells"]), EXAMPLE_PLAN["perCell"]),
            "budgetHnt": EXAMPLE_PLAN["budgetHnt"], "period": EXAMPLE_PLAN["period"], "invented": True}


# ---------------------------------------------------------------- the opt-in metadata probe

CATALOG = "https://catalog.mobile.helium.io/api/catalog/v1/mobile/namespaces/"      # the address pipeline/source.py already uses
PROBE_TABLES = ("hotspots.heartbeats", "rewards.covered_hexes")
PROBE_RAN = "December 31, 2026"
KNOWN = [       # read from the two metadata documents of that day. Column names and types are facts; what the values mean is not settled here
    "hotspots.heartbeats has 12 columns. The position is lat and lon, two doubles, not a cell index. (The reader has since been given a tested rule for such a pair; see the latitude and longitude grid above.)",
    "Its three time columns carry a time zone. Its one partition rule is one day of received_timestamp, so a row has a received time as well as a heartbeat time.",
    "Trust is a number, location_trust_score_multiplier (double), not a label. asserted_location is text and may be null. distance_to_asserted is a 64-bit integer with no stated unit.",
    "Its snapshot summaries repeat the last write, so they do not give the size of the table. Nine daily rewrites in the snapshot list put one day partition at about 10.4 MB and 1.12 million rows after the rewrite, about 342 MB before it.",
    "About eight days of snapshots are listed; older ones have expired.",
    "The snapshot's manifest list (one more metadata file, read the same day) has 84 entries. The table's days start on October 3, 2023. All 55 pilot days lie inside one manifest that spans most of that history, so they are probably held. No entry names them one by one, so it is not proven.",
    "rewards.covered_hexes lists one snapshot, written July 6, 2026 at 01:03 UTC. Its position column, location, is a 64-bit integer.",
    "A data file is named data/received_timestamp_day=<day>/<id>-<number>.parquet (read from one manifest that covers December 31, 2026 only: 4,827 bytes, one entry).",
    "The public storage refuses to list a folder, even one known to exist, and the catalog offers no server-side scan planning. A day's files can be found only through a manifest.",
    "The table holds September 7, 2026: one file, 13,274,284 bytes, 1,351,747 rows (found by day_files() in the one wide manifest, read for that day only).",
]
DOCS_READ = [   # read on the same day from Helium's public oracle code (main branch), its protocol file and one documentation page, through an automated
                # page reader. Not cross-checked by a person. It is the code as it stands today; which version ran on an earlier date is not established
    "location_trust_score_multiplier takes three values: 1.00 when distance_to_asserted is 0 to 300 m, 0.25 from 301 to 400 m, and 0 beyond that or when the heartbeat's position could not be validated. Indoor and outdoor Wi-Fi are treated alike.",
    "HIP 119's text gives different distances: 200 and 300 m indoors; 75 and 100 m outdoors, stated inconsistently within the document.",
    "distance_to_asserted is in meters, from the hotspot's asserted location to the centre of the small H3 cell that holds the reported position.",
    "lat and lon are the position the hotspot reported. When a heartbeat has no fresh location validation, the verifier substitutes the last validated position it has cached. location_source names where a position came from: asserted, gps, skyhook or unknown.",
    "hotspots.heartbeats holds the heartbeats the verifier judged valid; the others go to a separate table. A valid heartbeat can still carry a trust value of 0.",
    "The documentation page says Proof of Coverage was removed from the Helium networks as of July 6, 2026. That fits rewards.covered_hexes ending on July 5. The heartbeat table was still being written in late December 2026 (the snapshot list).",
]
DOCUMENTED = [  # still open after the probe
    "whether each pilot day is really in hotspots.heartbeats, and what it weighs: the days lie inside one wide manifest's range, which is not proof",
    "which trust distances applied on the pilot's dates: today's public code says 300 and 400 m, HIP 119's text says otherwise, and neither is dated to September 2026",
    "whether the reported lat and lon move a little from heartbeat to heartbeat, and whether any are 0, 0",
    "whether asserted_location is the location at the time of the heartbeat or a later backfill",
    "rewards.covered_hexes ends on July 5, 2026: consistent with its one snapshot, but its partition range was not read",
]
PERSON_CHECKS = {
    "units": "Read the documentation for every numeric column that will be used and write its unit here. Iceberg timestamps are microseconds by specification; distances and scores are not self-describing.",
    "location_encoding": "If the position is a cell index: read one development day partition and pass the column through check_h3_values(); every value must be a valid H3 cell index at one resolution. If it is coordinates (see differs_from_assumed): declare the latlon-grid encoding with an approved grid, read one development day partition and pass its (latitude, longitude) pairs through check_grid_values(); every pair must be a place on Earth, and a person decides what pairs at exactly 0, 0 mean. Until then no position is converted.",
    "trust_semantics": "Read the documentation for the validity and trust columns, list the values that mean a validated heartbeat, and say which validation rules applied on the pilot dates.",
}


# What the three checks were put to a person with. Counted on December 31, 2026 from the 29 days held privately. Counts only.
SIGN_OFF_DAYS = ("2026-08-10", "2026-09-07")
SIGN_OFF_EVIDENCE = {
    "days": list(SIGN_OFF_DAYS), "rows": 39659289,
    "timestamp_type_in_every_file": "timestamp[us, tz=UTC]",
    "position_pairs_through_check_grid_values": 1257577,      # distinct within a day, summed over the 29 days; none was refused
    # Every row, by its recorded distance from the asserted location and whether it carries a location validation time.
    "distance_and_trust": [
        {"meters": "0 to 300", "validated": True, "trust": 1, "rows": 38400281},
        {"meters": "301 to 400", "validated": True, "trust": 0.25, "rows": 29085},
        {"meters": "over 400", "validated": True, "trust": 0, "rows": 972412},
        {"meters": "0 to 300", "validated": False, "trust": 0, "rows": 256822},
        {"meters": "301 to 400", "validated": False, "trust": 0, "rows": 4},
        {"meters": "over 400", "validated": False, "trust": 0, "rows": 685},
    ],
    "validated_distance_range_by_trust": {"1": [0, 299], "0.25": [301, 394], "0": [401, 5225966]},
}
SIGN_OFF = {
    "units": {
        "statement": "Times are microseconds since 1970 in UTC. Latitude and longitude are degrees. The trust number is a plain number from 0 to 1.",
        "evidence": ["All 29 files store the heartbeat time and the received time as microseconds with a UTC zone.",
                     "On every one of the 29 days the middle heartbeat was received within about a second of being made, and nearly all were made on the day their file is for.",
                     "Every latitude is within -90 to 90 and every longitude within -180 to 180. The trust number is only ever 0, 0.25 or 1."],
        "not_shown": "That every hotspot's clock is right. On some days a few rows were received 'before' they were made, and a few arrived very late.",
    },
    "location_encoding": {
        "statement": "A position is two numbers, latitude and longitude. It becomes a cell of 0.1 degree, and five by five cells become a half-degree block.",
        "evidence": ["All position pairs of the 29 days passed check_grid_values() (1,257,577, counted once per day). None was refused.",
                     "No position is missing, half given or exactly 0, 0, so nothing has to be decided about such rows.",
                     "On no day were more than 0.34% of sites seen in more than one cell."],
        "not_shown": "That a hotspot really is where it says it is. That is what the trust number is for.",
    },
    "trust_semantics": {
        "statement": "A heartbeat counts as trusted when its trust number is 0.25 or more: its position was validated and is within 400 m of the hotspot's asserted location.",
        "evidence": ["Helium's oracle code gives 1 up to 300 m, 0.25 up to 400 m, and 0 beyond that or when the position was not validated.",
                     "The code read is today's, so the rule was checked against the rows themselves: all 39,659,289 rows of the 29 days follow it, with no exception.",
                     "HIP 119 gives other distances. The rows follow the code, not the HIP."],
        "not_shown": "How Helium decides that a position is validated. No validated row lies at exactly 300 m or from 395 to 400 m, so the exact edges were not seen.",
    },
}


def at_a_keyboard():
    return sys.stdin is not None and sys.stdin.isatty()


def sign_off(record_file, answers, by, today=None):
    """Write down that a person confirmed the three checks. Reads the probe's
    own record, leaves it as it is, and writes a second private file beside it.
    Each check needs its own exact words; one missing and nothing is written."""
    record_file = Path(record_file).expanduser().resolve()
    record = json.loads(record_file.read_text())
    if record.get("schema") != VERIFICATION_SCHEMA or record.get("written_by") != PROBE_NAME or record.get("source") in (None, INVENTED) or "sign_off" in record:
        raise Refused("Only the unsigned record written by " + PROBE_NAME + " can be signed. Nothing was written.")
    checked, stated = record.get("checked") or {}, record.get("declared") or {}
    unsettled = [c for c in ALL_CHECKS if c not in PERSON_CHECKS and checked.get(c) is not True]
    if unsettled:
        raise Refused("The probe itself did not settle: " + ", ".join(unsettled) + ". Nothing was written.")
    if (stated.get("time_unit"), stated.get("time_zone"), stated.get("partition")) != ("us", "UTC", "utc-day"):
        raise Refused("The probe's record states another time unit, time zone or partition rule. Nothing was written.")
    for c in SIGN_OFF:
        if answers.get(c) != "I confirm " + c:
            raise Refused("Not confirmed: " + c + ". Nothing was written.")
    if not isinstance(by, str) or not by.strip():
        raise Refused("A sign-off needs the name of the person. Nothing was written.")
    if (record_file.parent / SIGNED_NAME).exists():
        raise Refused("There is already a signed record in that folder. It was left as it is.")
    signed = dict(record, checked=dict(checked, **{c: True for c in SIGN_OFF}),
                  declared=dict(stated, location_encoding="latlon-grid", grid=PILOT["grid"]["approved"], trusted=PILOT["trust"]["approved"]),
                  sign_off={"by": by.strip(), "on": today or date.today().isoformat(), "days": list(SIGN_OFF_DAYS),
                            "statements": {c: SIGN_OFF[c]["statement"] for c in SIGN_OFF},
                            "probe_record_sha256": hashlib.sha256(record_file.read_bytes()).hexdigest()})
    return write_private(record_file.parent, SIGNED_NAME, signed)


def probe_requests():
    return [{"table": t, "method": "GET", "url": CATALOG + t.replace(".", "/tables/"),
             "asks_for": "table metadata only: column names and types, partition rule, snapshot list and snapshot summaries", "reads_data_files": False}
            for t in PROBE_TABLES]


RESERVED_MS = tuple((date(*d) - date(1970, 1, 1)).days * 86400 * 1000 for d in ((2026, 10, 5), (2026, 12, 21)))   # October 5 to December 20, 2026, UTC
NUMBER_TYPES = ("double", "float", "int", "long", "decimal")


def read_metadata(meta):
    """What one table's catalog metadata says. No data file is involved.

    A snapshot written inside the reserved block is counted and otherwise left
    alone: none of its figures is read."""
    schemas = meta.get("schemas") or ([meta["schema"]] if meta.get("schema") else [])
    current = next((s for s in schemas if s.get("schema-id") == meta.get("current-schema-id")), schemas[-1] if schemas else {"fields": []})
    fields = [{"id": f.get("id"), "name": f.get("name"), "type": f.get("type") if isinstance(f.get("type"), str) else "nested", "required": bool(f.get("required")),
               "doc": f.get("doc")} for f in current.get("fields", [])]
    by_id = {f["id"]: f for f in fields}
    specs = meta.get("partition-specs") or []
    spec = next((s for s in specs if s.get("spec-id") == meta.get("default-spec-id")), specs[-1] if specs else {"fields": []})
    parts = [{"column": (by_id.get(p.get("source-id")) or {}).get("name"), "column_type": (by_id.get(p.get("source-id")) or {}).get("type"), "transform": p.get("transform")}
             for p in spec.get("fields", [])]
    orders = meta.get("sort-orders") or []
    order = next((o for o in orders if o.get("order-id") == meta.get("default-sort-order-id")), orders[-1] if orders else {"fields": []})
    listed = meta.get("snapshots") or []
    reserved = [s for s in listed if RESERVED_MS[0] <= (s.get("timestamp-ms") or 0) < RESERVED_MS[1]]
    snapshots = sorted((s for s in listed if s not in reserved), key=lambda s: s.get("timestamp-ms") or 0)
    by_snapshot = {s.get("snapshot-id"): s for s in snapshots}
    latest = by_snapshot.get(meta.get("current-snapshot-id"))
    whole = lambda s, key: int(s["summary"][key]) if str(((s or {}).get("summary") or {}).get(key, "")).isdigit() else None
    operation = lambda s: (s.get("summary") or {}).get("operation")
    operations = {}
    for s in snapshots:
        operations[str(operation(s))] = operations.get(str(operation(s)), 0) + 1

    # Do the "total" figures add up from one write to the next, or only repeat what the write added?
    adds_up = repeats = 0
    for s in snapshots:
        before = whole(by_snapshot.get(s.get("parent-snapshot-id")), "total-records")
        added, total = whole(s, "added-records"), whole(s, "total-records")
        if operation(s) != "append" or not before or added is None or total is None:
            continue
        adds_up += total == before + added
        repeats += total == added
    cumulative = True if adds_up and not repeats else False if repeats and not adds_up else None

    # A rewrite of one day partition into one file says what a settled day weighs.
    rewrites = [s for s in snapshots if operation(s) == "replace" and whole(s, "changed-partition-count") == 1 and whole(s, "added-data-files") == 1
                and None not in (whole(s, "added-files-size"), whole(s, "removed-files-size"), whole(s, "added-records"), whole(s, "deleted-data-files"))]
    middle = lambda key: int(statistics.median(whole(s, key) for s in rewrites))
    compaction = None if not rewrites else {"snapshots": len(rewrites), "median_bytes_after": middle("added-files-size"), "median_bytes_before": middle("removed-files-size"),
                                            "median_records": middle("added-records"), "median_files_before": middle("deleted-data-files")}
    return {"format_version": meta.get("format-version"), "fields": fields, "partition": parts, "partition_specs": len(specs),
            "sort_columns": [(by_id.get(f.get("source-id")) or {}).get("name") for f in order.get("fields", [])],
            "created_at": (meta.get("properties") or {}).get("created-at"),
            "snapshots_listed": len(listed), "snapshots_made_in_reserved_block": len(reserved),
            "snapshot_first_ms": snapshots[0].get("timestamp-ms") if snapshots else None, "snapshot_last_ms": snapshots[-1].get("timestamp-ms") if snapshots else None,
            "operations": operations, "summary_totals_cumulative": cumulative, "compaction": compaction,
            "current_snapshot": None if latest is None else str(latest.get("snapshot-id")),
            "current_snapshot_made_ms": None if latest is None else latest.get("timestamp-ms"),
            "total_files_bytes": whole(latest, "total-files-size"), "total_data_files": whole(latest, "total-data-files"), "total_records": whole(latest, "total-records")}


def differs_from_assumed(fields):
    """Where a table's columns do not fit what the reader assumes: one cell
    index for the position, and a label for trust. Each difference holds the pilot."""
    number = lambda f: str(f["type"]).split("(")[0] in NUMBER_TYPES
    named = lambda *names: next((f for f in fields if str(f["name"]).lower() in names and str(f["type"]) in ("double", "float")), None)
    lat, lon = named("lat", "latitude"), named("lon", "lng", "long", "longitude")
    out = []
    if lat and lon:
        out.append("The position is given as two numbers, %s and %s (%s), not as a cell index. The reader can place such a pair on its latitude and longitude grid "
                   "(location encoding latlon-grid), but only once a person has approved a grid and a sample of real values has passed check_grid_values(). Until then no row is placed."
                   % (lat["name"], lon["name"], lat["type"]))
    for f in fields:
        if "trust" in str(f["name"]).lower() and number(f):
            out.append("%s is a number (%s), not a label. The declaration lists trusted labels, so it cannot describe this column; a person must record the numeric rule." % (f["name"], f["type"]))
    return out


def probe(allow_network=False, out=None, opener=None, today=None):
    """Without allow_network: return the list of requests and stop. With it:
    fetch table metadata for the two tables and write a verification record
    into a private folder outside the repository.

    The record marks as checked only what metadata can settle: that the schema
    was read, that the partition rule is one day transform on a timestamp
    column, that the timestamps carry a UTC zone, and that the table could be
    reached. Units, the location encoding and the trust rules stay unchecked.
    A person settles those, with evidence, and until then the reader refuses."""
    plan = {"network": bool(allow_network), "requests": probe_requests(), "documented_not_verified": DOCUMENTED,
            "would_write": "one private file, geo-verification.json, in the folder given with --out (never in the repository)"}
    if not allow_network:
        return plan
    if out is None:
        raise Refused("The probe writes its record to a private folder. Give one with --out.")
    folder = Path(out).expanduser().resolve()
    if folder == ROOT or ROOT in folder.parents:
        raise ExportRefused("The probe's record stays out of the repository")
    opener = opener or (lambda url: urlopen(url, timeout=30))
    tables, size = {}, 0
    for request in plan["requests"]:
        try:
            with opener(request["url"]) as response:
                raw = response.read()
        except OSError as error:        # the kind of failure is kept; its text is not, since it can name local files
            reason = getattr(error, "reason", None)
            tables[request["table"]] = {"reached": False, "error": type(error).__name__, "reason": type(reason).__name__ if isinstance(reason, BaseException) else None}
            continue
        size += len(raw)
        tables[request["table"]] = {"reached": True, **read_metadata(json.loads(raw).get("metadata") or {})}
    hb = tables["hotspots.heartbeats"]
    stamps = [f for f in hb.get("fields", []) if str(f["type"]).startswith("timestamp")]
    differs = differs_from_assumed(hb.get("fields", []))
    rewrite = hb.get("compaction")
    day_rule = hb.get("reached") and len(hb["partition"]) == 1 and hb["partition"][0]["transform"] == "day" and str(hb["partition"][0]["column_type"]).startswith("timestamp")
    record = {
        "schema": VERIFICATION_SCHEMA, "source": "helium public catalog", "written_by": PROBE_NAME, "made": today or date.today().isoformat(),
        "metadata_bytes": size, "tables": tables,
        "declared": {"location_encoding": None, "time_unit": "us", "time_zone": "UTC", "partition": "utc-day", "trusted": None},
        "checked": {"schema": bool(hb.get("reached") and hb["fields"]), "partitions": bool(day_rule),
                    "time_zone": bool(stamps) and all(f["type"] == "timestamptz" for f in stamps),
                    "availability": all(t.get("reached") for t in tables.values()),
                    "units": False, "location_encoding": False, "trust_semantics": False},
        "still_needed": PERSON_CHECKS,
        "differs_from_assumed": differs, "pilot_held": bool(differs),
        "sizing": {"basis": "daily rewrites seen in the snapshot list" if rewrite else "unknown",
                   "bytes_per_rewritten_day_partition": rewrite["median_bytes_after"] if rewrite else None,
                   "bytes_per_day_partition_before_rewrite": rewrite["median_bytes_before"] if rewrite else None,
                   "snapshot_totals_usable": hb.get("summary_totals_cumulative") is True,
                   "note": "Table metadata does not list the day partitions or their sizes. A rewrite of one day into one file shows what a settled recent day weighs; an older day may differ. "
                           "The exact figure for a day is the sum of file_size_in_bytes for it in the snapshot's manifests, which the probe does not read."},
    }
    return {**plan, "record": str(write_private(folder, "geo-verification.json", record)), "checked": record["checked"], "metadata_bytes": size,
            "differs_from_assumed": differs, "pilot_held": bool(differs), "sizing": record["sizing"],
            "failures": {name: t.get("reason") or t.get("error") for name, t in tables.items() if not t.get("reached")}}


# What step 2 of the pilot found, as day_check() returned it on December 31, 2026. Counts only: no key, coordinate or cell.
# The file and the full result are kept privately, outside the repository.
STEP_2 = {
    "correction": "Found on December 31, 2026, after this was recorded. The usage figures below counted 37 rows that were paid that day but sent no usage report as usage sites. "
                  "They are left as they were recorded; the right ones are in `corrected`. The bytes, the shares of bytes and every conclusion are unchanged.",
    "corrected": {"usage_sites": 12099, "with_a_heartbeat": 9788, "share": 0.808992, "rsa": [10060, 9788, 0.972962], "ed25519": [2039, 0, 0.0],
                  "left_outside_share_of_sites": 0.168526, "heartbeat_sites_with_usage": [9788, 14234, 0.687649]},
    "day": "2026-09-07", "ran": PROBE_RAN, "files": 1, "bytes": 13274284, "rows": 1351747, "repeated_rows": 0, "sites": 14234,
    "grid": {"cells_per_degree": 10, "cells_per_block": 5}, "trust_rule": {"at_least": 0.25},
    "positions": {"placed": 1351747, "at_zero_zero": 0, "not_a_place_on_earth": 0, "half_given": 0, "none_given": 0},
    "trust_values": {"0": 44157, "0.25": 1080, "1": 1306510},
    "sites_with_a_trusted_position": {"proposed_rule": 13780, "strict_rule_1_only": 13769},
    "location_source": {"asserted": 10592, "gps": 581035, "skyhook": 760120},
    "device_type_sites": {"wifi_indoor": 7614, "wifi_outdoor": 6620},
    "sites_seen_in_more_than_one_cell": {"sites": 30, "of_sites_with_a_position": 14234, "share": 0.002108},
    "cells": {"with_a_site": 3085, "with_at_least_min_sites": 127, "min_sites": 20, "sites_in_those_cells": 4462, "share_of_placed_sites": 0.313475},
    "blocks": {"with_a_site": 940, "with_at_least_min_sites": 153, "min_sites": 20, "sites_in_those_blocks": 10880, "share_of_placed_sites": 0.764367},
    "observed_on_another_day": 50,
    "received_after_observed_seconds": {"median": 1, "largest": 14145765, "over_one_hour": 94, "negative": 92},
    "heartbeats_per_site": {"median": 96, "largest": 260},
    "usage_keys": {"asked": 12136, "with_a_heartbeat": 9800, "share": 0.807515, "share_of_bytes": 0.792951},
    "heartbeat_sites_with_usage": {"sites": 9800, "of_sites": 14234, "share": 0.688492},
    # A follow-up count made after the stop rule was met. It was not in the plan for step 2. First made by the length of the key, then by the
    # kind of key (key_kind): every long key, 366 characters, is an RSA key, and every short one, 51 characters, is an ed25519 key.
    "usage_keys_by_kind": {
        "rsa": {"keys": 10075, "with_a_heartbeat": 9800, "share": 0.972705, "share_of_all_usage_bytes": 0.798391},
        "ed25519": {"keys": 2061, "with_a_heartbeat": 0, "share": 0.0, "share_of_all_usage_bytes": 0.201609},
    },
    "heartbeat_sites_by_kind": {"rsa": 14234},
    "stop_rules": {"met": ["fewer than 90% of the usage keys of 2026-09-07 can be linked to a heartbeat key: 80.8%"],
                   "not_met": ["size: 13.3 MB, under 500 MB", "no latitude or longitude out of range, no half position", "no position at 0, 0", "0.21% of sites in more than one cell, under 1%"]},
}

# What the download of step 3 found: day_check() on each of its 28 days, run on December 31, 2026. Totals, and [smallest, largest] over the days.
# Counts only. The files, their checksums and the per-day results are kept privately, outside the repository.
STEP_3 = {
    "correction": "Found on December 31, 2026, after this was recorded. The usage-site figures below counted 1,029 site-days that were paid but sent no usage report. "
                  "They are left as they were recorded; the right ones are in `corrected`. The bytes, the shares of bytes and every conclusion are unchanged.",
    "corrected": {"rsa_usage_sites_per_day": [10027, 10846], "rsa_share_with_a_heartbeat": [0.971676, 0.975198], "ed25519_usage_sites_per_day": [2067, 2671],
                  "ed25519_site_days": 69782, "ed25519_site_days_with_a_heartbeat": 0, "left_outside_share_of_sites": [0.170911, 0.203025]},
    "days": ["2026-08-10", "2026-09-06"], "day_count": 28, "ran": PROBE_RAN, "files": 28, "bytes": 365291346, "largest_day_bytes": 13281998,
    "rows": 38307542, "rows_per_day": [1324054, 1403519], "repeated_rows": 0,
    "sites_per_day": [14239, 14769], "sites_first_and_last_day": [14755, 14239],
    "positions_not_placed": 0, "positions_at_zero_zero": 0,
    "trust_values_seen": ["0", "0.25", "1"], "share_of_rows_with_trust_0": [0.0293, 0.0327],
    "location_source_seen": ["asserted", "gps", "skyhook", "unknown"],
    "sites_in_more_than_one_cell_share": [0.001537, 0.003423],
    "cells_with_20_sites": [124, 129], "share_of_sites_in_passing_cells": [0.304557, 0.316076],
    "blocks_with_20_sites": [152, 158], "share_of_sites_in_passing_blocks": [0.761882, 0.76872],
    "heartbeat_site_kinds": ["rsa"], "usage_key_kinds": ["ed25519", "rsa"],
    "rsa_usage_sites_per_day": [10056, 10864], "rsa_share_with_a_heartbeat": [0.971559, 0.975055],
    "ed25519_usage_sites_per_day": [2126, 2672], "ed25519_site_days": 70298, "ed25519_site_days_with_a_heartbeat": 0,
    "ed25519_share_of_bytes": [0.19307, 0.248503], "left_outside_share_of_sites": [0.17452, 0.202993],
    "observed_on_another_day": [50, 1152], "received_over_one_hour_late": [67, 1197], "received_before_observed": [0, 98],
    "median_heartbeats_per_site": [93, 96],
    "stop_rules_met": [],
    # Join 1, run once on December 31, 2026 through pipeline/geo_join.py and the signed record. [sites, bytes of the 28 days]; a category with no site is left out.
    "grouping_join": {
        "note": "For the 00:00 UTC cutoff of 2026-09-07. Nothing after the cutoff was read. The rules were written down first (research/GEOGRAPHY.md section 15).",
        "ran": PROBE_RAN, "heartbeat_rows": 38307542, "site_days_paid_without_a_usage_report": 1029,
        "eligible": [15978, 2046942573715225],
        "by_category": {"conflicting": [8, 210046784850], "located": [11556, 1383630319531155], "missing": [4414, 663102207399220]},
        "by_kind_of_key": {"ed25519": {"missing": [3927, 471997937388453]}, "rsa": {"conflicting": [8, 210046784850], "located": [11556, 1383630319531155], "missing": [487, 191104270010767]}},
        "moved": 6,
        "fresh_7_days": {"conflicting": [4, 106799680542], "located": [10942, 1367993252474294], "missing": [4414, 663102207399220], "stale": [618, 15740314161169]},
        "fresh_14_days": {"conflicting": [5, 107192430793], "located": [11514, 1381638796985739], "missing": [4414, 663102207399220], "stale": [45, 2094376899473]},
        "strict_trust_1_only": {"conflicting": [7, 175056787731], "located": [11550, 1376454418416964], "missing": [4421, 670313098510530]},
        "cells": {"also_no_site_above_50_percent_of_bytes": 87, "min_sites": 20, "sites_in_them": 3531, "sites_in_those": 3278, "with_a_located_site": 2471, "with_min_sites": 96},
        "blocks": {"also_no_site_above_50_percent_of_bytes": 121, "min_sites": 20, "sites_in_them": 8648, "sites_in_those": 8387, "with_a_located_site": 798, "with_min_sites": 129},
    },
}

# Why some usage sites have no heartbeat. Read on December 31, 2026 from Helium's public code and documentation, through an automated page
# reader, and checked against counts of the one day already held. Not cross-checked by a person.
KEY_KINDS = {
    "status": "An explanation that fits everything read and counted. Not proven: nothing read gives the device type of a site in the usage file, "
              "so that the ed25519 sites are data-only hotspots is an inference.",
    "read": [
        "A Helium public key carries its type inside it. The types are ecc_compact (0), ed25519 (1), secp256k1 (3) and rsa (4). An RSA key is 2048 bits and is far longer in text.",
        "The oracle resolves each heartbeat's gateway. For a data-only gateway the heartbeat is stored as invalid, with the reason invalid_device_type: 'Device Type not expected to submit heartbeats'. "
        "Invalid heartbeats are not in hotspots.heartbeats.",
        "HIP 130: a data-only hotspot is any Wi-Fi access point with Passpoint, need not be bought from a Helium vendor, earns for data it carries and earns nothing for Proof of Coverage.",
        "Helium's onboarding page for converted Wi-Fi networks creates the hotspot's key with the helium-wallet tool. The example key printed there is 51 characters and decodes as an ed25519 key.",
        "That page has the owner assert a latitude and longitude at onboarding. HIP 130 says a location is not required. The two disagree.",
    ],
    "counted": "On 2026-09-07: all 14,234 heartbeat sites have RSA keys. Of usage sites, 10,075 have RSA keys (9,800 with a heartbeat) and 2,061 have ed25519 keys (none with a heartbeat, 20.2% of the day's bytes). "
               "No other kind of key appears, and every key's check bytes are right.",
    "not_read": "Nothing read says which key type a Helium-made hotspot uses, or ties a key type to a device type. The link is made by the counts alone.",
    "what_it_means": "The heartbeat table cannot place a data-only site, on any day. That is a property of the data, not a fault in the join. "
                     "Where such a site is would have to come from another source, such as its asserted location. None has been read.",
    "change_to_the_stop_rule": {
        "status": "Approved by Richard on December 31, 2026, as proposed. It was written down before he saw any further day. The original rule and its result (80.8%, met) stay on record.",
        "rule": "Measure the 90% line among usage sites whose kind of key appears in the heartbeat table, and report the share of sites and of bytes left outside beside every regional figure.",
        "on_2026_09_07": {"kind": "rsa", "keys": 10075, "with_a_heartbeat": 9800, "share": 0.972705, "line": 0.9, "met": False},
        "left_outside_that_day": {"share_of_sites": 0.169825, "share_of_bytes": 0.201609},
    },
    "sources": [
        "https://raw.githubusercontent.com/helium/helium-crypto-rs/main/src/lib.rs",
        "https://raw.githubusercontent.com/helium/helium-crypto-rs/main/src/public_key.rs",
        "https://raw.githubusercontent.com/helium/helium-crypto-rs/main/src/rsa/mod.rs",
        "https://raw.githubusercontent.com/helium/oracles/main/mobile_verifier/src/heartbeats/mod.rs",
        "https://raw.githubusercontent.com/helium/proto/master/src/service/poc_mobile.proto",
        "https://raw.githubusercontent.com/helium/proto/master/src/service/mobile_config.proto",
        "https://raw.githubusercontent.com/helium/HIP/main/0130-data-only-mobile-hotspots.md",
        "https://docs.helium.com/mobile/data-only-onboarding",
        "https://docs.helium.com/mobile/data-only-mobile",
    ],
}

PILOT = {
    "status": "A plan. Step 1 ran on " + PROBE_RAN + ". Step 2 ran the same day, with Richard's approval, on the one day 2026-09-07 (STEP_2 above). "
              "One stop rule was met: 80.8% of that day's usage keys have a heartbeat, under the 90% line. Richard then approved a change to that rule (KEY_KINDS). "
              "Step 3: approved by Richard on December 31, 2026. Its 28 days were fetched and checked one by one the same day (STEP_3); no stop rule was met. "
              "Richard signed the three checks. The grouping join ran once (STEP_3): 72.3% of eligible sites have a position. Step 4: not approved, not run, and held.",
    "grid": {
        "status": "Approved by Richard on December 31, 2026, as proposed and before any heartbeat row was read, so it cannot have been fitted to the data.",
        "approved": {"cells_per_degree": 10, "cells_per_block": 5},
        "size": "A cell is 0.1 degree on a side: about 11 km north to south everywhere, and east to west about 10 km at 25 degrees north, 8.5 km at 40 and 7.4 km at 48. "
                "That is about 112, 95 and 83 square km. A block is 5 by 5 cells, half a degree on a side.",
        "why": "Coarse on purpose. A cell is shown only with 20 or more sites, so a small cell would mostly be hidden, and a large one says less about where a site is. "
               "It is a first guess at that trade, not a measured optimum.",
        "change": "A different grid from here on is a new recorded decision with its reason, and results on both grids are kept. Several sizes are not tried to see which looks best.",
        "limits": "Cells are not equal in area, so a count per cell is not a density; the area is reported beside it. Cells are squares, not hexagons, and are not H3 cells: nothing placed by this rule can be matched to rewards.covered_hexes. "
                  "A site near a cell line whose position wobbles would appear in two cells; step 2 counts how many sites are seen in more than one cell in one day.",
    },
    "scope": "Development days only. The last day requested is 2026-10-03. Nothing on or after 2026-10-05 is requested: October 5 to December 20, 2026 stays closed.",
    "steps": [
        {"step": 1, "what": "Metadata probe (python3 pipeline/geo.py probe --allow-network --out FOLDER).", "partitions": 0,
         "bytes": "Ran on " + PROBE_RAN + ": 540,546 bytes of metadata in two documents. No data file was read."},
        {"step": 2, "what": "One heartbeat day, 2026-09-07, the day the existing pilot and the game's audit already use. Pass its positions through check_grid_values(). Count positions at exactly 0, 0, sites seen in more than one cell that day, duplicates, and the values the trust column takes. Count how many keys match the pinned usage file of that day.",
         "partitions": 1, "bytes": "Ran on " + PROBE_RAN + ": one file, 13,274,284 bytes, 1,351,747 rows. The estimate had been about 10 MB."},
        {"step": 3, "what": "The 28 days before one cutoff that is already pinned, 2026-08-10 to 2026-09-06 for the 00:00 UTC cutoff of 2026-09-07. Runs the grouping join once.",
         "partitions": 28, "bytes": "Fetched on " + PROBE_RAN + ": 28 files, one a day, 365,291,346 bytes, 38,307,542 rows. The estimate had been about 0.37 GB. The join ran once the same day."},
        {"step": 4, "what": "The 14-day windows of gaps that start in the two weeks after that cutoff, 2026-09-07 to 2026-09-20: heartbeat days 2026-09-08 to 2026-10-03. Runs the validation join once, on the sites step 3 grouped. 2026-09-07 is reused from step 2.",
         "partitions": 26, "bytes": "Estimate, not confirmed: 26 x about 13 MB, about 0.35 GB, on the same condition."},
    ],
    "total": "55 day partitions of one table. One is measured: 13.3 MB. Estimate, not confirmed, for all 55: about 0.73 GB if every day is one file of that size.",
    "trust": {
        "status": "Approved by Richard on December 31, 2026, as proposed and before any heartbeat row was read, so it cannot have been fitted to the data.",
        "approved": {"at_least": 0.25},
        "meaning": "A heartbeat counts as trusted when location_trust_score_multiplier is 0.25 or more: the network gave the reported position some trust. A value of 0 does not count.",
        "source": "Helium's public oracle code (mobile_verifier, main branch) and HIP 119, read on " + PROBE_RAN + " through an automated page reader and not cross-checked by a person. "
                  "The code gives three values: 1.00 when the reported position is within 300 m of the asserted location, 0.25 from 301 to 400 m, and 0 beyond that or when the position could not be validated. "
                  "HIP 119's own text gives other distances (200 and 300 m indoors; 75 and 100 m outdoors, stated inconsistently). This is the code as it stands today, not a statement about the dates of the pilot.",
        "why": "A cell here is about 10 km across, so a position up to 400 m from the asserted one is still useful for saying which cell a site is in. A position with no trust at all is not.",
        "also_reported": "Step 2 counts the rows at each value. The stricter rule, 1 only, is reported beside the proposed one wherever a count depends on it. It is a comparison, not a second chance to pick.",
    },
    "manifest": "The one wide manifest is read through day_files(), which keeps the entries of the day asked for and nothing else. It is read in memory and not saved. "
                "Approved by Richard on December 31, 2026 for 2026-09-07, and then, with the download of step 3, for 2026-08-10 to 2026-09-06: his approval named the download, "
                "and this read is the only way to find the files. Any other day needs a new approval.",
    "held_until": [
        "a person approves step 4, and with it the filtered manifest read for its 26 days",
        "the three checks are signed again for the days of step 4: the signature covers 2026-08-10 to 2026-09-07 only",
        "the rules of the validation join on real rows are written down before it runs, as they were for step 3",
        "a person decides, with the result of step 3 in hand, whether step 4 is worth running: a quarter of eligible sites cannot be placed at all",
    ],
    "reuse": "Every date is a development day the project already holds usage and payment files for, in the snapshots pinned in pipeline/snapshots.json (read only). 2026-09-07 is an existing pilot day. September 7 to October 4 are days the teaching boards already used, so no untouched development window is spent on outcomes. Only about eight days of heartbeat snapshots are listed, so a snapshot id alone would not keep a fetch repeatable: each saved file would be pinned by its checksum in a new file. Days already saved are not fetched again.",
    "stop_if": [
        "the probe finds a column, partition rule or time zone that differs from the documentation (met on " + PROBE_RAN + ": the position is lat and lon, and trust is a number)",
        "one day partition is larger than 500 MB, or the formula puts steps 3 and 4 together above 10 GB",
        "any latitude is outside -90 to 90, any longitude is outside -180 to 180, or one of the two is null without the other (the reader refuses each of these by itself)",
        "any position is exactly 0, 0, or more than 1% of sites are seen in more than one cell on the one day of step 2: stop and decide what that means before step 3",
        "fewer than 90% of the usage keys of 2026-09-07 can be linked to a heartbeat key (met on " + PROBE_RAN + ": 80.8%). Replaced the same day, with Richard's approval, by the next rule; this one and its result stay on record",
        "fewer than 90% of the usage keys of a day whose kind of key appears in the heartbeat table can be linked to a heartbeat key (2026-09-07: 97.3%, not met)",
        "any request would touch 2026-10-05 or later, or a table other than the two named",
        "the heartbeat feed has delete files, a second partition rule or a file format other than Parquet",
    ],
    "privacy": "Raw rows, keys, positions and movement stay in a private folder outside the repository. lat and lon are exact site coordinates: they are turned into a cell as they are read, never saved outside the private folder and never sent to a map tile or analytics service. Only build_public() output that passes check_public() may be published, and only after a person has reviewed the cell size.",
}


# ---------------------------------------------------------------- which days a table still holds

PILOT_DAYS = ("2026-08-10", "2026-10-03")
RESERVED_DAYS = (date(2026, 10, 5), date(2026, 12, 20))


def days_held(manifests, first=PILOT_DAYS[0], last=PILOT_DAYS[1]):
    """Whether a table still holds each day from first to last, from the entries
    of a snapshot's manifest list. A manifest list is metadata: one entry per
    manifest, with the first and last day that manifest covers and how many
    files and rows it lists. It holds no data row and no file address of one.

    Only the days asked for are reported, and a question that touches October 5
    to December 20, 2026 is refused. A manifest whose days touch that block is
    used for one thing: its first and last day say whether an asked day could
    lie inside it. Its file and row counts are not read, and a bound that falls
    inside the block is never reported.

    held                      at least one manifest covers exactly that day and lists live files
    inside a wider manifest   only manifests that span several days cover it, so it may or may not be there
    not held                  no manifest covers it, or the ones that do list no live file"""
    first, last = date.fromisoformat(first), date.fromisoformat(last)
    if first > last:
        raise Refused("The first day is after the last")
    if first <= RESERVED_DAYS[1] and last >= RESERVED_DAYS[0]:
        raise Refused("October 5 to December 20, 2026 stays closed. Ask about days outside it.")
    day_of = lambda bound: None if bound is None else EPOCH + timedelta(days=int.from_bytes(bound, "little", signed=True))
    exact, wide = {}, set()
    seen = {"manifests": 0, "delete_manifests": 0, "other_partition_rules": 0, "manifests_without_bounds": 0, "manifests_touching_reserved_block": 0}
    low = high = None
    for m in manifests:
        seen["manifests"] += 1
        if m.get("content", 0) != 0:
            seen["delete_manifests"] += 1
            continue
        if m.get("partition_spec_id", 0) != 0:
            seen["other_partition_rules"] += 1
            continue
        part = (m.get("partitions") or [{}])[0]
        lo, hi = day_of(part.get("lower_bound")), day_of(part.get("upper_bound"))
        if lo is None or hi is None:
            seen["manifests_without_bounds"] += 1
            continue
        closed = lambda day: RESERVED_DAYS[0] <= day <= RESERVED_DAYS[1]
        touches = lo <= RESERVED_DAYS[1] and hi >= RESERVED_DAYS[0]
        seen["manifests_touching_reserved_block"] += touches
        if not closed(lo):                      # a bound that falls inside the block is never reported
            low = lo if low is None else min(low, lo)
        if not closed(hi):
            high = hi if high is None else max(high, hi)
        if hi < first or lo > last:
            continue
        if touches:                             # its two bounds make the asked days possible. Its counts are not read
            wide.update(first + timedelta(days=i) for i in range((last - first).days + 1) if lo <= first + timedelta(days=i) <= hi)
        elif lo == hi:
            files, rows = exact.get(lo, (0, 0))
            exact[lo] = (files + (m.get("added_files_count") or 0) + (m.get("existing_files_count") or 0),
                         rows + (m.get("added_rows_count") or 0) + (m.get("existing_rows_count") or 0))
        else:
            wide.update(lo + timedelta(days=i) for i in range((hi - lo).days + 1))
    days, counts = [], {"held": 0, "inside a wider manifest": 0, "not held": 0}
    for i in range((last - first).days + 1):
        day = first + timedelta(days=i)
        files, rows = exact.get(day, (0, 0))
        status = "held" if files else "inside a wider manifest" if day in wide else "not held"
        counts[status] += 1
        days.append({"day": day.isoformat(), "status": status, "files": None if status == "inside a wider manifest" else files,
                     "rows": None if status == "inside a wider manifest" else rows})
    return {"asked": {"first": first.isoformat(), "last": last.isoformat(), "days": len(days)}, "counts": counts, "days": days,
            "first_day": None if low is None else low.isoformat(), "last_day": None if high is None else high.isoformat(), **seen}


# ---------------------------------------------------------------- command line

# ---------------------------------------------------------------- one day of the pilot

BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
KEY_TYPES = {0: "ecc_compact", 1: "ed25519", 3: "secp256k1", 4: "rsa"}      # helium-crypto's type tags; 2 was a removed type and is not reused


def key_kind(text):
    """Which kind of public key a Helium site key is, read from the type
    written inside the key. A key in text is base58 of: a version byte (0), one
    byte holding the network and the key type, the key, and four check bytes.
    Anything that does not check out is "not recognised"; nothing is guessed
    from the length. The key itself is not kept or returned."""
    if not isinstance(text, str) or not text or any(c not in BASE58 for c in text):
        return "not recognised"
    n = 0
    for c in text:
        n = n * 58 + BASE58.index(c)
    raw = bytes(len(text) - len(text.lstrip("1"))) + n.to_bytes((n.bit_length() + 7) // 8, "big")
    if len(raw) < 7 or hashlib.sha256(hashlib.sha256(raw[:-4]).digest()).digest()[:4] != raw[-4:]:
        return "not recognised"
    if raw[0] != 0 or raw[1] >> 4 != 0:          # another version, or a key of a test network
        return "not recognised"
    return KEY_TYPES.get(raw[1] & 15, "not recognised")


def _outside_closed_block(day):
    asked = date.fromisoformat(day)
    if RESERVED_DAYS[0] <= asked <= RESERVED_DAYS[1]:
        raise Refused("October 5 to December 20, 2026 stays closed. Ask about days outside it.")
    return asked


def day_files(manifest, day, partition_key="received_timestamp_day"):
    """The data files of ONE day, picked out of a manifest that may list many
    days. An entry for any other day is passed over: it is not kept, counted,
    inspected or reported, so a manifest that also lists October 5 to December
    20 leaves no trace of them here. The manifest is metadata; no row is read."""
    asked = _outside_closed_block(day)
    files, removed = [], 0
    for entry in manifest:
        data = entry["data_file"]
        value = data["partition"].get(partition_key)
        if isinstance(value, int) and not isinstance(value, bool):
            value = EPOCH + timedelta(days=value)
        if value != asked:
            if value is None and asked in data["partition"].values():
                raise Refused("A file of that day is filed under another partition rule. Inspect it before going on.")
            continue
        if entry["status"] == 2:        # removed in this snapshot
            removed += 1
            continue
        if data["content"] != 0:
            raise Refused("That day has a delete file. The reader does not apply deletes.")
        if data["file_format"] != "PARQUET":
            raise Refused("A file of that day is not Parquet.")
        files.append({"path": data["file_path"], "bytes": data["file_size_in_bytes"], "rows": data["record_count"]})
    files.sort(key=lambda f: f["path"])
    return {"day": day, "files": files, "bytes": sum(f["bytes"] for f in files), "rows": sum(f["rows"] for f in files), "removed_entries_for_that_day": removed}


def day_check(rows, day, grid, trust_rule, usage_keys=None, min_sites=THRESHOLDS["minSites"]):
    """Step 2 of the pilot: what one day of heartbeats holds, as counts only.
    `rows` yields (site, observed seconds, received seconds, latitude,
    longitude, trust number, location source). Nothing that names a site, a
    coordinate or a cell is returned. Repeats of a whole row are counted once."""
    asked = _outside_closed_block(day)
    check_grid_declaration(grid)
    at_least, per_degree, per_block = check_trust_declaration(trust_rule)["at_least"], grid["cells_per_degree"], grid["cells_per_block"]
    start = (asked - EPOCH).days * DAY
    seen, total = set(), 0
    positions = {"placed": 0, "at_zero_zero": 0, "not_a_place_on_earth": 0, "half_given": 0, "none_given": 0}
    trust_values, sources, lags = {}, {}, []
    trusted = {"proposed_rule": 0, "strict_rule_1_only": 0}
    trusted_sites = {"proposed_rule": set(), "strict_rule_1_only": set()}
    cells_of, in_cell, per_site, other_day = {}, {}, {}, 0
    for row in rows:
        total += 1
        if row in seen:
            continue
        seen.add(row)
        site, observed, received, lat, lon, trust, origin = row
        per_site[site] = per_site.get(site, 0) + 1
        label = "%g" % trust if type(trust) in (int, float) and trust == trust else "not a number"
        trust_values[label] = trust_values.get(label, 0) + 1
        sources[str(origin)] = sources.get(str(origin), 0) + 1
        lags.append(received - observed)
        other_day += not start <= observed < start + DAY
        cell = None
        if lat is None and lon is None:
            positions["none_given"] += 1
        elif lat is None or lon is None:
            positions["half_given"] += 1
        else:
            try:
                cell = grid_cell(lat, lon, per_degree)
            except Refused:
                positions["not_a_place_on_earth"] += 1
        if cell is None:
            continue
        positions["placed"] += 1
        positions["at_zero_zero"] += lat == 0 and lon == 0
        cells_of.setdefault(site, set()).add(cell)
        in_cell.setdefault(cell, set()).add(site)
        for name, ok in (("proposed_rule", label != "not a number" and trust >= at_least), ("strict_rule_1_only", trust == 1)):
            if ok:
                trusted[name] += 1
                trusted_sites[name].add(site)
    share = lambda part, whole: round(part / whole, 6) if whole else None
    moved = sum(len(c) > 1 for c in cells_of.values())
    big = [sites for sites in in_cell.values() if len(sites) >= min_sites]
    in_big = len(set().union(*big)) if big else 0
    in_block = {}
    for cell, sites in in_cell.items():
        in_block.setdefault(grid_block(cell, per_block), set()).update(sites)
    big_blocks = [sites for sites in in_block.values() if len(sites) >= min_sites]
    in_big_blocks = len(set().union(*big_blocks)) if big_blocks else 0
    usage = by_kind = None
    if usage_keys is not None:
        silent = [k for k in usage_keys if usage_keys[k] is None] if isinstance(usage_keys, dict) else []
        if silent:          # paid that day but sent no usage report: not a usage site, and not a zero
            usage_keys = {k: v for k, v in usage_keys.items() if v is not None}
        matched = [k for k in usage_keys if k in per_site]
        usage = {"asked": len(usage_keys), "with_a_heartbeat": len(matched), "share": share(len(matched), len(usage_keys))}
        if isinstance(usage_keys, dict):      # key -> bytes that day: how much of the traffic is at sites the heartbeats can see
            whole, part = sum(usage_keys.values()), sum(usage_keys[k] for k in matched)
            placed = [k for k in matched if k in trusted_sites["proposed_rule"]]
            usage.update({"bytes": whole, "bytes_with_a_heartbeat": part, "share_of_bytes": share(part, whole),
                          "with_a_trusted_position": len(placed), "bytes_with_a_trusted_position": sum(usage_keys[k] for k in placed)})
        if silent:
            usage["no_usage_report"] = len(silent)
        by_kind = {}
        for k in usage_keys:
            e = by_kind.setdefault(key_kind(k), {"keys": 0, "with_a_heartbeat": 0, "bytes": 0})
            e["keys"] += 1
            e["with_a_heartbeat"] += k in per_site
            e["bytes"] += usage_keys[k] if isinstance(usage_keys, dict) else 0
        whole = sum(e["bytes"] for e in by_kind.values())
        for e in by_kind.values():
            e["share"] = share(e["with_a_heartbeat"], e["keys"])
            part = e.pop("bytes")
            if isinstance(usage_keys, dict):
                e["share_of_all_usage_bytes"] = share(part, whole)
        by_kind = dict(sorted(by_kind.items()))
    sites_by_kind = {}
    for k in per_site:
        sites_by_kind[key_kind(k)] = sites_by_kind.get(key_kind(k), 0) + 1
    counts = sorted(per_site.values())
    return {
        "day": day, "rows": total, "repeated_rows": total - len(seen), "sites": len(per_site),
        "positions": positions, "trust_values": dict(sorted(trust_values.items())),
        "trusted_rows": trusted, "sites_with_a_trusted_position": {k: len(v) for k, v in trusted_sites.items()},
        "location_source": dict(sorted(sources.items())),
        "sites_seen_in_more_than_one_cell": {"sites": moved, "of_sites_with_a_position": len(cells_of), "share": share(moved, len(cells_of))},
        "cells": {"with_a_site": len(in_cell), "with_at_least_min_sites": len(big), "min_sites": min_sites, "sites_in_those_cells": in_big, "share_of_placed_sites": share(in_big, len(cells_of))},
        "blocks": {"with_a_site": len(in_block), "with_at_least_min_sites": len(big_blocks), "min_sites": min_sites, "sites_in_those_blocks": in_big_blocks,
                   "share_of_placed_sites": share(in_big_blocks, len(cells_of))},
        "observed_on_another_day": other_day,
        "received_after_observed_seconds": {"median": statistics.median(lags) if lags else None, "largest": max(lags) if lags else None,
                                            "over_one_hour": sum(v > 3600 for v in lags), "negative": sum(v < 0 for v in lags)},
        "usage_keys": usage,
        "usage_keys_by_kind": by_kind, "heartbeat_sites_by_kind": dict(sorted(sites_by_kind.items())),
        "heartbeat_sites_with_usage": None if usage is None else {"sites": usage["with_a_heartbeat"], "of_sites": len(per_site), "share": share(usage["with_a_heartbeat"], len(per_site))},
        "heartbeats_per_site": {"median": statistics.median(counts) if counts else None, "largest": counts[-1] if counts else None},
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description="Deflate geography: offline reader, two joins, opt-in probe.")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("probe", help="print what the metadata probe would request; contacts nothing without --allow-network")
    p.add_argument("--allow-network", action="store_true", help="really contact the public catalog (metadata only)")
    p.add_argument("--out", help="private folder outside the repository for the verification record")
    sub.add_parser("plan", help="print the bounded development-only pilot plan")
    so = sub.add_parser("sign-off", help="show the three checks a person has to confirm before a real table is opened; signs only with --confirm, at a keyboard")
    so.add_argument("--record", required=True, help="the verification record the probe wrote, in its private folder")
    so.add_argument("--confirm", action="store_true", help="ask for each confirmation and write the signed record beside the probe's")
    d = sub.add_parser("days", help="read a saved manifest list (a local file; no network) and say whether the table holds the days asked for")
    d.add_argument("--manifest-list", required=True, help="a manifest list file already saved in a private folder")
    d.add_argument("--first", default=PILOT_DAYS[0])
    d.add_argument("--last", default=PILOT_DAYS[1])
    f = sub.add_parser("fixture", help="run both joins on the invented fixture and print totals")
    f.add_argument("--folder", default=str(FIXTURE))
    g = sub.add_parser("gaps", help="print the reporting gaps found in the invented fixture")
    g.add_argument("--folder", default=str(FIXTURE))
    sub.add_parser("example-plan", help="print the invented planner inputs (decision-time only) for research/geo.js")
    args = parser.parse_args(argv)
    if args.command == "probe":
        result = probe(args.allow_network, args.out)
        if not args.allow_network:
            print("No network was used. With --allow-network this command would make these requests and nothing else:")
            for r in result["requests"]:
                print("  %s %s\n      %s" % (r["method"], r["url"], r["asks_for"]))
            print("It would write: " + result["would_write"])
            print("Found by the probe of " + PROBE_RAN + " (metadata only):")
            for line in KNOWN:
                print("  - " + line)
            print("Documented, not verified:")
            for line in result["documented_not_verified"]:
                print("  - " + line)
            return 0
        print(json.dumps({k: result[k] for k in ("record", "checked", "metadata_bytes", "differs_from_assumed", "pilot_held", "sizing", "failures")}, indent=1))
        if "SSLCertVerificationError" in result["failures"].values():
            print("This Python could not verify the catalog's certificate. Nothing was received. Point SSL_CERT_FILE at a certificate list this machine trusts and run again. Do not switch verification off.")
        elif result["failures"]:
            print("Nothing was received from: " + ", ".join(sorted(result["failures"])) + ".")
    elif args.command == "plan":
        print(json.dumps(PILOT, indent=1))
    elif args.command == "sign-off":
        if args.confirm and not at_a_keyboard():
            raise Refused("A sign-off is typed by a person at a keyboard. Nothing was signed.")
        answers = {}
        for n, (check, c) in enumerate(SIGN_OFF.items(), 1):
            print("\n%d. %s\n   %s\n   Evidence:" % (n, check, c["statement"]))
            for line in c["evidence"]:
                print("   - " + line)
            print("   Not shown: " + c["not_shown"])
            if args.confirm:
                answers[check] = input('   Type "I confirm %s" to confirm, or press Return to stop: ' % check)
                if answers[check] != "I confirm " + check:
                    raise Refused("Not confirmed: " + check + ". Nothing was written.")
        if not args.confirm:
            print("\nNothing was signed. To sign, run the same command with --confirm.")
            return 0
        sign_off(args.record, answers, input("\n   Your name: "))
        print("Signed for %s to %s. The record is " % SIGN_OFF_DAYS + SIGNED_NAME + ", beside the probe's own.")
    elif args.command == "days":
        try:
            from fastavro import reader
        except ImportError:
            print("Reading a manifest list needs the fastavro package, which this Python does not have. Nothing was read.")
            return 1
        with open(args.manifest_list, "rb") as f:
            print(json.dumps(days_held(reader(f), args.first, args.last), indent=1))
    elif args.command == "example-plan":
        print(json.dumps(example_plan_inputs(), separators=(",", ":")))
    else:
        source = load(args.folder)
        if not source.invented:
            raise SystemExit("This command prints site-level rows, so it only runs on the invented fixture.")
        if args.command == "gaps":
            print(json.dumps({"invented": True, "days": source.days, "usage_ok": source.usage_ok,
                              "sites": [{"id": s, "bytes": source.bytes[s]} for s in sorted(source.bytes)],
                              "gaps": find_gaps(source)}, separators=(",", ":")))
        else:
            declared = source.declared
            first = source.day_index(declared["period"]["first_day"])
            view = source.as_of(first)
            grouping = group(view)
            print(json.dumps({"invented": True, "stats": source.stats, "eligible": len(grouping.eligible), "grouping": grouping.totals(),
                              "sensitivity": [{"freshnessDays": r["freshnessDays"], **{c: r["totals"][c]["sites"] for c in CATEGORIES}} for r in sensitivity(view, grouping.eligible)]}, indent=1))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except GeoError as stop:
        sys.exit(str(stop))
