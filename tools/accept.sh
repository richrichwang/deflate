#!/bin/sh
# The acceptance list of DEFLATE-MASTER.md section 8, run from a DISPOSABLE copy
# of the source that holds no private data and no personal files.
#
#   sh tools/accept.sh [evidence-folder]
#
# PYTHON        a python with pyarrow, fastavro and playwright (default: python3)
# CHROMIUM_PATH a Chromium or Chrome binary for the browser checks. Each browser
#               test starts its own throwaway profile and its own local server.
#
# The copy is made from the files Git knows about plus untracked files that are
# not ignored. `.cache/`, salts, receipts and raw data are ignored, so they are
# never copied. Nothing is downloaded. The copy is deleted at the end.
# Exit status: 0 only if every step passed.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PY=${PYTHON:-python3}
OUT=${1:-$(mktemp -d "${TMPDIR:-/tmp}/signal-accept-out.XXXXXX")}
WORK=$(mktemp -d "${TMPDIR:-/tmp}/signal-accept.XXXXXX")
mkdir -p "$OUT"
cd "$ROOT" || exit 2
git ls-files --cached --others --exclude-standard | grep -v '^\.cache/' > "$OUT/files.txt"
tar -cf - -T "$OUT/files.txt" 2>/dev/null | (cd "$WORK" && tar -xf -)
cd "$WORK" || exit 2
[ -e .cache ] && { echo "The disposable copy holds a .cache folder. Stopping."; exit 2; }
FAIL=0
: > "$OUT/summary.txt"
step() {
  name=$1; shift
  start=$(date +%s)
  if "$@" > "$OUT/$name.txt" 2>&1; then status=pass; else status=FAIL; FAIL=1; fi
  printf '%-4s %4ss  %s\n' "$status" "$(( $(date +%s) - start ))" "$name" | tee -a "$OUT/summary.txt"
}
step node-tests            sh -c 'node --test tests/*.test.js'
for suite in authorize seal panel history ingest pilot review decode geo; do
  [ -f "pipeline/test_${suite}.py" ] && step "python-$suite" "$PY" "pipeline/test_${suite}.py"
done
step overlap-strict        "$PY" pipeline/overlap.py --strict
step build-evidence        "$PY" tools/build_evidence.py
step build-findings        "$PY" tools/build_findings.py
step build-note            "$PY" tools/build_note.py
step builders-refuse-stale  "$PY" tools/test_builders.py
[ -f tools/build_geo.py ] && step build-geo "$PY" tools/build_geo.py
step review-matched        "$PY" tools/review/matched.py .
step review-gap-audit      node tools/review/gap-audit.cjs .
step review-threshold      node tools/review/threshold.cjs
step rehearse-evaluate     node research/evaluate.js rehearse
step rehearse-development  node research/development.js rehearse
[ -f research/rehearsal.js ] && step rehearse-full-chain env SIGNAL_PYTHON="$PY" node research/rehearsal.js
# The two failures the review demonstrated. The first must now be refused by name; the second must show a
# completed record together with its saved result, and refuse a second run.
step review-usage-gap-refused sh -c 'node tools/review/usage-gap.cjs . > usage-gap.out 2>&1; code=$?; cat usage-gap.out; [ $code -ne 0 ] && grep -q "Nothing was compared" usage-gap.out && ! grep -q "Daily price scorer replayed" usage-gap.out; ok=$?; rm -f usage-gap.out; exit $ok'
step review-receipt-recovers  sh -c 'node tools/review/receipt.cjs . > receipt.out 2>&1; code=$?; cat receipt.out; [ $code -eq 0 ] && grep -q "result.json" receipt.out && grep -q "It is not run again" receipt.out; ok=$?; rm -f receipt.out; exit $ok'
step rehearse-sizing       node research/sizing.js rehearse
# Two clean builds must give the same bytes.
step deterministic-builds  sh -c '
  set -e
  for f in dist/evidence.json dist/findings.html docs/RESEARCH-NOTE.md dist/geo.json; do [ -f "$f" ] && cp "$f" "$f.first"; done
  '"$PY"' tools/build_evidence.py --write >/dev/null && '"$PY"' tools/build_findings.py --write >/dev/null && '"$PY"' tools/build_note.py --write >/dev/null
  [ -f tools/build_geo.py ] && '"$PY"' tools/build_geo.py --write >/dev/null
  for f in dist/evidence.json dist/findings.html docs/RESEARCH-NOTE.md dist/geo.json; do [ -f "$f" ] && cp "$f" "$f.second"; done
  '"$PY"' tools/build_evidence.py --write >/dev/null && '"$PY"' tools/build_findings.py --write >/dev/null && '"$PY"' tools/build_note.py --write >/dev/null
  [ -f tools/build_geo.py ] && '"$PY"' tools/build_geo.py --write >/dev/null
  for f in dist/evidence.json dist/findings.html docs/RESEARCH-NOTE.md dist/geo.json; do [ -f "$f" ] && { cmp "$f" "$f.second"; rm "$f.second"; }; done
  for f in dist/evidence.json dist/findings.html docs/RESEARCH-NOTE.md dist/geo.json; do [ -f "$f" ] && { cmp "$f" "$f.first"; rm "$f.first"; }; done; echo "Rebuilt files are byte-identical."'
# The public files carry nothing private.
step public-export-scan    "$PY" tools/scan_public.py . --bundle
if [ -n "${CHROMIUM_PATH:-}" ]; then
  for smoke in browser_smoke findings_smoke start_smoke lab_smoke geo_smoke; do
    [ -f "tests/${smoke}.py" ] && step "browser-$smoke" "$PY" "tests/${smoke}.py"
  done
else
  echo "skip        browser checks (CHROMIUM_PATH is not set)" | tee -a "$OUT/summary.txt"
fi
cd "$ROOT" && rm -rf "$WORK"
echo "Evidence: $OUT"
exit $FAIL
