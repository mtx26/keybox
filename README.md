# keybox

An iPhone app for your API keys and tokens, kept in your own [Vaultwarden](https://github.com/dani-garcia/vaultwarden). It shows what Vaultwarden does not: the age of each key, its expiry, where it is used, where to revoke it, and which known keys still have no value. In French.

The phone opens the vault by itself with Bitwarden's official library. The server only sees encrypted data, as with the Bitwarden app, and needs nothing new.

- Keys grouped by project, search, a copy in one tap
- Values hidden until asked for, hidden again after 30 seconds
- Face ID, if you want it; the vault closes after 5 minutes without action
- Where each key goes: GitHub, a secret or a file of your server; link a new key there from the app
- After a change, the places where the old key must still be replaced

**The app changes the vault only.** To replace the key in your services too, run [keybox-sync](docs/sync.md) on your server; otherwise replace it yourself where they read it.

## Prepare the vault

In Vaultwarden's web page:

1. Create an organisation with a collection named « Clés ».
2. Create an account for the app and invite it to the organisation. Under « More settings », choose the permission « Edit items » **before** the collection.
3. Confirm the account in the organisation.

`tools/fill.sh` does this and stores a first list of keys ([filling](docs/filling.md)).

A separate account limits what the app can reach to this collection. Its password must be long and unique; two-step login is not supported.

## Install

There is no public release: build it with your own Apple Developer and [Expo](https://expo.dev) accounts.

```bash
npm ci
npx eas-cli init
npx eas-cli build --platform ios --profile preview
```

The first build asks for your Apple login and registers your iPhone. The link it gives installs the app. To change the app's identifier, edit `bundleIdentifier` in `app.json`.

Without Expo's build servers: put an Expo token in the repository secret `EXPO_TOKEN`, then run the workflow `ios` by hand. The build appears on expo.dev.

## More

- [How it works, security and limits](docs/design.md)
- [Making a server follow the vault](docs/sync.md)
- [Development](docs/development.md)

Licence: [GPL-3.0](LICENSE), like Bitwarden's library. keybox is not affiliated with Bitwarden or Vaultwarden.
