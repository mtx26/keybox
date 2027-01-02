// What tools/read.mjs says of a vault that does not open: 75 when it may pass by itself, 1 when its
// owner must act, and the reason. Needs `npm ci`, no Docker.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { build } from "esbuild";

const READER = "node_modules/.cache/read.mjs";
await build({ entryPoints: ["tools/read.mjs"], bundle: true, platform: "node", target: "node20", format: "esm", loader: { ".wasm": "binary" }, logLevel: "error", outfile: READER });

async function read(server) {
  const reader = spawn("node", [READER], { stdio: ["pipe", "pipe", "pipe"] });
  reader.stdin.end(JSON.stringify({ server, email: "robot@banc.test", password: "essai-secret", device: "5b0ae5a3-6f51-4c3b-9d4b-0f4a3a4c0003", collection: "Clés" }));
  const [said, [code]] = await Promise.all([text(reader.stderr), once(reader, "exit")]);
  assert.ok(!said.includes("essai-secret"));
  return { code, said };
}

const PRELOGIN = { kdf: 0, kdfIterations: 600000, kdfSettings: { kdfType: 0, iterations: 600000 }, salt: "robot@banc.test" };

async function answering(status, body, prelogin = PRELOGIN) {
  const server = createServer(async (request, response) => {
    await text(request);
    const first = prelogin && request.url.includes("prelogin");
    response.writeHead(first ? 200 : status, { "content-type": "application/json" }).end(JSON.stringify(first ? prelogin : body));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await read(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

async function closed() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  return read(`http://127.0.0.1:${port}`);
}

const cases = [
  ["a server in trouble", () => answering(503, {}, null), 75, /HTTP 503/],
  ["trouble after the first answer", () => answering(502, {}), 75, /HTTP 502/],
  ["too many tries", () => answering(429, {}), 75, /HTTP 429/],
  ["an address fetch refuses", () => read("http://127.0.0.1:1"), 75, /bad port/],
  ["nobody at the port", closed, 75, /ECONNREFUSED/],
  ["a name that does not exist", () => read("http://vault.invalid"), 75, /ENOTFOUND|EAI_AGAIN/],
  ["a refused password", () => answering(400, { error: "invalid_grant" }), 1, /mot de passe refusé/],
  ["a two-step login", () => answering(400, { error_description: "Two factor required." }), 1, /deux étapes/],
];
for (const [name, run, code, reason] of cases)
  test(name, async () => {
    const answer = await run();
    assert.equal(answer.code, code, answer.said);
    assert.match(answer.said, reason);
  });
