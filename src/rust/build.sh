#!/usr/bin/env bash
# Rebuild in a temporary directory. Ordinary offline packaging needs no Rust tools.
set -euo pipefail
cd "$(dirname "$0")"
toolchain=1.90.0
rustup toolchain install "$toolchain" --profile minimal --target wasm32-unknown-unknown
rustc "+$toolchain" -Vv
rustc "+$toolchain" --edition 2021 --crate-type cdylib --target wasm32-unknown-unknown \
  -Dwarnings -Ctarget-feature=+simd128 -Copt-level=3 -Cpanic=abort -Cstrip=symbols -Ccodegen-units=1 \
  -Clink-arg=-zstack-size=16384 -Clink-arg=--max-memory=262144 document.rs -o "${1:?output file required}"
