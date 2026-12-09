#!/bin/sh
# The same checks CI runs for the server. (The admin screens are checked by `pnpm check`.)
set -eu
cd "$(dirname "$0")/.."
. scripts/env.sh
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
echo "All server checks passed."
