#!/usr/bin/env bash
#
# Reusable solver-performance matrix runner (Step 0 + post-optimization
# harness from .agents/plans/solver-performance.md).
#
# Runs auto-fill/bench/profile.ts across locales × grid sizes × prefill modes
# and appends one JSON object per case to auto-fill/bench/results.jsonl.
#
# Usage:
#   SKIP_NAIVE=1 scripts/perf-suite.sh            # fast (batched + filler only)
#   scripts/perf-suite.sh                         # full (includes naive baseline path)
#
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/auto-fill/bench/results.jsonl"
RUNNER="npx vite-node auto-fill/bench/profile.ts"

# Cases: "locale rows cols mode[:prefill]"
CASES=(
  "fr-fr 8 8 empty"
  "fr-fr 13 13 empty"
  "fr-fr 20 20 empty"
  "en-en 13 13 empty"
  "es-es 13 13 empty"
  "fr-fr 13 13 consistent:5"
  "fr-fr 20 20 consistent:8"
)

: > "$OUT"

for c in "${CASES[@]}"; do
  set -- $c
  locale="$1"; rows="$2"; cols="$3"; mode="$4"
  prefill=0
  mode_name="$mode"
  if [[ "$mode" == *:* ]]; then
    mode_name="${mode%%:*}"
    prefill="${mode##*:}"
  fi

  echo "=== $locale ${rows}x${cols} $mode_name (prefill=$prefill) ===" >&2
  if [ "$mode_name" = "consistent" ]; then
    JSON=1 PREFILL_MODE=consistent PREFILL_COUNT="$prefill" \
      LOCALE="$locale" ROWS="$rows" COLS="$cols" \
      ${SKIP_NAIVE:+SKIP_NAIVE=1} $RUNNER >> "$OUT"
  else
    JSON=1 PREFILL=0 \
      LOCALE="$locale" ROWS="$rows" COLS="$cols" \
      ${SKIP_NAIVE:+SKIP_NAIVE=1} $RUNNER >> "$OUT"
  fi
done

echo "Wrote $OUT" >&2
