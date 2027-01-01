"""Checks for the gate in front of the reserved days. No network, no real approval.

    python pipeline/test_authorize.py

Added for the second independent review, 2026-12-30. Before it, the reserved
days were guarded by a plain True/False flag (`include_reserved=True`), which
anything could pass. Every approval, salt and specification here is made up,
and lives in a temporary copy of the project.
"""
from datetime import date
from pathlib import Path
from unittest.mock import patch
import json
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parent))
import authorize
import history
import panel
import source

ROOT = Path(__file__).resolve().parent.parent
SALT = b"made-up salt 16b."


def copy_of_the_project(folder):
    """The files a specification is built from, and nothing private.
    Changed 2026-12-30 (custody gate): the specification checksum now binds the
    Python files between the sealed files and the panel, so they are copied too."""
    for part, patterns in {"dist": ["*.js"], "research": ["*.js", "*.json"], "pipeline": ["snapshots.json", "sealed.json", "*.py"]}.items():
        (folder / part).mkdir(parents=True)
        for pattern in patterns:
            for file in (ROOT / part).glob(pattern):
                shutil.copy(file, folder / part / file.name)
    salt = folder / "made-up.salt"
    salt.write_bytes(SALT)
    return salt


def spec_in(folder):
    out = subprocess.run(["node", "research/evaluate.js", "spec", panel.identity(SALT), "--json"], cwd=folder, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def approve(folder, sha, **more):
    record = {"format": "signal-approvals-1", "approvals": [{"spec": sha, "actor": "made-up reviewer (not a person)", "date": "2026-12-30", **more}]}
    (folder / "research" / "approvals.json").write_text(json.dumps(record))


class TheGate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.copy = Path(self.tmp.name) / "project"
        self.salt = copy_of_the_project(self.copy)
        self.sha = spec_in(self.copy)["sha"]

    def test_a_plain_true_no_longer_opens_the_reserved_days(self):
        for stand_in in (True, 1, "yes", {"spec": "x"}, object()):
            with self.assertRaisesRegex(authorize.Closed, "stay sealed"):
                history.keep_out_of_reserved(["2026-10-05"], stand_in)
        with self.assertRaisesRegex(ValueError, "reserved evaluation block"):
            history.keep_out_of_reserved(["2026-10-05"])
        # An authorization cannot be made by hand either.
        with self.assertRaisesRegex(authorize.Closed, "only be made by grant"):
            authorize.Authorization(object(), "a", "b", "c", "d", ROOT)

    def test_the_real_project_is_closed_and_nothing_is_approved(self):
        self.assertEqual(json.loads((ROOT / "research" / "approvals.json").read_text())["approvals"], [])
        with self.assertRaisesRegex(authorize.Closed, "has not been approved"):
            authorize.grant(self.sha, authorize.PHRASE, salt=self.salt)

    def test_each_missing_piece_keeps_it_closed(self):
        ask = lambda sha=self.sha, phrase=authorize.PHRASE, salt=None: authorize.grant(sha, phrase, root=self.copy, salt=salt or self.salt)
        with self.assertRaisesRegex(authorize.Closed, "has not been approved"):
            ask()                                                           # no entry at all
        approve(self.copy, self.sha, actor="")
        with self.assertRaisesRegex(authorize.Closed, "has not been approved"):
            ask()                                                           # an entry that does not say who
        approve(self.copy, self.sha)
        with self.assertRaisesRegex(authorize.Closed, "not authorised"):
            ask(phrase="yes")                                               # approved, but no go-ahead
        with self.assertRaisesRegex(authorize.Closed, "no private sampling salt"):
            ask(salt=self.copy / "missing.salt")
        self.assertFalse((self.copy / "missing.salt").exists())           # and the gate never creates one
        other = self.copy / "other.salt"
        other.write_bytes(b"another made-up one")
        with self.assertRaisesRegex(authorize.Closed, "not the specification this project builds today"):
            ask(salt=other)                                                 # a different sample is a different specification
        approve(self.copy, "0" * 64)
        with self.assertRaisesRegex(authorize.Closed, "has not been approved"):
            ask()                                                           # an approval of some other specification

    def test_an_edit_to_the_code_after_approval_closes_it_again(self):
        approve(self.copy, self.sha)
        self.assertEqual(authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt).spec, self.sha)
        with (self.copy / "research" / "paired.js").open("a") as file:
            file.write("\n// one more line\n")
        with self.assertRaisesRegex(authorize.Closed, "not the specification this project builds today"):
            authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt)

    def test_an_edit_to_a_python_step_after_approval_closes_it_too(self):
        # Added 2026-12-30 (custody gate). Before, only JavaScript files were bound.
        approve(self.copy, self.sha)
        for name in ("history.py", "panel.py", "decode.py", "ingest.py", "source.py", "seal.py", "authorize.py"):
            path = self.copy / "pipeline" / name
            before = path.read_bytes()
            path.write_bytes(before + b"\n# one more line\n")
            with self.assertRaisesRegex(authorize.Closed, "not the specification this project builds today", msg=name):
                authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt)
            path.write_bytes(before)
        self.assertEqual(authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt).spec, self.sha)

    def test_a_grant_carries_the_approved_pins_and_is_good_for_one_decode(self):
        # Added 2026-12-30 (custody gate).
        approve(self.copy, self.sha)
        made = authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt)
        again = authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt)
        sealed = json.loads((self.copy / "pipeline" / "sealed.json").read_text())
        with self.assertRaisesRegex(authorize.Closed, "copy of the project"):
            authorize.pinned(made)                                          # a grant on a copy tells the project nothing
        with self.assertRaisesRegex(authorize.Closed, "copy of the project"):
            authorize.spend(made)
        with patch.object(authorize, "ROOT", self.copy):
            self.assertEqual([authorize.pinned(made)["receipt"], authorize.pinned(made)["snapshots"]], [sealed["ledger_sha256"], sealed["snapshots"]])
            authorize.still_current(made)
            self.assertFalse(authorize.spent(made))
            authorize.spend(made)
            self.assertTrue(authorize.spent(made))
            with self.assertRaisesRegex(authorize.Closed, "already been used for one decode"):
                authorize.spend(made)
            self.assertFalse(authorize.spent(again))                        # another grant is another authorization
            # The project moves on after the grant: the same authorization no longer matches it.
            (self.copy / "pipeline" / "sealed.json").write_text(json.dumps({**sealed, "ledger_sha256": "0" * 64}))
            with self.assertRaisesRegex(authorize.Closed, "no longer builds the specification"):
                authorize.still_current(again)
        with self.assertRaisesRegex(authorize.Closed, "cannot be changed"):
            made.source = "{}"
        import copy, pickle
        for clone in (copy.copy, copy.deepcopy, pickle.dumps):
            with self.assertRaisesRegex(authorize.Closed, "cannot be copied or saved"):
                clone(made)

    def test_a_different_sealed_ledger_or_snapshot_pin_closes_it(self):
        approve(self.copy, self.sha)
        sealed = json.loads((self.copy / "pipeline" / "sealed.json").read_text())
        (self.copy / "pipeline" / "sealed.json").write_text(json.dumps({**sealed, "ledger_sha256": "0" * 64}))
        with self.assertRaisesRegex(authorize.Closed, "not the specification this project builds today"):
            authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt)

    def test_a_grant_made_on_a_copy_of_the_project_opens_nothing_real(self):
        approve(self.copy, self.sha)
        made = authorize.grant(self.sha, authorize.PHRASE, root=self.copy, salt=self.salt)
        self.assertEqual([made.actor, made.identity], ["made-up reviewer (not a person)", panel.identity(SALT)])
        with self.assertRaisesRegex(authorize.Closed, "copy of the project"):
            history.keep_out_of_reserved(["2026-10-05"], made)
        with patch.object(history, "load_manifest", side_effect=AssertionError("the cache was read")), \
             patch.object(history, "cache_lock", side_effect=AssertionError("the cache was locked")), \
             patch.object(source, "index", side_effect=AssertionError("the source was asked")):
            with self.assertRaises(authorize.Closed):
                history.evidence(date(2026, 10, 5), date(2026, 10, 6), "u1-r2", made)
            with self.assertRaises(authorize.Closed):
                panel.run(date(2026, 8, 9), date(2026, 10, 6), "u1-r2", salt=SALT, authorization=made)
        # Only when the copy IS the project (true here for the length of this line) does the same grant pass the check.
        with patch.object(authorize, "ROOT", self.copy):
            history.keep_out_of_reserved(["2026-10-05"], made)

    def test_the_fingerprint_of_the_salt_is_the_one_the_panel_writes(self):
        self.assertEqual(authorize.identity_of(self.salt), panel.identity(SALT))

    def test_the_command_lines_have_no_plain_switch(self):
        for script in ("history.py", "panel.py"):
            text = (ROOT / "pipeline" / script).read_text()
            self.assertNotIn("--include-reserved", text)
            self.assertNotIn("include_reserved", text)


if __name__ == "__main__":
    unittest.main()
