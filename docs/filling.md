# Filling the vault from a list

`tools/fill.sh` reads a JSON list on its standard input, makes the app's account if asked, and stores the keys in its collection with the code the app uses. It prints names, never a value. Needs Docker and `npm ci`.

```json
{
  "server": "https://vault.example.com", "email": "keys@example.com", "password": "…",
  "collection": "Clés", "organization": "Clés", "create": true,
  "keys": [{ "name": "…", "use": "…", "service": "…", "project": "…", "places": "one per line", "created": "2026-01-31", "expires": "", "revoke": "https://…", "value": "…" }]
}
```

- `create`: signs up through Vaultwarden's own web page, then makes the organisation. Vaultwarden must accept the address: open sign-ups, or an invitation. The account then owns this organisation and sees nothing else. Its collection takes the name `collection`.
- A key without a value is stored empty: the app lists it under « À remplir ».
- A key with a place the vault already knows is skipped, or receives the value if it had none, so a stopped run can be started again. If it stopped between the account and the organisation, make the organisation by hand in Vaultwarden's web page, then use `"create": false`.
- `moved`: `{ "<old place>": "<new place>" }`, when the server renamed or joined them. Give `targets` too: the words follow the order of the places.
- `types`: `{ "<place>": "Automatique" | "À la main" | "Ne pas changer" }`, written in the field `Synchro` of the keys that have this place; the strictest wins. The app then says what a change does. The app has no « Modifier » button for a filled key « Ne pas changer » and refuses a new value for it; Vaultwarden's own page does not know this. The program that applies the keys keeps its own rules.
- `together`, with `types`: groups of places whose keys must change at the same time, `[["<place>", "<place>"]]`. Written in the field `À changer avec`; the app links these keys.
- `targets`, with `types`: `{ "<place>": "Lia et coachbox, redémarrent" }`, where the key goes in words, in the field `Va dans`; the app shows it above the exact place.
- `remove`: a list of places. Keys whose places are all in it go to the vault's trash, if they have no value or if theirs contains the value of a key that stays, such as an address with a password in it. Any other key with a value is refused.
- Each stored value is read back and compared.

The list holds secrets: send it through a pipe, never a file.

## Reading the vault from a program

`tools/read.sh` takes `server`, `email`, `password`, `device` (a UUID, the same each time) and `collection` as JSON on its standard input, and writes `{ "keys": [{ "name", "places": [], "value" }], "unreadable": 0 }`. Keys without a value are left out. It refuses to write to a terminal. An account that can only view the collection is enough: `tools/fill.sh reader` makes one from `{ "server", "email", "password", "collection", "reader": { "email", "password" } }`, where the first account owns the organisation. Vaultwarden must allow invitations.

When the vault does not open, `tools/read.sh` ends with 75 if that may pass by itself (no answer, server in trouble, too many tries) and 1 otherwise; the reason is on its standard error.
