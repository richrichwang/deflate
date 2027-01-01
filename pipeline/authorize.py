"""The one check in front of the reserved days on the Python side.

October 5 to December 20, 2026 stays sealed until Richard approves one exact
specification. Building, reading or exporting any of those days needs an
Authorization, and the only way to get one is grant(), which checks, in order:

  1. research/approvals.json has an entry {spec, actor, date} for this
     specification: which one, who approved it and when.
  2. The caller gave the go-ahead phrase for this same specification.
  3. The private sampling salt exists. Its fingerprint is part of the
     specification. This check never creates a salt.
  4. The project, as it is on this computer today, still builds that same
     specification: `node research/evaluate.js spec` is run afresh, so an
     edit to the method, the settings, the dates, the tie rules, the
     snapshot pins or the sealed-file ledger after approval closes it again.

A plain True opens nothing. An Authorization cannot be made by hand, and one
made on a copy of the project (which is how the tests exercise this file)
opens nothing in the project itself.

An Authorization also carries what the approved specification says about its
source (the snapshot pins, the generation and the sealed-file receipt), so the
decoder checks the sealed files against the approved text and not against a
value it looked up for itself. And it is good for ONE decode: spend() marks it
used (pipeline/decode.py, custody gate, 2026-12-30).

Nothing is approved. research/approvals.json is empty, so step 1 refuses.
"""
from pathlib import Path
import hashlib
import json
import re
import secrets
import subprocess

import source

ROOT = Path(__file__).resolve().parent.parent
PHRASE = "open the reserved outcomes once"
_MADE_HERE = object()


class Closed(ValueError):
    """The reserved days stay sealed."""


class Authorization:
    """Proof that grant() ran and passed. It holds no data and opens no file by itself."""
    __slots__ = ("spec", "actor", "date", "identity", "root", "source", "serial")

    def __init__(self, made_by, spec=None, actor=None, date=None, identity=None, root=None, source=None):
        if made_by is not _MADE_HERE:
            raise Closed("An authorization can only be made by grant().")
        # `source` is kept as text, so nothing can edit the approved pins after the grant. pinned() reads it.
        for name, value in zip(self.__slots__, (spec, actor, date, identity, Path(root).resolve(),
                                                json.dumps(source, sort_keys=True), secrets.token_hex(16))):
            object.__setattr__(self, name, value)

    def __setattr__(self, name, value):
        raise Closed("An authorization cannot be changed.")

    def __reduce__(self):
        raise Closed("An authorization cannot be copied or saved.")


def identity_of(salt):
    """The fingerprint of the private salt, as panel.py writes it. Never makes a salt."""
    path = Path(salt) if salt else source.CACHE / "panel.salt"
    if not path.exists():
        raise Closed("There is no private sampling salt, so there is no sample to approve. The reserved days stay sealed.")
    return hashlib.sha256(b"signal-panel-identity|" + path.read_bytes()).hexdigest()[:16]


def approval_of(spec, root):
    try:
        record = json.loads((Path(root) / "research" / "approvals.json").read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(record, dict) or record.get("format") != "signal-approvals-1" or not isinstance(record.get("approvals"), list):
        return None
    for entry in record["approvals"]:
        if (isinstance(entry, dict) and entry.get("spec") == spec and isinstance(entry.get("actor"), str) and entry["actor"].strip()
                and re.fullmatch(r"\d{4}-\d\d-\d\d", str(entry.get("date") or ""))):
            return entry
    return None


def built_today(root, identity):
    """The specification this project builds right now, or {} if it builds none. Runs the JavaScript afresh."""
    try:
        out = subprocess.run(["node", "research/evaluate.js", "spec", identity, "--json"], cwd=root, capture_output=True, text=True, timeout=120)
        today = json.loads(out.stdout) if out.returncode == 0 else {}
    except (OSError, ValueError, subprocess.TimeoutExpired):
        today = {}
    return today if isinstance(today, dict) else {}


def grant(spec, phrase, root=None, salt=None):
    root = Path(root or ROOT).resolve()
    entry = approval_of(spec, root)
    if entry is None:
        raise Closed("The reserved days stay sealed: this specification has not been approved.")
    if phrase != PHRASE:
        raise Closed("The reserved days stay sealed: the run was not authorised for this specification.")
    identity = identity_of(salt)
    today = built_today(root, identity)
    if today.get("sha") != spec or today.get("approved") is not True or today.get("identity") != identity or not isinstance(today.get("source"), dict):
        raise Closed("The reserved days stay sealed: the approved specification is not the specification this project builds today "
                     "(the code, settings, dates, sampling identity, snapshot pins or sealed-file ledger differ).")
    return Authorization(_MADE_HERE, spec, entry["actor"], entry["date"], identity, root, today["source"])


def require(authorization):
    """Raise unless this is a real grant for this project. Called before anything is listed, opened or decoded."""
    if not isinstance(authorization, Authorization):
        raise Closed("The reserved days stay sealed. A yes/no switch does not open them: it takes an approved specification (pipeline/authorize.py).")
    if authorization.root != ROOT.resolve():
        raise Closed("The reserved days stay sealed: this authorization was made on a copy of the project, not on the project.")
    return authorization


def pinned(authorization):
    """What the approved specification says about its source: {generation, snapshots, manifest, receipt, ...}."""
    return json.loads(require(authorization).source)


def still_current(authorization):
    """Raise unless the project still builds the approved specification at this moment, not only when the grant was made."""
    today = built_today(require(authorization).root, authorization.identity)
    if today.get("sha") != authorization.spec or today.get("approved") is not True or json.dumps(today.get("source"), sort_keys=True) != authorization.source:
        raise Closed("The reserved days stay sealed: the project no longer builds the specification this authorization was granted for.")
    return authorization


_SPENT = set()


def spent(authorization):
    return require(authorization).serial in _SPENT


def spend(authorization):
    """One grant opens one decode. The second use of the same authorization is refused."""
    if spent(authorization):
        raise Closed("The reserved days stay sealed: this authorization has already been used for one decode. It is not used twice.")
    _SPENT.add(authorization.serial)
    return authorization
