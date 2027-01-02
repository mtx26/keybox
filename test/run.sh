#!/bin/sh
# Tests the page of the application in WebKit against a real, throwaway Vaultwarden.
# `run.sh app` or `run.sh fill` runs one half. Needs Docker and `npm ci && npm run build`. Leaves screenshots in test/out.
set -eu
cd "$(dirname "$0")/.."
vaultwarden=vaultwarden/server:1.38.0@sha256:56a42f2a8c00a9cdc4ba9e4bcbbe752799d2fa602544b380aa487ca1013ff950
caddy=caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
playwright=mcr.microsoft.com/playwright:v1.66.0-noble
n=keybox-test-$$
work=$(mktemp -d "$PWD/test/out.XXXXXX")
clean() { docker rm -f "$n-vault" "$n-tls" >/dev/null 2>&1 || :; docker network rm "$n" >/dev/null 2>&1 || :; rm -rf "$work"; }
trap clean EXIT INT TERM
mkdir -p test/out

docker network create "$n" >/dev/null
docker run -d --name "$n-vault" --network "$n" --network-alias vault --memory 256m --tmpfs /data \
  -e DOMAIN=https://vault.test -e I_REALLY_WANT_VOLATILE_STORAGE=true -e LOGIN_RATELIMIT_MAX_BURST=100 "$vaultwarden" >/dev/null
# The library and the browser want HTTPS.
docker run -d --name "$n-tls" --network "$n" --network-alias vault.test --memory 128m "$caddy" \
  sh -c 'printf "https://vault.test {\n tls internal\n reverse_proxy vault:80\n}\n" > /tmp/Caddyfile && exec caddy run --config /tmp/Caddyfile' >/dev/null
i=0
until docker cp "$n-tls:/data/caddy/pki/authorities/local/root.crt" "$work/root.crt" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -lt 30 ] || { docker logs "$n-tls"; exit 1; }; sleep 1
done
chmod 755 "$work"; chmod 644 "$work/root.crt"

[ "${1:-}" = fill ] || npx esbuild test/prepare.mjs --bundle --platform=node --format=esm --loader:.wasm=binary --log-level=error --outfile=node_modules/.cache/prepare.mjs
[ "${1:-}" = fill ] || docker run --rm --network "$n" --memory 1g --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/w" -v "$work/root.crt:/root.crt:ro" -w /w -e NODE_EXTRA_CA_CERTS=/root.crt -e TEST_TLS=1 \
  -e SERVER=https://vault.test -e EMAIL=essai@banc.test -e PASSWORD=essai-du-banc-2026 \
  -e "COLLECTION=Default collection" -e OUT=/w/test/out \
  "$playwright" sh -c 'node test/setup.mjs && node test/app.test.mjs'

[ "${1:-}" = app ] || VAULT="$n-vault" DOCKER_ARGS="--network $n -v $work/root.crt:/root.crt:ro -e NODE_EXTRA_CA_CERTS=/root.crt -e TEST_TLS=1" sh test/fill.test.sh
