// Fills the vault from a list on standard input (docs/filling.md). Prints names, never a value.
import { randomUUID } from "node:crypto";
import { text } from "node:stream/consumers";
import "./shell.mjs";
import * as vault from "../web/vault.js";
import { signUp } from "./signup.mjs";

const { server, email, password, collection, organization, create, keys = [], remove = [], moved = {}, types = {}, together = [], targets = {} } = JSON.parse(await text(process.stdin));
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
  const before = await vault.list();
  const chosen = (k) => k.places && k.places.split("\n").every((place) => remove.includes(place));
  const staying = before.keys.filter((k) => !chosen(k)).map((k) => k.id);
  const failed = [];
  let removed = 0;
  for (const key of [...before.keys, ...before.missing].filter(chosen)) {
    try {
      await vault.remove(key.id, staying);
      removed++;
    } catch (e) {
      failed.push(`${key.name} : ${e.message}`);
    }
  }
  if (remove.length) console.log(`${removed} clés mises à la corbeille.`);
  const { keys: filled, missing } = await vault.list();
  const known = new Set([...filled, ...missing].flatMap((k) => k.places.split("\n")));
  let stored = 0;
  let empty = 0;
  for (const key of keys) {
    const places = key.places.split("\n");
    const waiting = key.value && missing.find((k) => k.places.split("\n").some((place) => places.includes(place)));
    if (!waiting && places.some((place) => known.has(place))) continue;
    try {
      const { id } = await vault.save(waiting ? { ...waiting, created: key.created, value: key.value } : key);
      if ((await vault.value(id)) !== (key.value ?? "")) throw new Error("la valeur relue diffère");
      key.value ? stored++ : empty++;
    } catch (e) {
      failed.push(`${key.name} : ${e.message}`);
    }
  }
  for (const key of Object.keys(moved).length ? await vault.list().then((l) => [...l.keys, ...l.missing]) : []) {
    const places = [...new Set(key.places.split("\n").map((place) => moved[place] ?? place))].join("\n");
    if (places === key.places) continue;
    try {
      await vault.save({ ...key, places });
      console.log(`${key.name} : emplacements mis à jour.`);
    } catch (e) {
      failed.push(`${key.name} : ${e.message}`);
    }
  }
  // A key used in several places has the strictest of their types.
  const RANK = ["Automatique", "À la main", "Ne pas changer"];
  let typed = 0;
  const now = await vault.list();
  const all = [...now.keys, ...now.missing];
  for (const key of Object.keys(types).length ? all : []) {
    const sync = RANK[Math.max(...key.places.split("\n").map((place) => RANK.indexOf(types[place])))];
    const places = key.places.split("\n");
    const groups = together.filter((group) => group.some((place) => places.includes(place))).flat();
    const pair = all.filter((k) => k.id !== key.id && k.places.split("\n").some((place) => groups.includes(place))).map((k) => k.name).join("\n");
    const words = places.map((place) => targets[place] ?? "").join("\n").trimEnd();
    if (!sync || (sync === key.sync && pair === key.pair && words === key.targets)) continue;
    try {
      await vault.save({ ...key, sync, pair, targets: words });
      typed++;
    } catch (e) {
      failed.push(`${key.name} : ${e.message}`);
    }
  }
  if (typed) console.log(`${typed} clés ont reçu leur type.`);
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
