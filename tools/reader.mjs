// Makes the account a program reads the vault with (docs/filling.md): it can only view the collection.
// The owner's page confirms it, since the page encrypts the organisation's key for the new account.
import { randomUUID } from "node:crypto";
import { text } from "node:stream/consumers";
import "./shell.mjs";
import { webkit } from "playwright-core";
import * as vault from "../web/vault.js";
import { signUp } from "./signup.mjs";

const { server, email, password, collection, reader } = JSON.parse(await text(process.stdin));
let browser;
try {
  await vault.open({ server, email, password, device: randomUUID(), collection });
  const organization = await vault.inviteReader(reader.email);
  vault.close();
  await signUp({ server, ...reader });
  browser = await webkit.launch();
  const page = await (await browser.newContext({ locale: "en-US", viewport: { width: 1300, height: 950 }, ignoreHTTPSErrors: process.env.TEST_TLS === "1" })).newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(`${server}/#/login`);
  await page.fill("input[type=email]", email);
  await page.keyboard.press("Enter");
  await page.fill("input[type=password]", password);
  await page.keyboard.press("Enter");
  await page.waitForURL(/#\/(setup-extension|vault)/);
  await page.goto(`${server}/#/organizations/${organization}/members`);
  const member = page.locator("tr", { hasText: reader.email });
  await member.getByRole("button", { name: "Options" }).click();
  await page.getByRole("menuitem", { name: /Confirm/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
  await page.waitForResponse((r) => r.url().endsWith("/confirm") && r.ok()).catch(() => {});
  await vault.open({ server, ...reader, device: randomUUID(), collection }); // proves it sees the collection
  const { keys } = await vault.list(false);
  const refused = await vault.save({ name: "essai" }).then(() => false, () => true);
  if (!refused) throw new Error("Ce compte peut écrire dans le coffre : retire-le.");
  console.log(`Compte de lecture prêt : il voit ${keys.length} clés et ne peut rien changer.`);
} catch (e) {
  console.log(`Arrêt : ${e.message.split("\n")[0]}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
