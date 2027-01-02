// The vault, opened on the phone by Bitwarden's official library: it logs in, decrypts and
// encrypts. No encryption is written here. Only encrypted items stay in memory; a value is
// decrypted when it is asked for.
import * as sdk from "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.js";
import wasm from "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.wasm";
import { refusal } from "./host.js";

const VERSION = "2026.11.2"; // of the official clients this library goes with
const FIELDS = { service: "Service", project: "Projet", places: "Utilisée dans", created: "Créée le", expires: "Expire le", revoke: "Révoquer", sync: "Synchro", pair: "À changer avec", targets: "Va dans" }
export const LOCKED = "Ne pas changer";

let ready;
let session = null; // { client, token, api, collection, items }

function start() {
  return (ready ??= WebAssembly.instantiate(wasm, { "./bitwarden_wasm_internal_bg.js": sdk }).then(({ instance }) => {
    sdk.__wbg_set_wasm(instance.exports);
    instance.exports.__wbindgen_start?.();
  }));
}

// A failure that may pass by itself: its cause, never the answer's text, is for the log of a program.
const silent = (message) => new Error(message, { cause: refusal.status ? `HTTP ${refusal.status}` : refusal.text || "réponse non comprise" });

export async function open({ server, email, password, device, collection }) {
  await start();
  close();
  const settings = { identityUrl: `${server}/identity`, apiUrl: `${server}/api`, userAgent: "keybox", deviceType: "iOS", deviceIdentifier: device, bitwardenClientVersion: VERSION };
  const mine = { api: `${server}/api`, token: "", items: [] };
  const client = new sdk.PasswordManagerClient({ get_access_token: async () => mine.token }, settings, new sdk.ManagedSettingsClient());
  mine.client = client;
  let answer;
  let kdf;
  try {
    const login = client.auth().login();
    const preloginResponse = await login.get_password_prelogin(email);
    kdf = preloginResponse.kdf;
    const device_ = { deviceType: "iOS", deviceIdentifier: device, deviceName: "keybox", devicePushToken: undefined };
    ({ Authenticated: answer } = await login.login_via_password({ loginRequest: { clientId: "mobile", device: device_ }, email, password, preloginResponse }));
  } catch {
    if (/two.?factor/i.test(refusal.text)) throw new Error("Ce compte demande une connexion en deux étapes, que l'app ne connaît pas.");
    if (refusal.status === 429) throw silent("Trop d'essais. Attends une minute.");
    if ([400, 401].includes(refusal.status)) throw new Error("Adresse ou mot de passe refusé.");
    throw silent("Vaultwarden ne répond pas. Vérifie l'adresse et la connexion.");
  }
  mine.token = answer.accessToken;
  session = mine;
  try {
    const data = await sync();
    // From the sync: since Vaultwarden 1.38 the library no longer finds it in the login answer.
    const { salt, masterKeyWrappedUserKey, containedKeyId } = data.userDecryption.masterPasswordUnlock;
    await client.crypto().initialize_user_crypto({
      userId: data.profile.id,
      kdfParams: kdf,
      email,
      accountCryptographicState: answer.wrappedAccountCryptoState ?? { V1: { private_key: data.profile.privateKey } },
      method: { masterPasswordUnlock: { password, master_password_unlock: { kdf, salt, masterKeyWrappedUserKey, containedKeyId: containedKeyId ?? undefined } } },
    });
    await client.crypto().initialize_org_crypto({ organizationKeys: new Map(data.profile.organizations.map((o) => [o.id, o.key])) });
    const found = client.vault().collections().decrypt_list(data.collections).filter((c) => c.name.normalize() === collection.normalize());
    if (found.length !== 1) throw new Error(`Ce compte doit voir une seule collection « ${collection} ».`);
    mine.collection = found[0];
    keep(data);
  } catch (e) {
    close();
    throw e instanceof Error ? e : new Error("Le coffre s'est ouvert mais sa lecture a échoué.");
  }
}

export function close() {
  session?.client.free();
  session = null;
}

function current() {
  if (!session) throw new Error("Le coffre est fermé.");
  return session;
}

async function api(path, method = "GET", body) {
  const { api: base, token } = current();
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Bitwarden-Client-Version": VERSION },
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw silent("Vaultwarden n'a pas répondu. Réessaie.");
  });
  if (res.ok) return res.json().catch(() => null); // a deletion answers nothing
  if (method !== "GET") throw new Error("Le coffre a refusé l'enregistrement. Vérifie que le compte a la permission « Edit items » sur la collection.");
  throw silent("Vaultwarden n'a pas répondu. Réessaie.");
}

const sync = () => api("/sync?excludeDomains=true");

// For tools/watch.mjs: Vaultwarden's channel for connected applications.
export const channel = () => `${current().api.replace(/^http/, "ws").replace(/\/api$/, "")}/notifications/hub?access_token=${current().token}`;

// For tools/fill.mjs: a new organisation comes with « Default collection ».
export async function renameCollection(name) {
  const { client, collection } = current();
  const { name: sealed } = client.vault().collections().encrypt({ ...collection, name });
  await api(`/organizations/${collection.organizationId}/collections/${collection.id}`, "PUT", { name: sealed, externalId: collection.externalId, users: [], groups: [] });
}

// For tools/fill.mjs: to the vault's trash, and only a key without a value, or whose value holds
// the one of a key that stays (an address with a password in it).
export async function remove(id, staying) {
  const secret = (await decrypt(id)).login?.password;
  if (secret) {
    const others = await Promise.all(staying.map(value));
    if (!others.some((v) => v.trim() && [v.trim(), encodeURIComponent(v.trim())].some((part) => secret.includes(part))))
      throw new Error("Cette clé a une valeur qu'aucune autre ne contient.");
  }
  await api(`/ciphers/${id}/delete`, "PUT");
}

// For tools/reader.mjs: an account that can only view the collection. Its owner still has to confirm it.
export async function inviteReader(email) {
  const { collection } = current();
  await api(`/organizations/${collection.organizationId}/users/invite`, "POST", {
    emails: [email], type: 2, permissions: {}, groups: [], accessSecretsManager: false,
    collections: [{ id: collection.id, readOnly: true, hidePasswords: false, manage: false }],
  });
  return collection.organizationId;
}

function keep(data) {
  const mine = current();
  mine.items = data.ciphers.filter((c) => c.type === 1 && !c.deletedDate && c.collectionIds?.includes(mine.collection.id));
}

const cipher = () => current().client.vault().ciphers();

async function decrypt(id) {
  const item = current().items.find((c) => c.id === id);
  if (!item) throw new Error("Cette clé n'est plus dans le coffre.");
  return cipher().decrypt(item);
}

// Everything but the value.
function describe(view) {
  const field = (label) => view.fields?.find((f) => f.name === label)?.value ?? "";
  const key = { id: view.id, name: view.name, use: view.notes ?? "", filled: Boolean(view.login?.password) };
  for (const [name, label] of Object.entries(FIELDS)) key[name] = field(label);
  return key;
}

// An item without a value is a known key still to be filled.
export async function list(fresh = true) {
  if (fresh) keep(await sync());
  const { successes, failures } = await cipher().decrypt_list_full_with_failures(current().items);
  const all = successes.map(describe);
  return { keys: all.filter((k) => k.filled), missing: all.filter((k) => !k.filled), unreadable: failures.length };
}

export const value = async (id) => (await decrypt(id)).login?.password ?? "";

const today = () => new Date().toLocaleDateString("sv-SE");

export async function save(form) {
  const mine = current();
  keep(await sync()); // never overwrite a change made elsewhere
  const old = form.id ? await decrypt(form.id) : null;
  const before = old && describe(old);
  // Untrimmed: a private key ends with a line break.
  const secret = form.value?.trim() ? form.value : "";
  const key = Object.fromEntries(["name", "use", ...Object.keys(FIELDS)].map((name) => [name, (form[name] ?? before?.[name] ?? "").trim()]));
  if (!key.name) throw new Error("Il faut un nom.");
  if (secret && before?.filled && before.sync === LOCKED && secret !== old.login.password) throw new Error("Cette clé ne doit pas changer : ce qu'elle protège deviendrait illisible.");
  // A new value is a new key, unless the form gives its date.
  if (secret && (!key.created || (before?.filled && key.created === before.created))) key.created = today();
  const now = new Date().toISOString();
  const labels = Object.values(FIELDS);
  const replaced = secret && before?.filled && old.login.password !== secret;
  const view = {
    ...(old ?? {
      organizationId: mine.collection.organizationId, collectionIds: [mine.collection.id], type: 1, favorite: false, reprompt: 0,
      organizationUseTotp: false, edit: true, viewPassword: true, creationDate: now, revisionDate: now,
    }),
    name: key.name,
    notes: key.use || undefined,
    login: { ...old?.login, password: secret || old?.login?.password, ...(replaced && { passwordRevisionDate: now }) },
    fields: [
      ...(old?.fields ?? []).filter((f) => !labels.includes(f.name)),
      ...Object.entries(FIELDS).filter(([name]) => key[name]).map(([name, label]) => ({ name: label, value: key[name], type: 0 })),
    ],
    // As the official applications do: the last five values stay readable in Vaultwarden.
    ...(replaced && { passwordHistory: [{ password: old.login.password, lastUsedDate: now }, ...(old.passwordHistory ?? [])].slice(0, 5) }),
  };
  const { cipher: sealed, encryptedFor } = await cipher().encrypt(view);
  const saved = old
    ? await api(`/ciphers/${old.id}`, "PUT", { ...sealed, encryptedFor, lastKnownRevisionDate: old.revisionDate })
    : await api("/ciphers/create", "POST", { cipher: { ...sealed, encryptedFor }, collectionIds: [mine.collection.id] });
  keep(await sync());
  return describe(await decrypt(saved.id));
}
