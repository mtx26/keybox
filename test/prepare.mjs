// Keys of each type for app.test.mjs, and proof that a locked one refuses a new value.
import assert from "node:assert/strict";
import "../tools/shell.mjs";
import * as vault from "../web/vault.js";

export default async function prepare(account) {
  await vault.open(account);
  const locked = await vault.save({ name: "verrou", service: "Chiffrement", project: "Banc", value: "v", sync: vault.LOCKED });
  await assert.rejects(vault.save({ ...locked, value: "autre" }), /ne doit pas changer/);
  await vault.save({ name: "paire_a", service: "Paire A", project: "Banc", value: "a", sync: "À la main", pair: "paire_b" });
  await vault.save({ name: "paire_b", service: "Paire B", project: "Banc", value: "b", sync: "À la main", pair: "paire_a" });
  await vault.save({ name: "auto", service: "Automate", project: "Banc", value: "c", sync: "Automatique", places: "Secret Docker lia_cle\nFichier ~/.config/cle", targets: "Lia et coachbox, redémarrent\nScripts du serveur" });
  vault.close();
}
