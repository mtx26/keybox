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
out=$(printf '{"server":"https://vault.test","email":"outil@banc.test","password":"essai-du-banc-2026","collection":"Clés","remove":["f1","f2","f3"]}' | sh tools/fill.sh || :); says "1 clés vides mises à la corbeille" "only the empty key is removed"
says "3 emplacements déjà connus" "the key with a value stays"
if printf '%s' "$out" | grep -q abc; then echo "FAIL a value was printed"; exit 1; fi
