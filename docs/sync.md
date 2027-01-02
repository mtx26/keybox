# Making a server follow the vault

`keybox-sync` is a container that applies the keys of the vault to the places that use them: Docker Swarm secrets, files, GitHub Actions secrets. You change a key in Vaultwarden, nowhere else.

```mermaid
sequenceDiagram
  actor You
  participant V as Vaultwarden
  participant S as keybox-sync
  participant P as Service, file, GitHub
  You->>V: change a key
  V-->>S: something changed
  S->>V: read the collection
  S->>P: put the new key
  S-->>You: notification, by name
```

It holds Vaultwarden's notification channel open, so a change is applied within seconds. It also compares everything when it starts, when the channel comes back, and at least once per `INTERVAL`.

## When the vault does not answer

It tries again every minute and writes the reason in its log (HTTP status, network error), never a value. You are notified once per outage, when it has lasted `ALERT_AFTER`; `--once` notifies at the first failure. What changed in the vault meanwhile is applied when it is back. A refusal that will not pass by itself, such as a wrong password or a two-step login, is notified at once.

```mermaid
stateDiagram-v2
  state "Comparing every INTERVAL" as ok
  state "Trying every minute, log only" as silent
  state "Trying every minute, notified" as told
  [*] --> ok
  ok --> silent: no answer
  silent --> ok: answer
  silent --> told: ALERT_AFTER
  told --> ok: answer
```

## What it may change

The vault gives the values; the inventory alone says where they may go. It is a JSON list:

```json
[
  { "places": "Secret Docker mail_password", "sync": "auto" },
  { "places": "Fichier ~/.config/tool/token", "sync": "auto" },
  { "places": "Secret GitHub Actions DEPLOY_TOKEN (my-repository)", "sync": "manual" }
]
```

`places` is one line of the key's field « Utilisée dans ». `sync` is:

- `auto`: replaced when the vault changes.
- `manual`: only notified, because another side must change too (a database, a device).
- `never`: only notified, asking to put the old value back, because it protects existing data.

- `new`: `places` is a pattern (`*` stands for anything), such as `Secret GitHub Actions * (me/*)`. The places it matches can be chosen in the vault, for example from the app: they are **created, never overwritten**, then follow the vault. Without such a line, the vault cannot name a place. Limit files to a folder of their own.

Any other text in « Utilisée dans » is a place only you know: treated as `manual`, with no line needed.

A key with several places follows its strictest changed place. A place the inventory does not allow or claimed by two keys is never written, and a key with an unreadable file is held.

Docker and GitHub do not give a secret back. For them, the first value seen in the vault is taken as the one in use, and a keyed hash of the last one applied is kept in the state. After a manual change, that place stays on the list of things already told: a second change of the same key is not notified again.

## A Docker secret

Swarm cannot change a secret in use, so the container goes through `<name>__sync` and gives the original name back: stack files stay true. **Each service that uses it restarts twice.** If one does not start, the old value returns and the refused one is not tried again. A wrong value that lets the service start is not detected.

If the server stops in the middle, `<name>__sync` remains and the container says so: point the services to `<name>` again, then remove it.

## Install

Make an account that can only read the collection (`tools/fill.sh reader`, [filling](filling.md)). Then, in a stack on a manager node:

```yaml
services:
  sync:
    image: ghcr.io/mtx26/keybox-sync:0.1.0
    user: "1000:989"          # owner of the files : group of docker.sock
    read_only: true
    stop_grace_period: 15m    # lets a change finish
    environment:
      VAULT_URL: https://vault.example.com
      HOST_HOME: /home/me
      APPLY: "false"          # says what it would change; then "true"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - /home/me/.config/tool:/host/home/me/.config/tool
      - state:/state          # must belong to the user above
      - type: tmpfs
        target: /tmp
    configs: [{ source: inventory, target: /inventory.json }]
    secrets: [keybox_account]  # {"email": "…", "password": "…"}
```

| Variable | Default | Role |
| --- | --- | --- |
| `VAULT_URL` | | Vaultwarden's address, HTTPS |
| `VAULT_COLLECTION` | `Clés` | Collection to read |
| `APPLY` | `false` | `true` changes the services |
| `INTERVAL` | `3600` | Longest time between two comparisons, in seconds |
| `ALERT_AFTER` | `900` | How long the vault may stay without an answer before you are notified, in seconds |
| `HOST_ROOT`, `HOST_HOME` | `/host`, `/root` | Where the server's files are mounted, and what `~` means |
| `GITHUB_OWNER` | | Owner of repositories written without one |
| `GITHUB_TOKEN_FILE` | `/run/secrets/github_token` | Token that may write Actions secrets; without it, the login in `GH_CONFIG_DIR` |
| `NOTIFY_URL`, `NOTIFY_TOKEN_FILE` | none, `/run/secrets/notify_token` | A Home Assistant notify action and its token |
| `ACCOUNT_FILE`, `INVENTORY_FILE`, `STATE_FILE` | `/run/secrets/keybox_account`, `/inventory.json`, `/state/state.json` | Paths |

`python3 /app/sync.py --once` makes one comparison and ends.

## Limits

- `docker.sock` gives full control of the server, and the account's password lets it read the collection: whoever controls this container has both. It opens no port. Keep the account limited to this collection.
- Whoever can edit the collection can change the keys of the `auto` places, and create places that match a `new` line. Taking a place off a key in the vault deletes nothing where the key was.
- A new Docker secret serves nothing until a stack mounts it.
- The channel is the one Bitwarden's applications use; Vaultwarden must have its notifications enabled, as by default.
