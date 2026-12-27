// One file for the native shell: page, style, code and Bitwarden's library. The policy allows this
// code and style only, by their hash, and no connection at all.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const here = (file) => new URL(file, import.meta.url).pathname;
const { outputFiles } = await build({
  entryPoints: [here("app.js")],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: "safari16.4",
  charset: "utf8",
  loader: { ".wasm": "binary" },
});
const code = outputFiles[0].text.replaceAll("</script", "<\\/script");
const style = readFileSync(here("style.css"), "utf8");
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
const policy = `default-src 'none'; script-src ${hash(code)} 'wasm-unsafe-eval'; style-src ${hash(style)}; base-uri 'none'; form-action 'none'`;
const page = readFileSync(here("index.html"), "utf8")
  .replace("<!--policy-->", () => `<meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace("<!--style-->", () => `<style>${style}</style>`)
  .replace("<!--code-->", () => `<script>${code}</script>`);
mkdirSync(here("../assets"), { recursive: true });
writeFileSync(here("../assets/app.html"), page);
console.log(`assets/app.html, ${(page.length / 1e6).toFixed(1)} Mo`);
