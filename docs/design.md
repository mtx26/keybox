# Design

```mermaid
flowchart LR
  subgraph iPhone
    page["Page (web/)<br/>interface, Bitwarden's library"] <-- messages --> shell["Shell (App.tsx)"]
    shell <--> keychain[(Keychain<br/>Face ID)]
  end
  shell -- "HTTPS, encrypted items" --> vault[(Vaultwarden)]
```

- **Page.** One local file: interface, code and [`@bitwarden/sdk-internal`](https://www.npmjs.com/package/@bitwarden/sdk-internal). Its content policy forbids any connection and any other code. The library logs in, decrypts and encrypts; keybox writes no encryption.
- **Shell.** Carries the page's requests to the vault's address and refuses any other, keeps the password, copies, opens links in the browser.

## A key in the vault

A login item of the collection: the value is its password, « Sert à » its note, the rest are text fields (`Service`, `Projet`, `Utilisée dans`, `Créée le`, `Expire le`, `Révoquer`, `Synchro`, `À changer avec`, `Va dans`). Dates are `YYYY-MM-DD`; `Utilisée dans` has one place per line. An item without a password is listed under « À remplir ». The app reads three kinds of place (`web/places.js`): `Secret GitHub Actions NAME (account/repository)`, `Secret Docker name`, `Fichier path`; any other text is a place to update by hand. Other fields and attachments are kept. The last five values stay in the item's history, as with the official apps.

## Protection

- Only encrypted items stay in memory, with the vault's key while it is open. A value is decrypted when it is shown or copied.
- The password is kept only if the box is ticked, in the Keychain, behind Face ID, on this phone alone. iOS erases it when the registered faces change.
- The screen is hidden when the app leaves the foreground, so that iOS keeps no picture of a key.

## Limits

- A copied key stays in the clipboard until the next copy, and Apple's shared clipboard may send it to your other devices.
- No reminder before an expiry: the dates are encrypted, and the vault is closed.
- No offline use, no deletion (do it in Vaultwarden), no two-step login.
- Bitwarden publishes its library for its own use, without support. Its version is pinned; the test against a real Vaultwarden must pass before changing it or updating Vaultwarden.
