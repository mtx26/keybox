// Writes the collection's keys, values included, as JSON on standard output: for a program that
// applies them (docs/filling.md). Never run it in a terminal.
import { text } from "node:stream/consumers";
import "./shell.mjs";
import * as vault from "../web/vault.js";

if (process.stdout.isTTY) throw new Error("Values would show: send the output to a program.");
try {
  await vault.open(JSON.parse(await text(process.stdin)));
  const { keys, unreadable } = await vault.list(false);
  const values = [];
  for (const { id, name, places } of keys) values.push({ name, places: places.split("\n").filter(Boolean), value: await vault.value(id) });
  process.stdout.write(JSON.stringify({ keys: values, unreadable }));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  vault.close();
}
