// Makes an account and its organisation through Vaultwarden's own web page, which creates their keys.
// The organisation comes with the collection « Default collection » (the page is in English).
import { webkit } from "playwright-core";

export async function signUp({ server, email, password, organization }) {
  const browser = await webkit.launch();
  try {
    const page = await (await browser.newContext({ locale: "en-US", ignoreHTTPSErrors: process.env.TEST_TLS === "1" })).newPage();
    page.setDefaultTimeout(15_000);
    await page.goto(`${server}/#/signup`);
    await page.fill("#register-start_form_input_email", email);
    await page.click("button[type=submit]");
    await page.fill("#input-password-form_new-password", password);
    await page.fill("#input-password-form_new-password-confirm", password);
    await page.uncheck("#input-password-form_check-for-breaches");
    await page.click("button[type=submit]");
    const weak = page.getByText(/^Weak .*master password$/).waitFor().then(() => "weak", () => "");
    if ((await Promise.race([page.waitForURL(/#\/(setup-extension|vault)/), weak])) === "weak") throw new Error("Mot de passe trop facile à deviner : choisis-en un plus long.");
    if (!organization) return;
    await page.goto(`${server}/#/create-organization`);
    await page.fill("input[formcontrolname=name]", organization);
    await page.fill("input[formcontrolname=billingEmail]", email);
    await page.click("button[type=submit]");
    await page.waitForURL(/organizations\/.+\/vault/);
  } finally {
    await browser.close();
  }
}
