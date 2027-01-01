"""Checks for the decoder of the sealed days (pipeline/decode.py). No network, no real file.

    python pipeline/test_decode.py

EVERYTHING HERE IS INVENTED. The hotspots, the traffic, the payments, the
snapshot numbers, the salt, the approval and the sealed files are all made by
this file, in a temporary copy of the project. Nothing reads the real cache,
the real sealed block or the real approval record, and nothing is written into
the project.

Written 2026-12-30 for engineering gate 4 (source custody). The tests were
written and run before pipeline/decode.py existed.

This file is also where the rehearsal gets its invented source from:

    python pipeline/test_decode.py invent FOLDER [--sites N] [--seed N] [--no-usage DAY]

builds invented raw files, an invented sealed generation with its ledger, the
invented saved days before the block and an invented salt inside FOLDER, which
must be a copy of the project (research/rehearsal.js makes one).
"""
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
import hashlib
import io
import json
import math
import os
import random
import shutil
import subprocess
import sys
import tempfile
import unittest

import pyarrow as pa
import pyarrow.parquet as pq

sys.path.insert(0, str(Path(__file__).parent))
import authorize
import decode
import history
import panel
import seal
import source

ROOT = Path(__file__).resolve().parent.parent
UTC = timezone.utc
FIRST, LAST = history.RESERVED
BEFORE = FIRST - timedelta(days=57)          # the first day a decision on October 5 looks back to
NOTE = "INVENTED FILES, made by pipeline/test_decode.py for tests and rehearsals. Not Helium data."
SALT = b"invented salt for tests and rehearsals only"
PINS = {t: {"id": f"invented{n}", "manifest_list": f"s3://{source.BUCKET}/{t}/invented-list.avro"} for n, t in enumerate(history.TABLES, 1)}
GENERATION = history.generation({t: PINS[t]["id"] for t in history.TABLES})
SIDE = dict(zip(history.TABLES, history.SIDES))


class InventedHelium:
    """An invented source. Every hotspot, byte count and payment is made up.

    Each site has a level of its own, a weekday rhythm and day-to-day noise.
    Now and then a report arrives a day or two late, or is corrected by a
    second, later report. `no_usage` and `no_rewards` are days with no file
    for that table. `double_pay` days list one payment twice, which fails a
    check. `split` days carry their usage in two files."""

    def __init__(self, sites=12, seed=1, no_usage=(), no_rewards=(), double_pay=(), split=()):
        self.sites, self.seed = sites, seed
        self.gaps = {"usage": set(no_usage), "rewards": set(no_rewards)}
        self.double_pay, self.split, self.made, self.asked = set(double_pay), set(split), {}, []
        draw = random.Random(f"invented-levels-{seed}")
        self.levels = [3e9 * math.exp(1.1 * draw.gauss(0, 1)) for _ in range(sites)]

    def key(self, i):
        return f"invented-hotspot-{i:04d}"

    def rows(self, table, day):
        draw = random.Random(f"invented-{self.seed}-{day}")
        t0 = datetime.fromisoformat(day).replace(tzinfo=UTC)
        t1, weekday = t0 + timedelta(days=1), (1, 1, 1, 1, 1.05, 0.9, 0.85)[t0.weekday()]
        usage, rewards = [], []
        for i, level in enumerate(self.levels):
            if draw.random() < 0.02:                       # no report from this site today
                continue
            amount = int(level * weekday * math.exp(0.35 * draw.gauss(0, 1)))
            late = draw.random()
            received = t1 + timedelta(hours=30 if late < 0.03 else 0)
            usage.append(dict(hotspot_pubkey=self.key(i), epoch_start_timestamp=t0, epoch_end_timestamp=t1,
                              received_timestamp=received, rewarded_bytes_transferred_total=amount))
            if 0.03 <= late < 0.06:                         # a corrected report, two and a half days after the day ended
                usage.append({**usage[-1], "received_timestamp": t1 + timedelta(hours=60),
                              "rewarded_bytes_transferred_total": amount + 1 + i})
            rewards.append(dict(hotspot_key=self.key(i), start_period=t0, end_period=t1, dc_transfer_reward=amount // 50_000,
                                rewardable_bytes=amount, price=20_000_000))
        if day in self.double_pay and rewards:
            rewards.append(rewards[0])
        return usage if table == history.USAGE_TABLE else rewards

    def parts(self, table, day):
        """[(address, bytes)] for one table and day."""
        if (table, day) not in self.made:
            rows, side = self.rows(table, day), SIDE[table]
            cuts = [rows] if not (side == "usage" and day in self.split) else [rows[: len(rows) // 2], rows[len(rows) // 2:]]
            self.made[table, day] = [] if day in self.gaps[side] else [
                (f"s3://{source.BUCKET}/{table}/invented/{day}-{n}.parquet", self.parquet(cut)) for n, cut in enumerate(cuts)]
        return self.made[table, day]

    @staticmethod
    def parquet(rows):
        out = io.BytesIO()
        pq.write_table(pa.Table.from_pylist(rows), out)
        return out.getvalue()

    def index(self, table, snap, days, allow_missing=False):
        if snap != PINS[table]:
            raise OSError("not the invented snapshot")
        return {day: [(address, len(body)) for address, body in self.parts(table, day)] for day in days}

    def get_file(self, uri, size=None):
        self.asked.append(uri)
        table = next(t for t in history.TABLES if uri.startswith(f"s3://{source.BUCKET}/{t}/invented/"))
        body = dict(self.parts(table, uri.rsplit("/", 1)[1][:10]))[uri]
        if size is not None and len(body) != size:
            raise OSError("File size mismatch")
        return body


@contextmanager
def in_project(root):
    """Point every path this code derives from the project at `root` instead."""
    root = Path(root).resolve()
    with patch.object(source, "CACHE", root / ".cache"), patch.object(history, "OUT", root / ".cache" / "history"), \
         patch.object(history, "SUMMARY", root / "pipeline" / "history.json"), patch.object(seal, "SUMMARY", root / "pipeline" / "sealed.json"), \
         patch.object(authorize, "ROOT", root):
        yield root


def invent(root, start=BEFORE, **options):
    """Fill `root` with an invented source: saved days before the block, the block as sealed files with a ledger,
    the two pin files and a salt. Uses the project's own history.py and seal.py, with the network replaced."""
    root = Path(root).resolve()
    # The project, and any whole copy of it, has its pin files (and usually a git folder and a cache). A copy made
    # for a test or a rehearsal takes the code only, so it has none of them. Nothing that exists is ever overwritten.
    if any((root / name).exists() for name in (".git", "pipeline/snapshots.json", "pipeline/sealed.json", ".cache")):
        raise ValueError("Invented files are never written into the project, or over pins or a cache that are already there. Give a fresh copy.")
    helium = InventedHelium(**options)
    (root / "pipeline").mkdir(parents=True, exist_ok=True)
    with in_project(root), patch.object(source, "index", helium.index), patch.object(source, "get_file", helium.get_file), patch("builtins.print"):
        history.run(start, FIRST - timedelta(days=1), named=PINS, save=False)
        seal.fetch(PINS, FIRST, LAST, today=date(2026, 12, 29))
    ledger_file = root / ".cache" / "sealed" / f"{GENERATION}.json"
    ledger_file.write_text(json.dumps({**json.loads(ledger_file.read_text()), "note": NOTE}, indent=1) + "\n")
    summary = root / "pipeline" / "sealed.json"
    summary.write_text(json.dumps({**json.loads(summary.read_text()), "what": NOTE}, indent=1) + "\n")
    (root / "pipeline" / "snapshots.json").write_text(json.dumps(PINS, indent=2) + "\n")
    (root / ".cache" / "panel.salt").write_bytes(SALT)
    return {"helium": helium, "generation": GENERATION, "sealed": root / ".cache" / "sealed" / GENERATION, "ledger": ledger_file,
            "salt": root / ".cache" / "panel.salt", "identity": panel.identity(SALT)}


def copy_of_the_project(folder):
    """The files a specification is built from, and nothing private: no cache, no receipt, and an empty approval record."""
    for part, patterns in {"dist": ["*.js"], "research": ["*.js", "*.json"], "pipeline": ["*.py"]}.items():
        (folder / part).mkdir(parents=True)
        for pattern in patterns:
            for file in (ROOT / part).glob(pattern):
                shutil.copy(file, folder / part / file.name)
    (folder / "research" / "approvals.json").write_text(json.dumps({"format": "signal-approvals-1", "approvals": []}) + "\n")
    return folder


def node(root, script, *args):
    out = subprocess.run(["node", "-e", script, *args], cwd=root, capture_output=True, text=True)
    if out.returncode:
        raise AssertionError(out.stderr[-2000:])
    return json.loads(out.stdout)


RESERVE = """const K = require('./research/confirm.js'), E = require('./research/evaluate.js'), spec = E.proposedSpec(process.argv[1]);
const held = K.reserve(spec, {authorization: {spec: spec.sha, phrase: E.PHRASE}});
console.log(JSON.stringify({...held, spec: spec.sha}));"""

PREFLIGHT = """const fs = require('fs'), L = require('./research/lib.js'), W = require('./research/walkforward.js'), E = require('./research/evaluate.js');
const [file, identity, reservation] = process.argv.slice(1), raw = JSON.parse(fs.readFileSync(file, 'utf8')), spec = E.proposedSpec(identity);
const gate = {authorization: {spec: spec.sha, phrase: E.PHRASE}}, out = {};
const attempt = (change, reservedAs = reservation) => {
  const copy = JSON.parse(JSON.stringify(raw)); change(copy);
  try { E.preflight(W.loadPanel(copy), spec, {...gate, reservedAs}); return 'passed'; } catch (e) { return e.refusal ? e.message : 'NOT A REFUSAL: ' + e.stack; }
};
const panel = W.loadPanel(raw), custody = E.custodyOf(panel);
out.problems = custody.problems; out.receipt = custody.receipt; out.pinned = E.pinnedSource().receipt;
out.contents = E.contentsSha(panel); out.sameSource = L.digest(E.expectedSource(panel)) === L.digest(E.pinnedSource());
out.code = E.CODE.filter(f => f.startsWith('pipeline/'));
out.asExported = attempt(() => {});
out.noReservation = attempt(() => {}, null);
out.otherReservation = attempt(() => {}, '0'.repeat(64));
out.oneValueChanged = attempt(p => { const s = p.sites.find(s => s.bytes[70] !== null); s.bytes[70] += 1; });
out.oneArrivalChanged = attempt(p => { const s = p.sites.find(s => s.bytes[70] !== null); s.arrived[70] += 1; });
out.aSiteRemoved = attempt(p => { p.sites.pop(); });
out.noCustody = attempt(p => { delete p.provenance.custody; });
out.claimOnly = attempt(p => { delete p.provenance.custody; p.provenance.receipt = out.pinned; });
out.oneInputChecksumChanged = attempt(p => { p.provenance.custody.inputs[3].sha256 = 'f'.repeat(64); });
out.oneInputDropped = attempt(p => { p.provenance.custody.inputs.pop(); });
out.oneInputSizeChanged = attempt(p => { p.provenance.custody.inputs[0].bytes += 1; });
out.dayRelabelled = attempt(p => { const c = p.provenance.custody; c.days[60][1] = c.days[60][1] === 'complete' ? 'rewards only' : 'complete'; p.provenance.days_sha256 = E.daysSha(c.days); });
out.daysChecksumOnly = attempt(p => { p.provenance.days_sha256 = '0'.repeat(64); });
out.otherSpecification = attempt(p => { p.provenance.custody.spec = '0'.repeat(64); });
out.otherDecoder = attempt(p => { p.provenance.custody.transformations['pipeline/decode.py'] = '0'.repeat(64); });
out.otherSalt = attempt(p => { p.provenance.custody.salt = 'someone-else'; });
console.log(JSON.stringify(out));"""


def sha256(data):
    return hashlib.sha256(data).hexdigest()


class Decoder(unittest.TestCase):
    """Every test gets its own copy of an invented project, with the sealed folder locked as seal.py leaves it."""

    @classmethod
    def setUpClass(cls):
        cls.template = tempfile.TemporaryDirectory()
        made = invent(copy_of_the_project(Path(cls.template.name) / "project"),
                      sites=12, no_rewards=("2026-10-07",), double_pay=("2026-09-20", "2026-10-13"), no_usage=("2026-12-18",),
                      split=("2026-09-01", "2026-10-06", "2026-11-11"))
        cls.helium, cls.identity = made["helium"], made["identity"]
        os.chmod(made["sealed"], 0o700)                    # so the template can be copied; each copy is locked again

    @classmethod
    def tearDownClass(cls):
        cls.template.cleanup()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve() / "project"
        shutil.copytree(Path(self.template.name) / "project", self.root)
        self.cache = self.root / ".cache"
        self.sealed, self.ledger, self.salt = self.cache / "sealed" / GENERATION, self.cache / "sealed" / f"{GENERATION}.json", self.cache / "panel.salt"
        self.receipts = self.root / "research" / "receipts"
        os.chmod(self.sealed, 0o000)
        self.addCleanup(lambda: os.chmod(self.sealed, 0o700) if self.sealed.exists() else None)
        project = in_project(self.root)
        project.__enter__()
        self.addCleanup(project.__exit__, None, None, None)
        quiet = patch("builtins.print")
        quiet.start()
        self.addCleanup(quiet.stop)
        self.spec = authorize.built_today(self.root, self.identity)["sha"]

    # -- helpers

    def approve(self, **more):
        record = {"format": "signal-approvals-1", "approvals": [{"spec": self.spec, "actor": "invented reviewer (not a person)", "date": "2026-12-30", **more}]}
        (self.root / "research" / "approvals.json").write_text(json.dumps(record))

    def ready(self):
        """An approval, a reserved run record and a grant: everything a decode needs."""
        self.approve()
        held = node(self.root, RESERVE, self.identity)
        return authorize.grant(self.spec, authorize.PHRASE, root=self.root, salt=self.salt), held

    def decode(self, made, held, **more):
        return decode.run(made, self.sealed, self.ledger, held["record"], **more)

    @contextmanager
    def open_folder(self):
        os.chmod(self.sealed, 0o700)
        try:
            yield
        finally:
            os.chmod(self.sealed, 0o000)

    def file_of(self, day, side, part=0):
        return self.sealed / side / f"{day}-{part}.parquet"

    def overwrite(self, path, data):
        with self.open_folder():
            if path.exists():
                os.chmod(path, 0o600)
            path.write_bytes(data)
            os.chmod(path, 0o400)

    def read(self, path):
        with self.open_folder():
            return path.read_bytes()

    def left_behind(self):
        """What a decode leaves outside the sealed folder: its record and its panel."""
        records = sorted(p.name for p in self.receipts.glob("*.decode.json"))
        panels = sorted(p.name for p in (self.cache / "reserved").rglob("*") if p.is_file()) if (self.cache / "reserved").exists() else []
        return records, panels

    def refused(self, why, made, held, **more):
        """A refusal reads no row, leaves no record and no panel, locks the folder again and uses nothing up."""
        with patch.object(history, "source_rows", side_effect=AssertionError("a row was read")), \
             patch.object(decode.pq, "read_table", side_effect=AssertionError("a saved day was read")):
            with self.assertRaisesRegex(authorize.Closed, why):
                self.decode(made, held, **more)
        self.assertEqual(self.left_behind(), ([], []))
        self.assertEqual(self.sealed.stat().st_mode & 0o777, 0)
        if isinstance(made, authorize.Authorization) and made.root == self.root:
            self.assertFalse(authorize.spent(made))

    # -- the gate

    def test_a_flag_is_not_an_authorization(self):
        self.approve()
        held = node(self.root, RESERVE, self.identity)
        for stand_in in (True, 1, "yes", None, {"spec": self.spec}, object()):
            self.refused("stay sealed", stand_in, held)
        self.assertEqual(self.sealed.stat().st_mode & 0o777, 0)                 # the folder was never even unlocked

    def test_invented_files_are_never_written_into_the_project(self):
        for target in (ROOT, self.root):                                       # the project, and a copy that already has a cache
            with self.assertRaisesRegex(ValueError, "never written into the project"):
                invent(target)

    def test_the_real_project_is_closed(self):
        # No patch here points at the real project: this only shows that its own gate refuses before anything is opened.
        with self.assertRaisesRegex(authorize.Closed, "has not been approved"):
            authorize.grant(self.spec, authorize.PHRASE)
        self.assertEqual(json.loads((ROOT / "research" / "approvals.json").read_text())["approvals"], [])
        self.assertFalse((ROOT / "research" / "receipts").exists())

    def test_a_grant_made_on_a_copy_of_the_project_opens_nothing_here(self):
        made, held = self.ready()
        elsewhere = Path(self.tmp.name).resolve() / "elsewhere"
        shutil.copytree(self.root, elsewhere, ignore=shutil.ignore_patterns(".cache"))
        other = authorize.grant(self.spec, authorize.PHRASE, root=elsewhere, salt=self.salt)       # a real grant, on another copy
        self.assertEqual(other.spec, made.spec)
        self.refused("copy of the project", other, held)
        self.decode(made, held)                                                 # the grant made here still works

    # -- what a decode records

    def test_it_decodes_the_invented_block_and_records_where_every_row_came_from(self):
        made, held = self.ready()
        ledger_bytes, ledger = self.ledger.read_bytes(), json.loads(self.ledger.read_text())
        out = self.decode(made, held)
        file = Path(out["panel"])
        self.assertIn(self.cache.resolve(), file.resolve().parents)             # private: inside the cache and nowhere else
        made_panel = json.loads(file.read_text())
        p, c = made_panel["provenance"], made_panel["provenance"]["custody"]
        self.assertEqual([made_panel["kind"], made_panel["days"][0], made_panel["days"][-1], len(made_panel["days"])],
                         ["history", BEFORE.isoformat(), LAST.isoformat(), 57 + 77])
        # The specification, the run record it was made under, and the ledger exactly as it was read.
        self.assertEqual([c["contract"], c["spec"], c["reservation"]], ["signal-custody-1", self.spec, held["hash"]])
        self.assertEqual(c["ledger_file_sha256"], sha256(ledger_bytes))
        self.assertEqual([p["generation"], p["snapshots"], c["sealed"]], [GENERATION, {t: PINS[t]["id"] for t in history.TABLES},
                                                                        {"start": FIRST.isoformat(), "end": LAST.isoformat()}])
        self.assertEqual(c["receipt"], seal.digest(ledger))
        self.assertEqual(c["note"], NOTE)                                       # invented data says so wherever it goes
        # Every sealed file, with the size and checksum of the bytes that were parsed.
        listed = sorted((e["day"], e["side"], e["part"], e["bytes"], e["sha256"]) for e in ledger["files"])
        self.assertEqual(sorted((e["day"], e["side"], e["part"], e["bytes"], e["sha256"]) for e in c["inputs"]), listed)
        self.assertEqual(len(listed), 77 * 2 - 2 + 2)                           # two gaps at the source, two days in two files
        for day, side, part, size, checksum in listed[::17]:
            body = self.read(self.file_of(day, side, part))
            self.assertEqual([len(body), sha256(body)], [size, checksum])
        # The panel's own contents, recomputed here from the file on disk.
        total = hashlib.sha256()
        for row in (made_panel["days"], made_panel["source"], made_panel["rewards"]):
            total.update((json.dumps(row, separators=(",", ":")) + "\n").encode())
        for site in made_panel["sites"]:
            earlier = sorted([e["day"], e["bytes"], e["arrived"]] for e in site["earlier"])
            total.update((json.dumps([site["id"], site["bytes"], site["arrived"], earlier], separators=(",", ":")) + "\n").encode())
        self.assertEqual([p["contents_sha256"], out["contents_sha256"]], [total.hexdigest()] * 2)
        self.assertEqual(p["days_sha256"], sha256(json.dumps(c["days"]).encode()))
        # The salt by its fingerprint only.
        self.assertEqual([p["identity"], c["salt"]], [panel.identity(SALT)] * 2)
        text = file.read_bytes()
        self.assertNotIn(SALT, text)
        self.assertNotIn(SALT.hex().encode(), text)
        self.assertNotIn(b"invented-hotspot-", text)                            # and sites by alias only
        # Every step that touched the rows, by the checksum of its file, and the versions it ran on.
        self.assertEqual(c["transformations"], {f"pipeline/{name}": sha256((self.root / "pipeline" / name).read_bytes()) for name in decode.TRANSFORMATIONS})
        self.assertEqual([c["versions"]["decoder"], c["versions"]["manifest"], c["versions"]["panel_format"], c["versions"]["pyarrow"]],
                         [decode.VERSION, history.VERSION, panel.FORMAT, pa.__version__])
        # The gaps at the source are gaps in the panel. Unknown, never zero.
        states = {day: state for day, state, _ in c["days"]}
        self.assertEqual([states["2026-10-07"], states["2026-10-13"], states["2026-12-18"], states["2026-10-05"], states["2026-09-20"]],
                         ["usage only", "usage only", "rewards only", "complete", "usage only"])
        dark = made_panel["days"].index("2026-12-18")
        self.assertFalse(made_panel["source"][dark])
        self.assertTrue(all(site["bytes"][dark] is None for site in made_panel["sites"]))
        # Left as it was found: locked. And the decode has a record of its own next to the run record.
        self.assertEqual(self.sealed.stat().st_mode & 0o777, 0)
        record = json.loads(Path(out["record"]).read_text())
        self.assertEqual([Path(out["record"]).name, record["state"], record["spec"], record["reservation"], record["contents_sha256"], record["panel_sha256"]],
                         [f"{self.spec}.decode.json", "complete", self.spec, held["hash"], p["contents_sha256"], sha256(text)])
        self.assertEqual(self.left_behind(), ([f"{self.spec}.decode.json"], [file.name]))      # and no day file is left over

    def test_the_same_raw_files_give_the_same_rows_on_the_development_path_and_in_the_decoder(self):
        table = {side: t for t, side in SIDE.items()}
        proof, saved = history.evidence(BEFORE, FIRST - timedelta(days=1), GENERATION)
        checked = 0
        for day in proof["days"]:
            bodies = {side: [body for _, body in self.helium.parts(table[side], day)] for side in history.SIDES}
            rows, why = decode.day_rows(day, bodies["usage"], bodies["rewards"])
            self.assertEqual(decode.state_of(why), proof["days"][day]["state"], day)
            with tempfile.TemporaryDirectory() as folder:
                decode.save_day(Path(folder) / "day.parquet", rows)
                self.assertEqual(decode.load_day(Path(folder) / "day.parquet"), saved[day], day)
            checked += len(rows)
        self.assertEqual(proof["days"]["2026-09-20"]["state"], "usage only")    # the day with a payment listed twice, on both paths
        self.assertGreater(checked, 57 * 10)
        self.assertTrue(any(len(row["reports"] or []) > 1 for rows in saved.values() for row in rows))       # corrected reports were among them
        # And as a whole panel: the days before the block are the same site rows the development export gives.
        made, held = self.ready()
        whole = json.loads(Path(self.decode(made, held)["panel"]).read_text())
        development = panel.build(BEFORE, FIRST - timedelta(days=1), GENERATION, SALT)
        ours = {site["id"]: site for site in whole["sites"]}
        for site in development["sites"]:
            self.assertEqual(ours[site["id"]]["bytes"][:57], site["bytes"])
            self.assertEqual(ours[site["id"]]["arrived"][:57], site["arrived"])
            self.assertEqual([e for e in ours[site["id"]]["earlier"] if e["day"] < 57], site["earlier"])
        self.assertEqual(whole["source"][:57], development["source"])

    def test_the_python_exporter_and_the_javascript_run_follow_one_contract(self):
        """ONE CONTRACT, checked across both languages: a panel built by the real exporter from invented files
        is read by the real JavaScript preflight. What it accepts and what it refuses is listed here."""
        made, held = self.ready()
        out = self.decode(made, held)
        seen = node(self.root, PREFLIGHT, str(out["panel"]), self.identity, held["hash"])
        pinned = json.loads((self.root / "pipeline" / "sealed.json").read_text())["ledger_sha256"]
        self.assertEqual(seen["problems"], [])
        self.assertEqual([seen["receipt"], seen["pinned"]], [pinned, pinned])   # computed from the verified inputs = pinned in the project
        self.assertEqual(seen["contents"], out["contents_sha256"])             # both languages hash the same rows to the same value
        self.assertTrue(seen["sameSource"])
        self.assertEqual(seen["code"], [f"pipeline/{name}" for name in decode.TRANSFORMATIONS])     # both name the same Python steps
        self.assertEqual(seen["asExported"], "passed")
        for case, why in {
                "noReservation": "run record is reserved first", "otherReservation": "not decoded under this run record",
                "oneValueChanged": "contents are not the contents the exporter hashed", "oneArrivalChanged": "contents are not the contents",
                "aSiteRemoved": "contents are not the contents", "noCustody": "carries no custody record", "claimOnly": "carries no custody record",
                "oneInputChecksumChanged": "does not carry the checksum of its own sealed files", "oneInputDropped": "does not carry the checksum of its own sealed files",
                "oneInputSizeChanged": "does not carry the checksum of its own sealed files", "dayRelabelled": "marked differently in the panel",
                "daysChecksumOnly": "days_sha256 is not the checksum", "otherSpecification": "decoded under a different specification",
                "otherDecoder": "decoded by a different pipeline/decode.py", "otherSalt": "different sampling identity"}.items():
            self.assertRegex(seen[case], why, case)
            self.assertIn("Nothing was read.", seen[case], case)

    # -- refusals

    def test_every_file_is_checked_against_the_ledger_before_any_row_is_read(self):
        made, held = self.ready()
        last = self.file_of(LAST.isoformat(), "rewards")                        # the very last file in the block
        good = self.read(last)
        self.overwrite(last, good[:-9] + bytes([good[-9] ^ 1]) + good[-8:])     # one bit, same size
        self.refused("2026-12-20 rewards .* is not the file the ledger lists", made, held)
        self.overwrite(last, good + b"\0")                                      # one byte longer
        self.refused("2026-12-20 rewards .* is not the file the ledger lists", made, held)
        self.overwrite(last, good)
        first = self.file_of(FIRST.isoformat(), "usage")
        with self.open_folder():
            first.rename(first.with_suffix(".gone"))
        self.refused("is not a file the ledger lists|2026-10-05 usage .* is missing", made, held)
        with self.open_folder():
            first.with_suffix(".gone").rename(first)
        # Put right, the same authorization and the same reservation still decode: a refusal used nothing up.
        reads = []
        rows = history.source_rows
        with patch.object(history, "source_rows", side_effect=lambda *a: reads.append(a[2]) or rows(*a)):
            self.decode(made, held)
        self.assertEqual(len(reads), 77 * 2 - 2)

    def test_a_missing_file_and_an_extra_file_are_refused(self):
        made, held = self.ready()
        victim = self.file_of("2026-11-11", "usage", 1)                         # the second file of a day that has two
        body = self.read(victim)
        with self.open_folder():
            victim.unlink()
        self.refused("2026-11-11 usage part 1 is missing", made, held)
        self.overwrite(victim, body)
        for extra in (self.sealed / "usage" / "2026-11-12-1.parquet", self.sealed / "usage" / "notes.txt", self.sealed / "rewards" / "2026-10-07-0.parquet",
                      self.sealed / "third" / "2026-11-12-0.parquet", self.sealed / "loose.parquet"):
            with self.open_folder():
                extra.parent.mkdir(exist_ok=True)
                extra.write_bytes(body)
            self.refused("is not a file the ledger lists", made, held)
            with self.open_folder():
                extra.unlink()
                if extra.parent.name == "third":
                    extra.parent.rmdir()
        with self.open_folder():
            (self.sealed / "usage" / "deeper").mkdir()
        self.refused("is not a file the ledger lists", made, held)
        with self.open_folder():
            (self.sealed / "usage" / "deeper").rmdir()
            os.symlink(self.file_of("2026-11-11", "usage", 0), self.sealed / "usage" / "2026-11-13-7.parquet")
        self.refused("is not a file the ledger lists", made, held)

    def test_a_ledger_that_is_not_the_pinned_one_is_refused(self):
        made, held = self.ready()
        text, ledger = self.ledger.read_text(), json.loads(self.ledger.read_text())
        rewrite = lambda change: self.ledger.write_text(json.dumps(change(json.loads(text)), indent=1) + "\n")
        victim = self.file_of("2026-10-20", "usage")
        body = self.read(victim)
        # A file swapped for another, with the ledger edited to match it: every file agrees with the ledger, and the ledger is wrong.
        other = body[:-9] + bytes([body[-9] ^ 1]) + body[-8:]
        self.overwrite(victim, other)
        rewrite(lambda l: {**l, "files": [{**e, "sha256": sha256(other)} if (e["day"], e["side"]) == ("2026-10-20", "usage") else e for e in l["files"]]})
        self.refused("ledger is not the one the approved specification pins", made, held)
        self.overwrite(victim, body)
        # A day's files dropped from the ledger and from the folder together.
        with self.open_folder():
            victim.rename(self.root / "taken.parquet")
        rewrite(lambda l: {**l, "files": [e for e in l["files"] if (e["day"], e["side"]) != ("2026-10-20", "usage")]})
        self.refused("ledger is not the one the approved specification pins", made, held)
        with self.open_folder():
            (self.root / "taken.parquet").rename(victim)
        # A file listed twice, a file outside the block, a malformed entry, and a ledger that is not JSON at all.
        rewrite(lambda l: {**l, "files": l["files"] + [l["files"][0]]})
        self.refused("ledger lists a file twice", made, held)                    # named for what it is, before the receipt is even compared
        rewrite(lambda l: {**l, "files": [{**l["files"][0], "day": "2026-10-04"}] + l["files"][1:]})
        self.refused("ledger is malformed", made, held)
        rewrite(lambda l: {**l, "files": [{**l["files"][0], "part": "../../x"}] + l["files"][1:]})
        self.refused("ledger is malformed", made, held)
        self.ledger.write_text(text[: len(text) // 2])
        self.refused("ledger is malformed", made, held)
        self.ledger.unlink()
        self.refused("ledger could not be read", made, held)
        # The project's own summary of the sealed files no longer agrees with the approved specification.
        self.ledger.write_text(text)
        summary = self.root / "pipeline" / "sealed.json"
        kept = summary.read_text()
        summary.write_text(json.dumps({**json.loads(kept), "ledger_sha256": "0" * 64}))
        self.refused("no longer builds the specification", made, held)
        summary.write_text(kept)
        self.assertEqual(seal.digest(ledger), authorize.pinned(made)["receipt"])
        self.decode(made, held)

    def test_another_generation_or_another_folder_is_refused(self):
        made, held = self.ready()
        # The same files under another generation's name, with its own ledger beside it.
        twin, twin_ledger = self.sealed.with_name("uother1-rother2"), self.ledger.with_name("uother1-rother2.json")
        with self.open_folder():
            shutil.copytree(self.sealed, twin)
        shutil.copy(self.ledger, twin_ledger)
        with self.assertRaisesRegex(authorize.Closed, "not the generation the approved specification pins"):
            decode.run(made, twin, twin_ledger, held["record"])
        # The right ledger name with snapshot numbers that are not the pinned ones.
        text = self.ledger.read_text()
        self.ledger.write_text(json.dumps({**json.loads(text), "snapshots": {t: "9" for t in history.TABLES}}))
        self.refused("not the generation the approved specification pins", made, held)
        self.ledger.write_text(text)
        # A ledger from somewhere else, and a look-alike sealed folder outside the cache.
        with self.assertRaisesRegex(authorize.Closed, "ledger of this sealed folder"):
            decode.run(made, self.sealed, twin_ledger, held["record"])
        outside = self.root / "sealed-copy" / GENERATION
        with self.open_folder():
            shutil.copytree(self.sealed, outside)
        shutil.copy(self.ledger, outside.with_name(f"{GENERATION}.json"))
        with self.assertRaisesRegex(authorize.Closed, "not the sealed folder of this project"):
            decode.run(made, outside, outside.with_name(f"{GENERATION}.json"), held["record"])
        self.assertEqual(self.left_behind(), ([], []))
        self.assertFalse(authorize.spent(made))

    def test_saved_days_that_come_from_other_snapshots_are_refused(self):
        made, held = self.ready()
        # history.load_manifest() already ties a generation's name to its snapshot numbers, so this cannot happen
        # through the files alone. The decoder checks it anyway; the saved-day reader is made to say otherwise here.
        real = history.evidence_days

        def from_elsewhere(*args, **more):
            proof, days = real(*args, **more)
            return {**proof, "snapshots": {table: "9" for table in history.TABLES}}, days
        with patch.object(history, "evidence_days", from_elsewhere):
            self.refused("saved days before the block come from other snapshots", made, held)
        # And saved days that fail their own checksums are named, not skipped.
        with patch.object(history, "evidence_days", side_effect=ValueError("No generation called that.")):
            self.refused("saved days before the block cannot be used. No generation called that", made, held)

    def test_an_authorization_for_a_different_specification_is_refused(self):
        made, held = self.ready()
        record = Path(held["record"])
        head = json.loads(record.read_text())
        # A run record of some other specification.
        other = record.with_name("0" * 64 + ".jsonl")
        other.write_text(json.dumps({**head, "spec": "0" * 64}) + "\n")
        with self.assertRaisesRegex(authorize.Closed, "run record is not a reservation of the approved specification"):
            decode.run(made, self.sealed, self.ledger, other)
        other.unlink()
        # The right name, but the entry inside names another specification; then a record that has already moved on; then none at all.
        kept = record.read_text()
        record.write_text(json.dumps({**head, "spec": "0" * 64}) + "\n")
        self.refused("run record is not a reservation of the approved specification", made, held)
        record.write_text(kept + json.dumps({"type": "opened", "spec": self.spec}) + "\n")
        self.refused("has already been used by a run", made, held)
        record.write_text(json.dumps({**head, "type": "released"}) + "\n")
        self.refused("run record is not a reservation", made, held)
        record.write_text(kept)
        with self.assertRaisesRegex(authorize.Closed, "run record is not a reservation|could not be read"):
            decode.run(made, self.sealed, self.ledger, self.receipts / "missing.jsonl")
        with self.assertRaisesRegex(authorize.Closed, "not in the receipt folder of this project"):
            shutil.copy(record, self.root / record.name)
            decode.run(made, self.sealed, self.ledger, self.root / record.name)
        # The project changes after the grant: the authorization is for a specification the project no longer builds.
        code = self.root / "research" / "paired.js"
        before = code.read_bytes()
        code.write_bytes(before + b"\n// one more line\n")
        self.refused("no longer builds the specification", made, held)
        code.write_bytes(before)
        # A salt that is not the approved sample.
        other_salt = self.root / "other.salt"
        other_salt.write_bytes(b"another invented salt")
        self.refused("salt is not the sampling identity", made, held, salt=other_salt)
        self.decode(made, held)

    def test_a_second_decode_under_the_same_authorization_is_refused(self):
        made, held = self.ready()
        first = self.decode(made, held)
        kept = (Path(first["panel"]).read_bytes(), Path(first["record"]).read_bytes())
        with patch.object(history, "source_rows", side_effect=AssertionError("a row was read")):
            with self.assertRaisesRegex(authorize.Closed, "already been used for one decode"):
                self.decode(made, held)
            # A fresh grant for the same specification is a new authorization, but the run record has been decoded under once already.
            again = authorize.grant(self.spec, authorize.PHRASE, root=self.root, salt=self.salt)
            with self.assertRaisesRegex(authorize.Closed, "has already been decoded under once"):
                self.decode(again, held)
            self.assertFalse(authorize.spent(again))
            # Not even into another file.
            with self.assertRaisesRegex(authorize.Closed, "has already been decoded under once"):
                self.decode(again, held, out=self.cache / "reserved" / "second.json")
        self.assertEqual((Path(first["panel"]).read_bytes(), Path(first["record"]).read_bytes()), kept)
        self.assertEqual(self.sealed.stat().st_mode & 0o777, 0)

    def test_a_decode_that_stops_part_way_is_not_repeated(self):
        made, held = self.ready()
        calls, rows = [], history.source_rows

        def breaks(parts, columns, day):
            calls.append(day)
            if len(calls) == 40:
                raise RuntimeError("invented crash while decoding")
            return rows(parts, columns, day)
        with patch.object(history, "source_rows", side_effect=breaks):
            with self.assertRaisesRegex(RuntimeError, "invented crash"):
                self.decode(made, held)
        records, panels = self.left_behind()
        self.assertEqual([records, panels], [[f"{self.spec}.decode.json"], []])      # the record stays, no panel, no day file
        self.assertEqual(json.loads((self.receipts / records[0]).read_text())["state"], "started")
        self.assertEqual(self.sealed.stat().st_mode & 0o777, 0)
        again = authorize.grant(self.spec, authorize.PHRASE, root=self.root, salt=self.salt)
        with self.assertRaisesRegex(authorize.Closed, "has already been decoded under once"):
            self.decode(again, held)

    def test_a_file_that_changes_after_the_first_check_is_caught_at_the_second(self):
        made, held = self.ready()
        victim = self.file_of("2026-11-20", "usage")
        body = self.read(victim)
        self.overwrite(victim, body[:-9] + bytes([body[-9] ^ 1]) + body[-8:])
        # The first check is switched off here, to stand for a file that changed between the two readings.
        with patch.object(decode, "verify", lambda folder, ledger: None):
            with self.assertRaisesRegex(authorize.Closed, "2026-11-20 usage part 0 changed while the block was being decoded"):
                self.decode(made, held)
        records, panels = self.left_behind()
        self.assertEqual([records, panels], [[f"{self.spec}.decode.json"], []])      # claimed, so not repeated; and no panel
        self.assertEqual(self.sealed.stat().st_mode & 0o777, 0)

    def test_the_panel_is_only_written_inside_the_cache(self):
        made, held = self.ready()
        self.refused("only be written inside", made, held, out=self.root / "panel.json")
        self.refused("only be written inside", made, held, out=self.cache / ".." / "panel.json")

    def test_the_command_line_has_no_plain_switch_and_names_no_default_approval(self):
        text = (ROOT / "pipeline" / "decode.py").read_text()
        for word in ("--force", "--yes", "include_reserved", "--skip"):
            self.assertNotIn(word, text)
        out = subprocess.run([sys.executable, str(ROOT / "pipeline" / "decode.py")], capture_output=True, text=True)
        self.assertNotEqual(out.returncode, 0)                                  # nothing happens without a specification, a phrase and a run record
        self.assertIn("--spec", out.stderr)


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "invent":
        import argparse
        parser = argparse.ArgumentParser(description="Fill a copy of the project with an invented source. Not Helium data.")
        parser.add_argument("step")
        parser.add_argument("folder", type=Path)
        parser.add_argument("--sites", type=int, default=420)
        parser.add_argument("--seed", type=int, default=1)
        parser.add_argument("--no-usage", action="append", default=[], metavar="DAY")
        args = parser.parse_args()
        made = invent(args.folder, sites=args.sites, seed=args.seed, no_usage=tuple(args.no_usage))
        print(json.dumps({"note": NOTE, "generation": made["generation"], "sealed": str(made["sealed"]), "ledger": str(made["ledger"]),
                          "salt": str(made["salt"]), "identity": made["identity"]}))
    else:
        unittest.main()
