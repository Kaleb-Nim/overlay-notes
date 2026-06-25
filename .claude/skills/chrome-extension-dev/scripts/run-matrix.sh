#!/usr/bin/env bash
# Run the overlay validation matrix one scenario per process (the reliable mode —
# sequential headed Chromium launches in a single process are flaky/slow).
#
# Usage: run-matrix.sh [/abs/path/to/.output/chrome-mv3]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/overlay-validate.cjs"
EXT="${1:-$(pwd)/.output/chrome-mv3}"

if [ ! -f "$EXT/manifest.json" ]; then
  echo "ERROR: no manifest.json under '$EXT'. Build the extension first (e.g. bun run build)." >&2
  exit 1
fi

OUTDIR="$(mktemp -d "${TMPDIR:-/tmp}/overlay-matrix-XXXXXX")"
echo "Extension: $EXT"
echo "Results:   $OUTDIR"

for s in permissive github offline shortcut; do
  echo "── scenario: $s ──"
  node "$SCRIPT" "$EXT" "$s" > "$OUTDIR/$s.out" 2>&1 || echo "  (scenario $s exited nonzero)"
  # extract the JSON block between the markers
  sed -n '/<RESULT_JSON>/,/<\/RESULT_JSON>/p' "$OUTDIR/$s.out" | sed '1d;$d' > "$OUTDIR/$s.json"
  node -e 'const j=require(process.argv[1]);const k=Object.keys(j).find(x=>!x.startsWith("__"));console.log("   ",k,"->",j[k]&&j[k].error?("ERROR "+j[k].error):"captured")' "$OUTDIR/$s.json" 2>/dev/null || echo "    (no JSON captured)"
done

echo ""
node "$SCRIPT" --report "$OUTDIR"
