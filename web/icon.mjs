// Draws assets/icon.png from the page's own key. Run it by hand when the drawing changes.
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
const key = "M42 4a38 38 0 1 0 0 76 38 38 0 0 0 36-26H92L99 48H110L117 58 124 40H135L142 58 149 52H160L167 58 174 44H185L192 58H202L210 42 200 30H78A38 38 0 0 0 42 4ZM28 32a10 10 0 1 1 0 20 10 10 0 0 1 0-20Z";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(`<body style="margin:0"><svg width="1024" height="1024" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="#174f6e"/><path transform="translate(512 512) rotate(-45) scale(3.700) translate(-107 -42)" fill="#e3b04b" fill-rule="evenodd" d="${key}"/></svg>`);
writeFileSync(new URL("../assets/icon.png", import.meta.url), await page.screenshot());
await browser.close();
