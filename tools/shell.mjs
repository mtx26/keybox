// Stands in for the native shell, so that web/vault.js runs in Node. Import it before vault.js.
import net from "node:net";

// Node gives an address 250 ms, then tries the next one. Where IPv6 leads nowhere, a slow moment was a failure.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

// Ends a program that could not read the vault: 75 (EX_TEMPFAIL) if that may pass by itself.
export function fail(e) {
  console.error(e.cause ? `${e.message} (${e.cause})` : e.message);
  process.exitCode = e.cause ? 75 : 1;
}

const send = globalThis.fetch;
globalThis.window = globalThis;
globalThis.ReactNativeWebView = {
  postMessage: async (data) => {
    const { id, url, method, headers, body } = JSON.parse(data);
    try {
      const res = await send(url, { method, headers, body });
      window.fromNative({ id, value: { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "" }, text: await res.text() } });
    } catch (e) {
      window.fromNative({ id, error: e.cause?.code ?? e.cause?.message ?? e.message });
    }
  },
};
