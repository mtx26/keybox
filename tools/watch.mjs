// Says « change » on standard output each time Vaultwarden tells connected applications that
// something changed (docs/sync.md). Same input as read.mjs. Ends when the channel closes.
import { text } from "node:stream/consumers";
import "./shell.mjs";
import * as vault from "../web/vault.js";

const PING = 6; // SignalR over MessagePack: [length, [type, …]]
try {
  await vault.open(JSON.parse(await text(process.stdin)));
  const socket = new WebSocket(vault.channel());
  socket.binaryType = "arraybuffer";
  socket.onopen = () => {
    socket.send('{"protocol":"messagepack","version":1}\x1e');
    console.log("open");
  };
  let heard = Date.now();
  socket.onmessage = ({ data }) => {
    heard = Date.now();
    if (typeof data === "string") return;
    const bytes = new Uint8Array(data);
    if (bytes.length > 4 && bytes[2] !== PING) console.log("change");
  };
  socket.onclose = socket.onerror = () => process.exit(1);
  // Vaultwarden pings every 15 seconds: silence means a dead connection.
  setInterval(() => Date.now() - heard > 90_000 && process.exit(1), 30_000);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
