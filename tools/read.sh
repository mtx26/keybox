#!/bin/sh
# Reads a vault for another program (docs/filling.md). Needs Node and `npm ci`.
set -eu
cd "$(dirname "$0")/.."
npx esbuild tools/read.mjs --bundle --platform=node --target=node20 --format=esm --loader:.wasm=binary --log-level=error --outfile=node_modules/.cache/read.mjs
exec node node_modules/.cache/read.mjs
