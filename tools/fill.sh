#!/bin/sh
# Fills a vault from the list on standard input, or with `reader` makes an account that only reads it
# (docs/filling.md). Needs Docker and `npm ci`.
# DOCKER_ARGS: more arguments for `docker run` (the test's network and certificate).
set -eu
cd "$(dirname "$0")/.."
tool=${1:-fill}
npx esbuild "tools/$tool.mjs" --bundle --platform=node --format=esm --external:playwright-core --loader:.wasm=binary \
  --log-level=error --outfile="node_modules/.cache/$tool.mjs"
# shellcheck disable=SC2086
exec docker run --rm -i --memory 1g --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/w:ro" -w /w ${DOCKER_ARGS:-} \
  mcr.microsoft.com/playwright:v1.66.0-noble node "node_modules/.cache/$tool.mjs"
