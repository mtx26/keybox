// Prepares the throwaway Vaultwarden through its own web page: an account and an organisation,
// which comes with the collection « Default collection ».
import { webkit } from "playwright-core";

const { SERVER, EMAIL, PASSWORD } = process.env;
const browser = await webkit.launch();
const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
page.setDefaultTimeout(20_000);
await page.goto(`${SERVER}/#/signup`);
await page.fill("#register-start_form_input_email", EMAIL);
await page.click("button[type=submit]");
await page.fill("#input-password-form_new-password", PASSWORD);
await page.fill("#input-password-form_new-password-confirm", PASSWORD);
await page.uncheck("#input-password-form_check-for-breaches");
await page.click("button[type=submit]");
await page.waitForURL(/setup-extension|vault/);
await page.goto(`${SERVER}/#/create-organization`);
await page.fill("input[formcontrolname=name]", "Banc");
await page.fill("input[formcontrolname=billingEmail]", EMAIL);
await page.click("button[type=submit]");
await page.waitForURL(/organizations\/.+\/vault/);
await browser.close();
console.log("ok   Vaultwarden is ready");
