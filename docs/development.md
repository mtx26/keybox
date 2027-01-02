# Development

| Command | What it does |
|---|---|
| `npm run build` | Makes `assets/app.html` from `web/` |
| `npm run typecheck` | Checks the shell's types |
| `cd sync && python3 -m unittest test_sync` | Which changes of the vault may reach a server ([keybox-sync](sync.md)) |
| `node --test test/read.test.mjs` | What `tools/read.mjs` says of a vault that does not open; needs `npm ci` only |
| `sh test/run.sh` | The page in WebKit (`app`) and the [filling tool](filling.md) (`fill`) against a throwaway Vaultwarden; screenshots in `test/out`. Needs Docker; add `app` or `fill` to run one |

CI runs all of them, bundles the iOS code and builds the `keybox-sync` image. A tag `vX.Y.Z`, equal to the version in `package.json`, publishes the image and the release. The test replaces the shell: Face ID, the Keychain, the clipboard and the hidden screen are only checked on a phone.

`node web/icon.mjs` redraws the icon. The versions of Vaultwarden the test runs are in `test/run.sh`; `VERSION` in `web/vault.js` is the official client version the app announces.
