// The native shell: shows the page (web/) and does what a page cannot: reach the vault, keep the
// password behind Face ID, copy. The page asks by message (web/host.js).
import { useAssets } from "expo-asset";
import * as Clipboard from "expo-clipboard";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, useColorScheme, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

const SETTINGS = "settings";
const PASSWORD = "password";
const ON_THIS_PHONE = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const BEHIND_FACE_ID = {
  ...ON_THIS_PHONE,
  keychainService: "keybox.password",
  requireAuthentication: true,
  authenticationPrompt: "Ouvrir le coffre",
};

type Settings = { server?: string; email?: string; collection: string; device: string; remembered: boolean };
type Message = { id: number; type: string } & Record<string, any>;

async function readSettings(): Promise<Settings> {
  const kept = await SecureStore.getItemAsync(SETTINGS, ON_THIS_PHONE);
  if (kept) return JSON.parse(kept);
  // One identifier per installation: Vaultwarden shows one device.
  const first = { collection: "Clés", device: globalThis.crypto?.randomUUID?.() ?? uuid(), remembered: false };
  await SecureStore.setItemAsync(SETTINGS, JSON.stringify(first), ON_THIS_PHONE);
  return first;
}

// Names the device, protects nothing.
const uuid = () => "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

let server = ""; // the only address the page can reach

const ACTIONS: Record<string, (m: Message) => Promise<unknown>> = {
  settings: readSettings,
  server: async (m) => {
    if (!m.server.startsWith("https://")) throw new Error("L'adresse doit commencer par https://.");
    server = m.server;
  },
  fetch: async (m) => {
    if (!server || !m.url.startsWith(`${server}/`)) throw new Error("Adresse refusée.");
    const res = await fetch(m.url, { method: m.method, headers: m.headers, body: m.body, credentials: "omit", cache: "no-store" });
    return { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "" }, text: await res.text() };
  },
  remember: async ({ server, email, password }) => {
    const settings = { ...(await readSettings()), server, email, remembered: false };
    await SecureStore.deleteItemAsync(PASSWORD, BEHIND_FACE_ID);
    if (password && SecureStore.canUseBiometricAuthentication()) {
      await SecureStore.setItemAsync(PASSWORD, password, BEHIND_FACE_ID)
        .then(() => (settings.remembered = true))
        .catch(() => {}); // Face ID refused: the password will be typed
    }
    await SecureStore.setItemAsync(SETTINGS, JSON.stringify(settings), ON_THIS_PHONE);
    return settings;
  },
  password: async () => {
    const password = await SecureStore.getItemAsync(PASSWORD, BEHIND_FACE_ID).catch(() => {
      throw new Error("Face ID n'a pas abouti. Réessaie ou utilise le mot de passe.");
    });
    // iOS forgets it when the faces registered on the phone change.
    if (!password) throw new Error("Face ID a changé sur ce téléphone. Utilise le mot de passe.");
    return password;
  },
  copy: async (m) => void (await Clipboard.setStringAsync(m.text)),
  browse: async (m) => {
    if (m.url.startsWith("https://")) await Linking.openURL(m.url);
  },
};

export default function App() {
  const [assets] = useAssets([require("./assets/app.html")]);
  const [active, setActive] = useState(true);
  const web = useRef<WebView<{}>>(null);
  const dark = useColorScheme() === "dark";
  const page = assets?.[0].localUri;
  const background = dark ? "#111a20" : "#e6ebee";

  useEffect(() => {
    const watch = AppState.addEventListener("change", (state) => setActive(state === "active"));
    return () => watch.remove();
  }, []);

  async function answer({ nativeEvent }: WebViewMessageEvent) {
    const message: Message = JSON.parse(nativeEvent.data);
    const reply: { id: number; value?: unknown; error?: string } = { id: message.id };
    try {
      if (!Object.hasOwn(ACTIONS, message.type)) throw new Error("Action inconnue.");
      reply.value = await ACTIONS[message.type](message);
    } catch (e) {
      reply.error = e instanceof Error ? e.message : "Erreur inconnue.";
    }
    web.current?.injectJavaScript(`fromNative(${JSON.stringify(reply)});true`);
  }

  return (
    <View style={[styles.fill, { backgroundColor: background }]}>
      <StatusBar style="auto" />
      {page && (
        <WebView<{}>
          ref={web}
          style={{ backgroundColor: background }}
          source={{ uri: page }}
          originWhitelist={["file://*"]}
          // The page never leaves itself; links go through "browse".
          onShouldStartLoadWithRequest={(request) => request.url.split("#")[0] === page}
          onMessage={answer}
          onContentProcessDidTerminate={() => web.current?.reload()}
          contentInsetAdjustmentBehavior="never"
          allowsBackForwardNavigationGestures
          incognito
          cacheEnabled={false}
          webviewDebuggingEnabled={false}
        />
      )}
      {/* iOS photographs the application when it leaves the screen: hide the keys first. */}
      {!active && <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]} />}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
