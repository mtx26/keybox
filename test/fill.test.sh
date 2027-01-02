#!/bin/sh
# tools/fill.sh against the throwaway Vaultwarden of run.sh: account, collection, keys, second run.
set -eu
cd "$(dirname "$0")/.."
list() { printf '{"server":"https://vault.test","email":"outil@banc.test","password":"%s","collection":"Clés","organization":"Clés","create":%s,"keys":[{"name":"A","service":"S","project":"P","places":"f1\\nf2","created":"2026-01-02","value":"-----KEY-----\\nabc\\n"},{"name":"B","places":"f3"}]}' "$1" "$2"; }
says() { printf '%s\n' "$out" | grep -qF "$1" || { echo "FAIL $2: $out"; exit 1; }; echo "ok   $2"; }
out=$(list motdepasse12 true | sh tools/fill.sh || :); says "trop facile" "an easy password is refused"
out=$(list essai-du-banc-2026 true | sh tools/fill.sh || :); says "1 clés rangées et relues, 1 à remplir" "the tool makes the account and fills it"
out=$(list essai-du-banc-2026 false | sh tools/fill.sh || :); says "0 clés rangées et relues, 0 à remplir à la main, 3 emplacements" "a second run adds nothing"
again='{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","keys":[{"name":"C","places":"f4"%s}]}'
# shellcheck disable=SC2059
{ printf "$again" "" | sh tools/fill.sh >/dev/null; out=$(printf "$again" ',"value":"v4"' | sh tools/fill.sh || :); }; says "1 clés rangées et relues, 0 à remplir à la main, 4 emplacements" "a waiting key receives its value"
out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","types":{"f1":"Automatique","f2":"À la main","f4":"Ne pas changer"},"together":[["f1","f4"]],"targets":{"f1":"Lia"}}' | sh tools/fill.sh || :); says "2 clés ont reçu leur type" "keys receive their type"
out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","reader":{"email":"robot@banc.test","password":"essai-du-robot-2026"}}' | sh tools/fill.sh reader || :); says "il voit 2 clés et ne peut rien changer" "an account that only reads"
out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","moved":{"f1":"g","f2":"g"}}' | sh tools/fill.sh || :); says "A : emplacements mis à jour" "two places become one"
out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","moved":{"g":"f1"}}' | sh tools/fill.sh || :); says "A : emplacements mis à jour" "a place is renamed"
# Node runs in the test's network here; a program uses tools/read.sh.
npx esbuild tools/read.mjs --bundle --platform=node --format=esm --loader:.wasm=binary --log-level=error --outfile=node_modules/.cache/read.mjs
reads() { printf '{"server":"https://vault.test","email":"robot@banc.test","password":"%s","collection":"Clés","device":"5b0ae5a3-6f51-4c3b-9d4b-0f4a3a4c0003"}' "$1" |
  docker run --rm -i --memory 512m -v "$PWD:/w:ro" -w /w $DOCKER_ARGS mcr.microsoft.com/playwright:v1.66.0-noble node node_modules/.cache/read.mjs 2>&1 || echo "code $?"; }
out=$(reads essai-du-robot-2026)
says '"places":["f1"],"value":"-----KEY-----\nabc\n"' "a program reads places and values"
says '"name":"C"' "with every filled key"
out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","remove":["f1","f2","f3"]}' | sh tools/fill.sh || :); says "1 clés mises à la corbeille" "an empty key is removed"
says "aucune autre ne contient" "a key with a value of its own stays"
says "2 emplacements déjà connus" "nothing else is removed"
{ printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","keys":[{"name":"D","places":"f5","value":"db://me:v4@host"}]}' | sh tools/fill.sh >/dev/null; out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","remove":["f5"]}' | sh tools/fill.sh || :); }; says "1 clés mises à la corbeille" "a key that contains another one is removed"
if printf '%s' "$out" | grep -q abc; then echo "FAIL a value was printed"; exit 1; fi
out=$(reads un-autre-mot-de-passe); says "mot de passe refusé" "a refused password is said"; says "code 1" "as a refusal"
docker stop "$VAULT" >/dev/null
out=$(reads essai-du-robot-2026); says "HTTP 502" "a stopped vault is said with its reason"; says "code 75" "as something that may pass"
