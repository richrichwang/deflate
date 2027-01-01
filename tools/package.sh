#!/bin/sh
# Make the one sanitized download.
#
#   sh tools/package.sh <output.zip> [evidence-folder]
#
# The ZIP holds the files Git knows about plus untracked files that are not
# ignored, under a top-level Deflate/ folder, and, if an evidence folder is
# given, a copy of it under Deflate/VERIFICATION/. Ignored files never go in:
# `.cache/`, salts, raw data, receipts, older review bundles and other ZIPs.
# Before the ZIP is written, the staged copy is scanned (tools/scan_public.py
# --bundle). A failed scan writes no ZIP.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=${1:?Give the path of the ZIP to write}
EVID=${2:-}
case "$OUT" in /*) ;; *) OUT="$PWD/$OUT";; esac
case "$OUT" in "$ROOT"/*) echo "Write the ZIP outside the repository."; exit 2;; esac
STAGE=$(mktemp -d "${TMPDIR:-/tmp}/deflate-package.XXXXXX")
mkdir "$STAGE/Deflate"
cd "$ROOT"
git ls-files --cached --others --exclude-standard | grep -v '^\.cache/' > "$STAGE/files.txt"
tar -cf - -T "$STAGE/files.txt" | (cd "$STAGE/Deflate" && tar -xf -)
if [ -n "$EVID" ]; then mkdir "$STAGE/Deflate/VERIFICATION" && cp -R "$EVID"/. "$STAGE/Deflate/VERIFICATION/"; fi
find "$STAGE/Deflate" -name '__pycache__' -type d -prune -exec rm -rf {} +
find "$STAGE/Deflate" -name '.DS_Store' -delete
python3 "$ROOT/tools/scan_public.py" "$STAGE/Deflate" --bundle
if find "$STAGE/Deflate" \( -name '*.salt' -o -name '*.parquet' -o -name '*.avro' -o -name '*.zip' -o -type l \) | grep -q .; then echo "A private data file, a ZIP or a link is in the staged copy. No ZIP was written."; exit 3; fi
rm -f "$OUT"
(cd "$STAGE" && zip -q -r -X "$OUT" Deflate)
rm -rf "$STAGE"
echo "Wrote $OUT ($(wc -c < "$OUT" | tr -d ' ') bytes, $(unzip -Z1 "$OUT" | grep -vc '/$') files)"
shasum -a 256 "$OUT"
