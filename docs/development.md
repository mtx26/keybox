# Development

| Command | What it does |
|---|---|
| `npm run build` | Makes `assets/app.html` from `web/` |
| `npm run typecheck` | Checks the shell's types |
| `sh test/run.sh` | The page in WebKit (`app`) and the [filling tool](filling.md) (`fill`) against a throwaway Vaultwarden; screenshots in `test/out`. Needs Docker; add `app` or `fill` to run one |

CI runs all three and bundles the iOS code. The test replaces the shell: Face ID, the Keychain, the clipboard and the hidden screen are only checked on a phone.

`node web/icon.mjs` redraws the icon. The versions of Vaultwarden the test runs are in `test/run.sh`; `VERSION` in `web/vault.js` is the official client version the app announces.
