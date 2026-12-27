// Stands in for the native shell, so that web/vault.js runs in Node. Import it before vault.js.
const send = globalThis.fetch;
globalThis.window = globalThis;
globalThis.ReactNativeWebView = {
  postMessage: async (data) => {
    const { id, url, method, headers, body } = JSON.parse(data);
    try {
      const res = await send(url, { method, headers, body });
      window.fromNative({ id, value: { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "" }, text: await res.text() } });
    } catch (e) {
      window.fromNative({ id, error: e.message });
    }
  },
};
