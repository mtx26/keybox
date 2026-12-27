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
- `remove`: a list of places. Keys without a value whose places are all in it go to the vault's trash; a key with a value is never removed.
- Each stored value is read back and compared.

The list holds secrets: send it through a pipe, never a file.
