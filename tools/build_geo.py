"""Build dist/geo.json: the invented example region the geography screen reads.

    python3 tools/build_geo.py            check that dist/geo.json is current (exit 1 if it is missing or stale)
    python3 tools/build_geo.py --write    rebuild it

Every site, cell and number in the file is INVENTED. The builder makes the
fixture from a fixed seed (pipeline/geo.py example_tables), then runs the real
code on it: the reader with its verification gate, the decision-time grouping
join, the heartbeat validation join, the suppression rules and the metrics.
The experimental two-plan comparison is computed by research/geo.js on the
production ledger, from decision-time inputs only.

It opens no network connection, no private file and nothing under .cache.
The same inputs give the same bytes: there is no clock and no random source
other than the fixed seed.
"""
from pathlib import Path
import json
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "dist" / "geo.json"
sys.path.insert(0, str(ROOT / "pipeline"))
import geo  # noqa: E402


def experiment(inputs):
    """The two plans, from research/geo.js. Node is needed because the ledger
    that prices every plan is the browser's own engine.js."""
    node = shutil.which("node")
    if not node:
        raise SystemExit("node was not found. The experimental comparison is priced by dist/engine.js, so the build needs Node.")
    run = subprocess.run([node, "research/geo.js", "example"], input=json.dumps(inputs), capture_output=True, text=True, cwd=ROOT, timeout=120)
    if run.returncode:
        raise SystemExit("research/geo.js refused the planner inputs: " + run.stderr.strip())
    return json.loads(run.stdout)


def render():
    source = geo.example_source()
    body, private = geo.build_public(source, geo.EXAMPLE_PERIODS, geo.INVENTED_KIND, geo.EXAMPLE_TEXTS)
    body["experiment"] = experiment(geo.example_plan_inputs(source, private))
    # The privacy gate runs last, on exactly what will be written.
    return geo.check_public(body, private_tokens=["inv-site-"])


if __name__ == "__main__":
    if sys.argv[1:] not in ([], ["--write"]):
        raise SystemExit("Usage: python3 tools/build_geo.py [--write]")
    text = render()
    if sys.argv[1:] == ["--write"]:
        OUTPUT.write_text(text, encoding="utf-8")
    elif not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != text:
        raise SystemExit("dist/geo.json is missing or out of date. Run python3 tools/build_geo.py --write.")
    print("dist/geo.json matches the invented example built by pipeline/geo.py and research/geo.js (%d bytes, invented data)." % len(text.encode("utf-8")))
