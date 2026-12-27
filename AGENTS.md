# Development instructions

- Reply in French. The interface is in French; code and documentation are in English.
- Prefer simple, maintainable solutions. No encryption of our own: Bitwarden's library does it.
- Never put a real key, password, address or inventory in the repository, an issue, a log or a test. Tests use fake values and a throwaway Vaultwarden.
- The page (`web/`) has no connection of its own: every request goes through the shell (`App.tsx`), to the vault's address only.
- Verify with `npm run build`, `npm run typecheck` and `sh test/run.sh` ([development](docs/development.md)). Say what was only checked in WebKit and what was checked on a phone.
- Read `HANDOFF.md`, the issues and the pull requests before resuming work.
