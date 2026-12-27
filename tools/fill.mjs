// Fills the vault from a list on standard input (docs/filling.md). Prints names, never a value.
import { randomUUID } from "node:crypto";
import { text } from "node:stream/consumers";
import "./shell.mjs";
import * as vault from "../web/vault.js";
import { signUp } from "./signup.mjs";

const { server, email, password, collection, organization, create, keys } = JSON.parse(await text(process.stdin));
const account = { server, email, password, device: randomUUID() };
try {
  if (create) {
    await signUp({ server, email, password, organization });
    console.log("Compte et organisation créés.");
  }
  try {
    await vault.open({ ...account, collection });
  } catch (e) {
    if (!e.message.includes("une seule collection")) throw e;
    // A run stopped before the renaming, or the first one.
    await vault.open({ ...account, collection: "Default collection" });
    await vault.renameCollection(collection);
    await vault.open({ ...account, collection });
  }
  const { keys: filled, missing } = await vault.list();
  const known = new Set([...filled, ...missing].flatMap((k) => k.places.split("\n")));
  let stored = 0;
  let empty = 0;
  const failed = [];
  for (const key of keys) {
    if (key.places.split("\n").some((place) => known.has(place))) continue;
    try {
      const { id } = await vault.save(key);
      if ((await vault.value(id)) !== (key.value ?? "")) throw new Error("la valeur relue diffère");
      key.value ? stored++ : empty++;
    } catch (e) {
      failed.push(`${key.name} : ${e.message}`);
    }
  }
  console.log(`${stored} clés rangées et relues, ${empty} à remplir à la main, ${known.size} emplacements déjà connus.`);
  if (failed.length) {
    console.log(["Échecs :", ...failed].join("\n  "));
    process.exitCode = 1;
  }
} catch (e) {
  console.log(`Arrêt : ${e.message}`);
  process.exitCode = 1;
} finally {
  vault.close();
}
