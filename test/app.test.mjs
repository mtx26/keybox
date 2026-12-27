// The page of the application in WebKit, against a real Vaultwarden (test/run.sh). A stand-in for
// the native shell answers its messages.
import assert from "node:assert/strict";
import { webkit, devices } from "playwright-core";

const [server, email, password, collection, out] = [process.env.SERVER, process.env.EMAIL, process.env.PASSWORD, process.env.COLLECTION, process.env.OUT];
const browser = await webkit.launch();
const context = await browser.newContext({ ...devices["iPhone 13"], locale: "fr-BE", colorScheme: process.env.SCHEME || "light" });
const page = await context.newPage();
page.setDefaultTimeout(8000);

const errors = [];
const urls = [];
const bodies = [];
let copied = "";
let kept = null;
let settings = { collection, device: "5b0ae5a3-6f51-4c3b-9d4b-0f4a3a4c0002", remembered: false };
const actions = {
  settings: () => settings,
  server: () => {},
  fetch: async (m) => {
    urls.push(m.url);
    bodies.push(m.body ?? "");
    assert.ok(m.url.startsWith(`${server}/`));
    const res = await fetch(m.url, { method: m.method, headers: m.headers, body: m.body });
    return { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "" }, text: await res.text() };
  },
  remember: ({ server, email, password }) => ((kept = password), (settings = { ...settings, server, email, remembered: Boolean(password) })),
  password: () => kept,
  copy: (m) => void (copied = m.text),
  browse: () => {},
};
await page.exposeFunction("toShell", async (data) => {
  const message = JSON.parse(data);
  const reply = { id: message.id };
  try {
    reply.value = await actions[message.type](message);
  } catch (e) {
    reply.error = e.message;
  }
  page.evaluate((r) => window.fromNative(r), reply).catch(() => {});
});
await page.addInitScript(() => (window.ReactNativeWebView = { postMessage: (data) => window.toShell(data) }));
page.on("pageerror", (e) => errors.push(e.message));

const seen = (selector) => page.waitForSelector(`${selector}:not([hidden])`);
const shot = (name) => out && page.screenshot({ path: `${out}/${name}.png` });
const shown = async () => {
  await page.click("#show");
  await seen("#k-value");
  return page.locator("#k-value").textContent();
};
const step = async (name, work) => {
  const start = Date.now();
  try {
    await work();
    console.log(`ok   ${name} (${Date.now() - start} ms)`);
  } catch (e) {
    console.log(`FAIL ${name}: ${e.message.slice(0, 400)}`);
    console.log("message:", await page.locator("#alert").textContent(), errors);
    await shot("fail");
    await browser.close();
    process.exit(1);
  }
};
const secret = `fausse-valeur-${Date.now()}\nligne 2\n`;

await step("a refused password", async () => {
  await page.goto(new URL("../assets/app.html", import.meta.url).href);
  await seen("#v-open");
  await shot("1-ouvrir");
  await page.fill("[name=server]", server);
  await page.fill("[name=email]", email);
  await page.fill("[name=password]", "faux");
  await page.click("#f-open button");
  await seen("#dismiss");
  assert.match(await page.locator("#alert").textContent(), /refusé/);
  await page.click("#dismiss");
});
await step("opens the vault", async () => {
  await page.fill("[name=password]", password);
  await page.click("#f-open button");
  await seen("#v-list");
  assert.equal(await page.inputValue("[name=password]"), "");
});
await step("adds a key", async () => {
  await page.click("#add");
  for (const [name, value] of Object.entries({ value: secret, name: "essai_cle", service: "Essai", project: "Banc", expires: "2030-01-05" })) await page.fill(`#f-edit [name=${name}]`, value);
  await page.selectOption("#e-kind", "other");
  await page.fill("#e-place input", "Le compte du banc");
  await page.click("#e-join");
  await page.click("#f-edit .main");
  await seen("#v-key");
  await shot("2-cle");
  assert.equal(await shown(), secret);
});
await step("edits it without a new value", async () => {
  await page.click("#edit");
  await page.fill("#f-edit [name=use]", "Vérifier l'app");
  await page.click("#f-edit .main");
  await seen("#v-key");
  assert.equal(await shown(), secret);
  assert.ok(await page.locator("#k-todo").isHidden());
});
await step("changes the value and says where to replace it", async () => {
  await page.click("#edit");
  await page.fill("#f-edit [name=value]", "fausse-2");
  await page.click("#f-edit .main");
  await seen("#k-todo");
  assert.match(await page.locator("#k-todo").textContent(), /Le compte du banc/);
  assert.equal(await shown(), "fausse-2");
});
await step("shows the type, blocks a locked key and links the ones to change together", async () => {
  const { randomUUID } = await import("node:crypto");
  await import("../node_modules/.cache/prepare.mjs").then((m) => m.default({ server, email, password, collection, device: randomUUID() }));
  await page.reload();
  await seen("#v-open");
  if (await page.locator("#other").isVisible()) await page.click("#other");
  await page.fill("[name=server]", server);
  await page.fill("[name=email]", email);
  await page.fill("[name=password]", password);
  await page.click("#f-open button");
  await seen("#v-list");
  await shot("5-types");
  await page.locator(".row", { hasText: "verrou" }).click();
  await seen("#k-type");
  await shot("6-verrou");
  await page.click("#edit");
  await seen("#v-edit");
  assert.ok(await page.locator("#f-edit [name=value]").isHidden());
  await page.click("#v-edit .back");
  await seen("#v-key");
  await page.click("#v-key .back");
  await seen("#v-list");
  await page.locator(".row", { hasText: "paire_a" }).first().click();
  await seen("#k-pair");
  await page.click("#edit");
  await page.fill("#f-edit [name=value]", "fausse-3");
  await page.click("#f-edit .main");
  await seen("#k-todo");
  await shot("7-paire");
  await page.locator("#k-todo button", { hasText: "paire_b" }).click();
  await page.waitForFunction(() => document.getElementById("k-title").textContent === "Paire B");
  await page.click("#v-key .back");
  await seen("#v-key");
});
await step("says where a key goes", async () => {
  await page.click("#v-key .back");
  await seen("#v-list");
  await page.locator(".row", { hasText: "Automate" }).click();
  await page.waitForFunction(() => document.getElementById("k-type").textContent.includes("Lia et coachbox"));
  await shot("8-destinations");
  await page.click("#edit");
  await page.fill("#f-edit [name=value]", "fausse-4");
  await page.click("#f-edit .main");
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("Lia et coachbox"));
});
await step("creates a key linked to GitHub, and refuses a wrong place", async () => {
  await page.click("#v-key .back");
  await seen("#v-list");
  await page.click("#add");
  for (const [name, value] of Object.entries({ value: "fausse-5", name: "jeton deploy", service: "Hébergeur", project: "Banc" })) await page.fill(`#f-edit [name=${name}]`, value);
  await page.selectOption("#e-kind", "github");
  assert.equal(await page.inputValue("#e-place input"), "JETON_DEPLOY");
  await page.fill("#e-repository input", "depot");
  await page.click("#e-join");
  await seen("#dismiss");
  assert.match(await page.locator("#alert").textContent(), /compte\/depot/);
  await page.fill("#e-repository input", "moi/depot");
  await page.locator("#e-places").scrollIntoViewIfNeeded();
  await shot("9-relier");
  await page.click("#e-join");
  await page.selectOption("#e-kind", "docker"); // not joined: saving must not lose it
  await page.fill("#e-place input", "jeton_deploy");
  await page.click("#f-edit .main");
  await seen("#v-key");
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("GitHub, dépôt depot"));
  await shot("10-reliee");
  assert.match(await page.locator("#k-type").textContent(), /Le serveur la met ici.*JETON_DEPLOY.*jeton_deploy/);
  await page.click("#edit");
  await page.locator("#e-where .take").first().click();
  await page.click("#f-edit .main");
  await seen("#v-key");
  assert.doesNotMatch(await page.locator("#k-type").textContent(), /JETON_DEPLOY/);
});
await step("copies from the list", async () => {
  await page.click("#v-key .back");
  await seen("#v-list");
  await shot("3-liste");
  await page.fill("#search", "essai banc");
  await page.locator(".take").first().click();
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("copiée"));
  assert.equal(copied, "fausse-2");
});
await step("closes, then opens with the remembered password", async () => {
  await page.click("#close");
  await seen("#face");
  await shot("4-face-id");
  assert.equal(await page.locator("#keys").textContent(), "");
  await page.click("#face");
  await seen("#v-list");
});
await step("closes by itself, also after the phone slept", async () => {
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 6 * 60_000;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await seen("#v-open");
});
await step("nothing readable left the phone, and no page error", async () => {
  const sent = bodies.join("\n") + urls.join("\n");
  for (const clear of [password, "fausse-valeur", "fausse-2", "essai_cle"]) assert.ok(!sent.includes(clear), clear);
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
});
await browser.close();
