// The only way out of the page: messages to the native shell (App.tsx). Its policy forbids any
// connection of its own, and the shell only reaches the vault's address.
const waiting = new Map();
let next = 0;

export function native(type, data = {}) {
  return new Promise((resolve, reject) => {
    const id = ++next;
    waiting.set(id, { resolve, reject });
    window.ReactNativeWebView.postMessage(JSON.stringify({ id, type, ...data }));
  });
}

window.fromNative = ({ id, value, error }) => {
  const asked = waiting.get(id);
  waiting.delete(id);
  error === undefined ? asked?.resolve(value) : asked?.reject(new Error(error));
};

// The last answer that was not a success, or the network's error with status 0: Bitwarden's library
// does not understand Vaultwarden's.
export const refusal = { status: 0, text: "" };

// Bitwarden's library calls fetch by itself.
window.fetch = async (input, init) => {
  const request = new Request(input, init);
  const body = ["GET", "HEAD"].includes(request.method) ? undefined : await request.text();
  const { status, headers, text } = await native("fetch", { url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body }).catch((e) => {
    Object.assign(refusal, { status: 0, text: e.message });
    throw e;
  });
  Object.assign(refusal, status < 400 ? { status: 0, text: "" } : { status, text });
  const response = new Response([204, 304].includes(status) ? null : text, { status, headers });
  Object.defineProperty(response, "url", { value: request.url }); // the library reads it
  return response;
};
