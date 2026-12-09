#!/bin/sh
# PHASE-1's three proofs, against the real server and a throwaway database. Prints what happened; ends with
# "All three proofs passed." or with the failure.
set -eu
cd "$(dirname "$0")/.."
. scripts/env.sh
if output=$(cargo test --locked --test proofs -- --nocapture --test-threads=1 2>&1); then
  printf '%s\n' "$output" | grep -o 'PROOF .*'
  echo "All three proofs passed."
else
  printf '%s\n' "$output" | grep -E 'PROOF|panicked|assertion|left|right|error' >&2
  echo "A PROOF FAILED." >&2
  exit 1
fi
