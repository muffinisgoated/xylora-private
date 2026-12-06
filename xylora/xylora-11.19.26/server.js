import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "node:crypto";
import net from "node:net";
import { Server } from "socket.io";
import websocket from "@fastify/websocket";
import { Readable } from "node:stream";
import { readFile, writeFile, rename, open, stat, unlink } from "fs/promises";
import { existsSync, watchFile, readFileSync, statSync } from "fs";
import fsSync from "fs";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 18721);
const ASTRA_ORIGIN = "https://astra-education.top";
const ASTRA_ASSIGNMENTS_URL = `${ASTRA_ORIGIN}/api/v1/assignments`;
const ASTRA_GAMES_URL = `${ASTRA_ORIGIN}/api/cg/games`;

const STATS_FILE = path.join(__dirname, "stats.json");
const STATS_LOCK_FILE = path.join(__dirname, "stats.json.lock");
const ONLINE_FILE = path.join(__dirname, "online.json");
const MINECRAFT_BACKEND = { host: "127.0.0.1", port: 25662 };
const MAX_MINECRAFT_BRIDGES = 70;
const MINECRAFT_BRIDGE_MAX_BUFFER = 8 * 1024 * 1024;
const MINECRAFT_BRIDGE_IDLE_TIMEOUT = 120_000;
const MINECRAFT_BACKEND_CONNECT_TIMEOUT = 30_000;
const MINECRAFT_BACKEND_RETRY_DELAY = 500;
const MINECRAFT_WEBSOCKET_PING_INTERVAL = 30_000;
const MINECRAFT_WEBSOCKET_PONG_TIMEOUT = 60_000;

const connectionHits = new Map();
let activeMinecraftBridges = 0;
let astraGamesCache = null;
let astraGamesCacheExpiresAt = 0;
setInterval(() => connectionHits.clear(), 10 * 1000);

// Origins allowed to call the API / sockets / Minecraft relay from the jsDelivr-hosted SVG.
const CDN_ORIGINS = new Set([
  "https://cdn.jsdelivr.net",
  "https://fastly.jsdelivr.net",
  "https://gcore.jsdelivr.net",
  "https://testingcf.jsdelivr.net",
]);

const app = Fastify({
  logger: { level: "warn" },
  disableRequestLogging: true,
  trustProxy: 1,
  bodyLimit: 20 * 1024,
});

app.addHook("onRequest", async (request, reply) => {
  const origin = request.headers.origin;
  if (!origin || !CDN_ORIGINS.has(origin)) return;
  reply.header("Access-Control-Allow-Origin", origin);
  reply.header("Vary", "Origin");
  if (request.method === "OPTIONS") {
    reply
      .header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
      .header("Access-Control-Allow-Headers", "Content-Type")
      .header("Access-Control-Max-Age", "86400");
    return reply.code(204).send();
  }
});

await app.register(cookie);

await app.register(rateLimit, {
  global: false,
  addHeaders: {
    "x-ratelimit-limit": true,
    "x-ratelimit-remaining": true,
    "x-ratelimit-reset": true,
  },
});

await app.register(websocket, {
  options: {
    maxPayload: 4 * 1024 * 1024,
    perMessageDeflate: false,
  },
});

const server = app.server;
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.maxConnections = 5000;

const io = new Server(server, {
  cors: { origin: [...CDN_ORIGINS] },
  transports: ["polling", "websocket"],
  pingInterval: 40000,
  pingTimeout: 60000,
  maxHttpBufferSize: 1e5,
  allowRequest: (req, callback) => {
    const ip =
      (req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress || "")
        .trim();

    const count = (connectionHits.get(ip) || 0) + 1;
    connectionHits.set(ip, count);

    callback(null, count <= 20);
  },
});

function isSameSiteMinecraftOrigin(request) {
  const origin = request.headers.origin;
  const host = (request.headers["x-forwarded-host"] || request.headers.host)?.toLowerCase();
  if (origin && CDN_ORIGINS.has(origin)) return true;
  if (!origin || !host) return false;

  try {
    const parsedOrigin = new URL(origin);
    const forwardedProtocol = request.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
    const expectedProtocol = forwardedProtocol === "https" || request.protocol === "https"
      ? "https:"
      : "http:";
    return parsedOrigin.protocol === expectedProtocol && parsedOrigin.host === host;
  } catch {
    return false;
  }
}

const minecraftWebSocketOptions = {
  websocket: true,
  preValidation: async (request, reply) => {
    if (!isSameSiteMinecraftOrigin(request)) {
      return reply.code(403).send("Minecraft WebSocket connections must come from this site.");
    }

    if (activeMinecraftBridges >= MAX_MINECRAFT_BRIDGES) {
      request.log.warn(
        { activeBridges: activeMinecraftBridges },
        "Rejecting Minecraft connection at relay capacity"
      );
      return reply.code(503).send("The Xylora test server is full.");
    }
  },
};


const MC_ACCOUNTS_FILE = path.join(__dirname, "data", "mc-accounts.json");
const MC_AUTH_SECONDS = 80;
const MC_AUTH_PBKDF2_ITERATIONS = 210_000;
const MC_AUTH_MAX_ATTEMPTS_PER_CONNECTION = 5;
const MC_AUTH_LOCK_FAILURES = 5;
const MC_AUTH_LOCK_MS = 5 * 60_000;
const MC_AUTH_REGISTER_PER_IP_PER_HOUR = 50;
let mcAccounts = {};
try {
  mcAccounts = JSON.parse(readFileSync(MC_ACCOUNTS_FILE, "utf8"));
} catch {
  mcAccounts = {};
}
let mcAccountsWrite = Promise.resolve();
const mcLoginFailures = new Map();
const mcRegistrationsByIp = new Map();

const MC_IPS_FILE = path.join(__dirname, "data", "mc-ips.json");
const MC_IPBANS_FILE = path.join(__dirname, "data", "mc-ipbans.json");
let mcIps = {};
try { mcIps = JSON.parse(readFileSync(MC_IPS_FILE, "utf8")); } catch { mcIps = {}; }
let mcIpsDirty = false;
setInterval(() => {
  if (!mcIpsDirty) return;
  mcIpsDirty = false;
  writeFile(MC_IPS_FILE, JSON.stringify(mcIps), { mode: 0o600 }).catch(() => {});
}, 5000).unref();
let mcIpBans = { mtime: 0, ips: new Set(), names: new Set() };
function mcBanned(ip, key) {
  try {
    const st = statSync(MC_IPBANS_FILE);
    if (st.mtimeMs !== mcIpBans.mtime) {
      const j = JSON.parse(readFileSync(MC_IPBANS_FILE, "utf8"));
      mcIpBans = { mtime: st.mtimeMs, ips: new Set(Object.keys(j.ips || {})), names: new Set(Object.keys(j.names || {})) };
    }
  } catch { return false; }
  return mcIpBans.ips.has(ip) || mcIpBans.names.has(key);
}
function mcClientIp(request) {
  return (request.headers["x-forwarded-for"]?.split(",")[0] || request.ip || "").trim();
}

function saveMcAccounts() {
  mcAccountsWrite = mcAccountsWrite.then(async () => {
    const temp = `${MC_ACCOUNTS_FILE}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(mcAccounts), { mode: 0o600 });
    await rename(temp, MC_ACCOUNTS_FILE);
  }).catch((error) => console.error("Could not save Minecraft accounts", error));
  return mcAccountsWrite;
}

function mcHashPassword(password, salt, iterations) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, 32, "sha256", (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function readVarInt(buf, offset) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    const byte = buf[offset + i];
    value |= (byte & 0x7f) << (7 * i);
    if ((byte & 0x80) === 0) return { value, size: i + 1 };
  }
  throw new Error("VarInt too long");
}

// Returns null while more bytes are needed, otherwise {kind: "status"} or {kind: "login", name}.
function parseMinecraftOpening(buf) {
  const first = readVarInt(buf, 0);
  if (!first) return null;
  if (first.value <= 0 || first.value > 1024) throw new Error("bad handshake length");
  const firstEnd = first.size + first.value;
  if (buf.length < firstEnd) return null;
  let o = first.size;
  const id = readVarInt(buf, o);
  o += id.size;
  if (id.value !== 0) throw new Error("not a handshake");
  const protocol = readVarInt(buf, o);
  o += protocol.size;
  const host = readVarInt(buf, o);
  o += host.size + host.value + 2;
  const intent = readVarInt(buf, o);
  if (!intent) throw new Error("bad handshake");
  if (intent.value === 1) return { kind: "status" };
  if (intent.value !== 2 && intent.value !== 3) throw new Error("bad intent");

  const second = readVarInt(buf, firstEnd);
  if (!second) return null;
  if (second.value <= 0 || second.value > 1024) throw new Error("bad login length");
  const secondEnd = firstEnd + second.size + second.value;
  if (buf.length < secondEnd) return null;
  o = firstEnd + second.size;
  const loginId = readVarInt(buf, o);
  o += loginId.size;
  if (loginId.value !== 0) throw new Error("not login start");
  const nameLength = readVarInt(buf, o);
  o += nameLength.size;
  if (nameLength.value < 1 || nameLength.value > 64 || o + nameLength.value > secondEnd) {
    throw new Error("bad name length");
  }
  const name = buf.toString("utf8", o, o + nameLength.value);
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error("bad name");
  return { kind: "login", name };
}

// ---- Built-in proximity voice chat: audio frames are relayed between logged-in players ----
const VOICE_RANGE = 48;
const VOICE_FULL = 10;
const VOICE_TOKEN_MS = 12 * 3600 * 1000;
const VOICE_MAX_FRAME = 640;
const VOICE_MAX_FRAMES_PER_SECOND = 80;
const voicePeers = new Map();
let voiceNextId = 1;
let voicePositions = new Map();

// Signed tokens (not an in-memory list) so players keep voice chat across a bridge restart
const voiceSecretFile = new URL("./voice-secret.key", import.meta.url);
let voiceSecret;
try {
  voiceSecret = fsSync.readFileSync(voiceSecretFile, "utf8").trim();
} catch {
  voiceSecret = crypto.randomBytes(32).toString("hex");
  fsSync.writeFileSync(voiceSecretFile, voiceSecret, { mode: 0o600 });
}
function voiceSign(body) {
  return crypto.createHmac("sha256", voiceSecret).update(body).digest("base64url");
}
function issueVoiceToken(name) {
  const body = Buffer.from(JSON.stringify({ n: name, e: Date.now() + VOICE_TOKEN_MS })).toString("base64url");
  return `${body}.${voiceSign(body)}`;
}
function readVoiceToken(token) {
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(voiceSign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString());
    if (typeof data.n !== "string" || !(data.e > Date.now())) return null;
    return { name: data.n, expires: data.e };
  } catch {
    return null;
  }
}
let voiceRelayed = 0;
let talkingSent = "";
let talkingSentAt = 0;
setInterval(async () => {
  const now = Date.now();
  const names = [...voicePeers.values()].filter((p) => p.lastFrame && now - p.lastFrame < 450).map((p) => p.name).sort();
  const key = names.join(",");
  if (key === talkingSent && now - talkingSentAt < 3000) return;
  if (!key && !talkingSent && now - talkingSentAt < 30000) return;
  talkingSent = key;
  talkingSentAt = now;
  try {
    await fetch("http://127.0.0.1:18741/talking", { method: "POST", body: JSON.stringify(names), signal: AbortSignal.timeout(1500) });
  } catch {
    // plugin is restarting
  }
}, 250).unref();
setInterval(() => {
  if (voicePeers.size === 0) return;
  const mapped = [...voicePeers.values()].filter((p) => voicePositions.has(p.key)).length;
  console.log(`[voice] peers=${voicePeers.size} withPosition=${mapped} relayed=${voiceRelayed}`);
  voiceRelayed = 0;
}, 30_000).unref();

setInterval(async () => {
  if (voicePeers.size === 0) return;
  try {
    const response = await fetch("http://127.0.0.1:18741/positions", { signal: AbortSignal.timeout(1500) });
    const next = new Map();
    for (const entry of await response.json()) next.set(String(entry.n).toLowerCase(), entry);
    voicePositions = next;
  } catch {
    // keep the last known positions
  }
}, 100).unref();

function voiceSend(peer, data) {
  if (peer.ws.readyState === 1 && peer.ws.bufferedAmount < 262144) peer.ws.send(data);
}

function handleVoiceWebSocket(client, request) {
  const token = String(request.query?.token || "");
  const info = readVoiceToken(token);
  if (!info) {
    client.close(1008, "Log in to the game first.");
    return;
  }
  const key = info.name.toLowerCase();
  for (const old of voicePeers.values()) {
    if (old.key === key) old.ws.close(4001, "Joined from another tab.");
  }
  const peer = { id: voiceNextId++ & 0xffff || 1, name: info.name, key, ws: client, windowStart: 0, frames: 0, pan: Number(request.query?.v || 0) };
  voicePeers.set(peer.id, peer);
  voiceSend(peer, JSON.stringify({
    t: "hello", id: peer.id, range: VOICE_RANGE,
    peers: [...voicePeers.values()].filter((other) => other !== peer).map((other) => ({ id: other.id, name: other.name })),
  }));
  for (const other of voicePeers.values()) {
    if (other !== peer) voiceSend(other, JSON.stringify({ t: "join", id: peer.id, name: peer.name }));
  }

  client.on("message", (data, isBinary) => {
    if (!isBinary || !Buffer.isBuffer(data) || data.length < 1 || data.length > VOICE_MAX_FRAME) return;
    const now = Date.now();
    if (now - peer.windowStart > 1000) {
      peer.windowStart = now;
      peer.frames = 0;
    }
    if (++peer.frames > VOICE_MAX_FRAMES_PER_SECOND) return;
    peer.lastFrame = now;
    const from = voicePositions.get(peer.key);
    if (!from) return;
    for (const other of voicePeers.values()) {
      if (other === peer) continue;
      const to = voicePositions.get(other.key);
      if (!to || to.w !== from.w) continue;
      const dx = from.x - to.x, dz = from.z - to.z;
      const distance = Math.hypot(dx, to.y - from.y, dz);
      if (distance > VOICE_RANGE) continue;
      // full volume up close, then a gentle fade to about 12% at the edge of range
      const level = distance <= VOICE_FULL ? 1 : 1 - 0.88 * ((distance - VOICE_FULL) / (VOICE_RANGE - VOICE_FULL));
      const gain = Math.max(24, Math.round(255 * level));
      const head = [peer.id >> 8, peer.id & 255, gain];
      if (other.pan >= 3) {
        // speaker position in the listener's frame (right, up, forward), 2.6 units per block
        const yaw = ((to.r || 0) * Math.PI) / 180;
        const right = -dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const forward = -dx * Math.sin(yaw) + dz * Math.cos(yaw);
        const q = (v) => Math.max(-127, Math.min(127, Math.round(v * 2.6))) & 255;
        head.push(q(right), q(from.y - to.y), q(forward));
      } else if (other.pan === 2) {
        const yaw = ((to.r || 0) * Math.PI) / 180;
        const flat = Math.hypot(dx, dz);
        const side = flat < 1 ? 0 : (-dx * Math.cos(yaw) - dz * Math.sin(yaw)) / flat;
        head.push(Math.max(0, Math.min(255, Math.round((side + 1) * 127.5))));
      }
      voiceSend(other, Buffer.concat([Buffer.from(head), data]));
      voiceRelayed++;
    }
  });
  client.on("close", () => {
    if (voicePeers.get(peer.id) !== peer) return;
    voicePeers.delete(peer.id);
    for (const other of voicePeers.values()) voiceSend(other, JSON.stringify({ t: "leave", id: peer.id }));
  });
  client.on("error", () => {});
}

function handleMinecraftWebSocket(client, request) {
  activeMinecraftBridges++;

  let backend = null;
  let connected = false;
  let released = false;
  let closed = false;
  let pendingBytes = 0;
  let retryTimer = null;
  let lastBackendError = null;
  let retryLogged = false;
  let lastPongAt = Date.now();
  let gate = { buf: Buffer.alloc(0), name: null, attempts: 0, busy: false, timer: null };
  const connectDeadline = Date.now() + MINECRAFT_BACKEND_CONNECT_TIMEOUT;
  const pendingMessages = [];
  const pingInterval = setInterval(() => {
    if (client.readyState !== 1) return;
    if (Date.now() - lastPongAt > MINECRAFT_WEBSOCKET_PONG_TIMEOUT) {
      closeConnection(1001, "Minecraft WebSocket heartbeat timed out.");
      return;
    }
    client.ping();
  }, MINECRAFT_WEBSOCKET_PING_INTERVAL);
  pingInterval.unref();

  function release() {
    if (released) return;
    released = true;
    activeMinecraftBridges = Math.max(0, activeMinecraftBridges - 1);
    clearInterval(pingInterval);
  }

  function closeConnection(code, reason) {
    if (closed) return;
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (gate?.timer) clearTimeout(gate.timer);
    if (client.readyState === 1) client.close(code, reason);
    backend?.destroy();
    release();
  }

  function scheduleBackendRetry() {
    if (closed || connected || retryTimer) return;
    if (Date.now() >= connectDeadline) {
      request.log.warn(
        { err: lastBackendError },
        "Could not connect to the staged Minecraft server before the retry deadline"
      );
      closeConnection(1011, "Server is restarting or updating. Rejoin in about a minute.");
      return;
    }

    if (!retryLogged) {
      request.log.info("Minecraft server is starting; retrying the backend connection");
      retryLogged = true;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connectBackend();
    }, Math.min(MINECRAFT_BACKEND_RETRY_DELAY, connectDeadline - Date.now()));
  }

  function connectBackend() {
    if (closed) return;

    const socket = net.createConnection(MINECRAFT_BACKEND);
    backend = socket;
    socket.setNoDelay(true);
    socket.setTimeout(MINECRAFT_BRIDGE_IDLE_TIMEOUT);

    socket.once("connect", () => {
      if (closed || backend !== socket) {
        socket.destroy();
        return;
      }
      connected = true;
      for (const message of pendingMessages) socket.write(message);
      pendingMessages.length = 0;
      pendingBytes = 0;
    });
    socket.on("data", (data) => {
      if (closed || backend !== socket || client.readyState !== 1) return;
      if (client.bufferedAmount + data.length > MINECRAFT_BRIDGE_MAX_BUFFER) {
        closeConnection(1013, "Minecraft client is not keeping up.");
        return;
      }
      client.send(data, { binary: true }, (error) => {
        if (error) closeConnection(1011, "Minecraft packet forwarding failed.");
      });
    });
    socket.on("timeout", () => {
      if (!connected) {
        lastBackendError = new Error("Timed out connecting to the staged Minecraft server");
        socket.destroy();
        scheduleBackendRetry();
        return;
      }
      closeConnection(1001, "Minecraft connection timed out.");
    });
    socket.on("error", (error) => {
      if (closed || backend !== socket) return;
      if (!connected) {
        lastBackendError = error;
        scheduleBackendRetry();
        return;
      }
      request.log.warn({ err: error }, "Could not connect to the staged Minecraft server");
      closeConnection(1011, "Server is restarting or updating. Rejoin in about a minute.");
    });
    socket.on("close", () => {
      if (closed || backend !== socket) return;
      if (!connected) {
        scheduleBackendRetry();
        return;
      }
      closeConnection(1000, "Minecraft server disconnected.");
    });
  }


  function sendAuth(payload) {
    if (payload.mode === "ok" && payload.name) payload = { ...payload, voice: issueVoiceToken(payload.name) };
    if (client.readyState === 1) client.send(JSON.stringify({ type: "xylora-auth", ...payload }));
  }

  function startBackend() {
    if (!gate) return;
    if (gate.timer) clearTimeout(gate.timer);
    pendingMessages.push(gate.buf);
    pendingBytes += gate.buf.length;
    gate = null;
    connectBackend();
  }

  function beginAuth(name) {
    const key = name.toLowerCase();
    const clientIp = mcClientIp(request);
    if (mcBanned(clientIp, key)) {
      sendAuth({ mode: "locked", name, error: "You are banned from this server." });
      setTimeout(() => closeConnection(1008, "You are banned from this server."), 500);
      return;
    }
    if (clientIp) {
      mcIps[key] = clientIp;
      mcIpsDirty = true;
    }
    const failure = mcLoginFailures.get(key);
    if (failure && failure.lockedUntil > Date.now()) {
      sendAuth({ mode: "locked", name, error: "Too many wrong passwords. This name is locked for 5 minutes." });
      setTimeout(() => closeConnection(1008, "Account temporarily locked."), 500);
      return;
    }
    gate.name = name;
    gate.mode = mcAccounts[key] ? "login" : "register";
    gate.startedAt = Date.now();
    gate.timer = setTimeout(() => {
      sendAuth({ mode: "timeout", name, error: "You ran out of time." });
      setTimeout(() => closeConnection(1008, "Authentication timed out."), 500);
    }, MC_AUTH_SECONDS * 1000);
    sendAuth({ mode: gate.mode, name, seconds: MC_AUTH_SECONDS });
  }

  async function handleAuthSubmit(text) {
    if (!gate?.name || gate.busy) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      closeConnection(1003, "Invalid authentication message.");
      return;
    }
    const password = typeof message.password === "string" ? message.password : "";
    const confirm = typeof message.confirm === "string" ? message.confirm : "";
    const name = gate.name;
    const key = name.toLowerCase();
    const reply = (error) => sendAuth({ mode: gate?.mode, name, error, seconds: Math.max(1,
      MC_AUTH_SECONDS - Math.floor((Date.now() - gate.startedAt) / 1000)) });
    if (password.length < 1 || password.length > 64) {
      reply("Your password must be between 6 and 64 characters.");
      return;
    }
    const change = message.change === true && gate.mode === "login";
    const newPassword = typeof message.newPassword === "string" ? message.newPassword : "";
    if (change) {
      if (newPassword.length < 6 || newPassword.length > 64) {
        reply("Your new password must be between 6 and 64 characters.");
        return;
      }
      if (newPassword !== confirm) {
        reply("The two new passwords are different. Type the same one in both boxes.");
        return;
      }
      if (newPassword === password) {
        reply("Your new password must be different from the old one.");
        return;
      }
    }
    gate.busy = true;
    try {
      if (gate.mode === "register") {
        if (password.length < 6) {
          reply("Your password is too short. Use at least 6 characters.");
        } else if (password !== confirm) {
          reply("The two passwords are different. Type the same one in both boxes.");
        } else if (mcAccounts[key]) {
          gate.mode = "login";
          reply("Someone just took this name. If it is yours, type its password.");
        } else {
          const ip = request.ip || "unknown";
          const recent = (mcRegistrationsByIp.get(ip) || []).filter((t) => Date.now() - t < 3_600_000);
          if (recent.length >= MC_AUTH_REGISTER_PER_IP_PER_HOUR) {
            reply("Too many accounts were made from your internet connection. Try again in an hour.");
          } else {
            const salt = crypto.randomBytes(16);
            const hash = await mcHashPassword(password, salt, MC_AUTH_PBKDF2_ITERATIONS);
            if (mcAccounts[key]) {
              reply("Someone just took this name. Pick another username.");
            } else {
              mcAccounts[key] = {
                name,
                salt: salt.toString("hex"),
                hash: hash.toString("hex"),
                iterations: MC_AUTH_PBKDF2_ITERATIONS,
                created: Date.now(),
              };
              recent.push(Date.now());
              mcRegistrationsByIp.set(ip, recent);
              await saveMcAccounts();
              sendAuth({ mode: "ok", name });
              startBackend();
            }
          }
        }
      } else {
        const account = mcAccounts[key];
        const failure = mcLoginFailures.get(key) || { count: 0, lockedUntil: 0 };
        if (failure.lockedUntil > Date.now()) {
          sendAuth({ mode: "locked", name, error: "Too many wrong passwords. This name is locked for 5 minutes." });
          setTimeout(() => closeConnection(1008, "Account temporarily locked."), 500);
          return;
        }
        const expected = Buffer.from(account.hash, "hex");
        const actual = await mcHashPassword(password, Buffer.from(account.salt, "hex"), account.iterations);
        if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
          mcLoginFailures.delete(key);
          if (change) {
            const newSalt = crypto.randomBytes(16);
            const newHash = await mcHashPassword(newPassword, newSalt, MC_AUTH_PBKDF2_ITERATIONS);
            account.salt = newSalt.toString("hex");
            account.hash = newHash.toString("hex");
            account.iterations = MC_AUTH_PBKDF2_ITERATIONS;
            account.changed = Date.now();
            await saveMcAccounts();
          }
          sendAuth({ mode: "ok", name });
          startBackend();
        } else {
          failure.count++;
          gate.attempts++;
          if (failure.count >= MC_AUTH_LOCK_FAILURES) {
            failure.count = 0;
            failure.lockedUntil = Date.now() + MC_AUTH_LOCK_MS;
          }
          mcLoginFailures.set(key, failure);
          if (gate.attempts >= MC_AUTH_MAX_ATTEMPTS_PER_CONNECTION || failure.lockedUntil > Date.now()) {
            sendAuth({ mode: "locked", name, error: "Too many wrong passwords." });
            setTimeout(() => closeConnection(1008, "Wrong password. Check it and try again."), 500);
          } else {
            reply("Wrong password. Check it and try again.");
          }
        }
      }
    } catch (error) {
      request.log.warn({ err: error }, "Minecraft authentication failed");
      closeConnection(1011, "Authentication failed.");
    } finally {
      if (gate) gate.busy = false;
    }
  }

  function handleGateBytes(message) {
    gate.buf = Buffer.concat([gate.buf, message]);
    if (gate.buf.length > 4096) {
      closeConnection(1009, "Opening packet too large.");
      return;
    }
    if (gate.name) return;
    let opening;
    try {
      opening = parseMinecraftOpening(gate.buf);
    } catch (error) {
      request.log.warn({ head: gate.buf.subarray(0, 48).toString("hex") },
        `Minecraft opening packet rejected: ${error.message}`);
      closeConnection(1003, "Unsupported Minecraft handshake.");
      return;
    }
    if (!opening) return;
    if (opening.kind === "status") startBackend();
    else beginAuth(opening.name);
  }

  client.on("message", (data, isBinary) => {
    if (gate && !isBinary) {
      handleAuthSubmit(Buffer.isBuffer(data) ? data.toString("utf8") : Buffer.from(data).toString("utf8"));
      return;
    }
    if (!isBinary) {
      if (!gate) return;
      closeConnection(1003, "Binary Minecraft packets are required.");
      return;
    }

    const message = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (gate) {
      handleGateBytes(message);
      return;
    }
    if (message.length > 4 * 1024 * 1024
        || pendingBytes + message.length > MINECRAFT_BRIDGE_MAX_BUFFER
        || (backend?.writableLength ?? 0) + message.length > MINECRAFT_BRIDGE_MAX_BUFFER) {
      closeConnection(1009, "Minecraft packet buffer limit exceeded.");
      return;
    }

    if (connected) {
      backend.write(message);
    } else {
      pendingMessages.push(message);
      pendingBytes += message.length;
    }
  });

  client.on("close", () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (gate?.timer) clearTimeout(gate.timer);
    release();
    backend?.destroy();
  });
  client.on("pong", () => {
    lastPongAt = Date.now();
  });
  client.on("error", (error) => {
    request.log.warn({ err: error }, "Minecraft WebSocket client failed");
    closeConnection(1011, "Minecraft WebSocket client failed.");
  });

}

app.get("/minecraft", minecraftWebSocketOptions, handleMinecraftWebSocket);
app.get("/play", minecraftWebSocketOptions, handleMinecraftWebSocket);
const voiceWebSocketOptions = {
  websocket: true,
  preValidation: async (request, reply) => {
    if (!isSameSiteMinecraftOrigin(request)) return reply.code(403).send("Voice chat connections must come from this site.");
    if (voicePeers.size >= 400) return reply.code(503).send("Voice chat is full.");
  },
};
app.get("/api/voice", voiceWebSocketOptions, handleVoiceWebSocket);

const METING_HOST = "api.qijieya.cn";
const METING_SERVERS = new Set(["migu", "netease", "joox", "bilibili"]);
const METING_REDIRECT_HOST = /^m\d+\.music\.126\.net$/;

function isAllowedMetingUrl(url) {
  if (
    url.protocol !== "https:" ||
    url.hostname !== METING_HOST ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/meting/"
  ) return false;

  const params = url.searchParams;
  const allowedParams = new Set(["server", "type", "id", "limit"]);
  if ([...params.keys()].some((key) => !allowedParams.has(key))) return false;
  if (!METING_SERVERS.has(params.get("server"))) return false;
  if (!["search", "url"].includes(params.get("type"))) return false;
  if (!params.get("id") || params.get("id").length > 256) return false;
  if (params.get("type") === "search") {
    const limit = Number(params.get("limit") || 12);
    if (!Number.isInteger(limit) || limit < 1 || limit > 12) return false;
  } else if (params.has("limit")) {
    return false;
  }
  return true;
}

function isAllowedMetingRedirect(url) {
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    (isAllowedMetingUrl(url) || METING_REDIRECT_HOST.test(url.hostname))
  );
}

app.route({
  method: ["GET", "HEAD"],
  url: "/api/mapi",
  config: { rateLimit: { max: 180, timeWindow: 60 * 1000 } },
  handler: async (request, reply) => {
    let target;
    try {
      target = new URL(request.query?.u);
    } catch {
      return reply.code(400).send({ error: "Invalid music provider URL." });
    }
    if (!isAllowedMetingUrl(target)) {
      return reply.code(400).send({ error: "Unsupported music provider URL." });
    }

    const headers = { accept: "application/json, audio/*, */*" };
    for (const name of ["range", "if-range", "if-none-match", "if-modified-since"]) {
      if (request.headers[name]) headers[name] = request.headers[name];
    }

    const controller = new AbortController();
    reply.raw.on("close", () => {
      if (!reply.raw.writableEnded) controller.abort();
    });

    try {
      let upstream;
      for (let redirects = 0; redirects <= 5; redirects++) {
        upstream = await fetch(target, {
          method: request.method,
          headers,
          redirect: "manual",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
        });
        if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
        const location = upstream.headers.get("location");
        await upstream.body?.cancel();
        if (!location || redirects === 5) {
          return reply.code(502).send({ error: "Music provider redirect failed." });
        }
        const next = new URL(location, target);
        if (!isAllowedMetingRedirect(next)) {
          return reply.code(502).send({ error: "Music provider returned an unsupported audio host." });
        }
        target = next;
      }

      reply.code(upstream.status);
      for (const name of [
        "accept-ranges",
        "cache-control",
        "content-length",
        "content-range",
        "content-type",
        "etag",
        "last-modified",
      ]) {
        const value = upstream.headers.get(name);
        if (value) reply.header(name, value);
      }
      if (request.method === "HEAD" || !upstream.body) return reply.send();
      return reply.send(Readable.fromWeb(upstream.body));
    } catch (error) {
      request.log.warn({ err: error }, "Music provider proxy request failed");
      const status = error.name === "TimeoutError" ? 504 : 502;
      return reply.code(status).send({ error: "Music provider request failed." });
    }
  },
});

async function atomicWriteJson(filePath, data) {
  const tempPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, JSON.stringify(data, null, 2), "utf8");
    await rename(tempPath, filePath);
  } finally {
    await unlink(tempPath).catch(() => {});
  }
}

async function initFiles() {
  if (!existsSync(STATS_FILE)) await atomicWriteJson(STATS_FILE, {});
  if (!existsSync(ONLINE_FILE)) await atomicWriteJson(ONLINE_FILE, {});
}

await initFiles();

async function readJson(file) {
  try {
    const data = JSON.parse(await readFile(file, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function normalizeHost(raw) {
  if (!raw) return null;
  let host = String(raw).toLowerCase().trim();

  try {
    if (host.includes("://")) host = new URL(host).hostname;
  } catch {}

  if (host.startsWith("www.")) host = host.slice(4);

  const portIndex = host.indexOf(":");
  if (portIndex !== -1) host = host.slice(0, portIndex);

  return host.trim() || null;
}

function isLocalHost(host) {
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0"
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getAstraGames() {
  if (astraGamesCache && Date.now() < astraGamesCacheExpiresAt) {
    return astraGamesCache;
  }

  const response = await fetch(ASTRA_GAMES_URL, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`Astra catalog request failed with status ${response.status}`);
  }

  const result = await response.json();
  if (!result?.ok || !Array.isArray(result.games)) {
    throw new Error("Astra returned an invalid game catalog");
  }

  const games = result.games.filter((game) =>
    game &&
    typeof game.gameId === "string" &&
    typeof game.gameName === "string" &&
    typeof game.embedId === "string" &&
    game.embedId.length > 0
  ).map((game) => ({
    gameId: game.gameId,
    gameName: game.gameName,
    embedId: game.embedId,
    logo: typeof game.logo === "string" && game.logo.startsWith("/cg/")
      ? game.logo
      : null,
    provider: typeof game.provider === "string" ? game.provider : "primary",
  }));

  if (games.length === 0) {
    throw new Error("Astra returned an empty game catalog");
  }

  astraGamesCache = games;
  astraGamesCacheExpiresAt = Date.now() + 5 * 60 * 1000;
  return games;
}

async function acquireLock(lockPath, timeoutMs = 10000) {
  const start = Date.now();
  while (true) {
    try {
      const handle = await open(lockPath, "wx");
      return handle;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;

      try {
        const info = await stat(lockPath);
        if (Date.now() - info.mtimeMs > 30000) {
          await unlink(lockPath);
          continue;
        }
      } catch {}

      if (Date.now() - start > timeoutMs) {
        throw new Error("Timed out waiting for stats lock");
      }

      await sleep(50);
    }
  }
}

const deviceMap = new Map();
const socketToDevice = new Map();
const deviceOnlineMap = new Map();

async function updateOnlineJson() {
  const counts = {};
  for (const host of deviceOnlineMap.values()) {
    counts[host] = (counts[host] || 0) + 1;
  }
  await atomicWriteJson(ONLINE_FILE, counts);
}

function broadcastOnlineUsers() {
  io.emit("online-users", deviceMap.size);
}
setInterval(broadcastOnlineUsers, 3000);

let validKeys = [];

function loadKeys() {
  try {
    const envPath = path.join(__dirname, ".env");
    const content = readFileSync(envPath, "utf8");
    const match = content.match(/^AD_FREE_KEYS=(.*)$/m);
    if (match) {
      validKeys = match[1].split(",").map((s) => s.trim()).filter(Boolean);
    } else {
      validKeys = [];
    }
  } catch {
    validKeys = [];
  }
}

loadKeys();

watchFile(path.join(__dirname, ".env"), { interval: 5000 }, (curr, prev) => {
  if (curr.mtime !== prev.mtime) {
    delete process.env.AD_FREE_KEYS;
    delete process.env.ANNOUNCE_USER;
    delete process.env.ANNOUNCE_PASS;
    dotenv.config();
    loadKeys();
    console.log("ad-free keys reloaded:", validKeys.length);
  }
});

let statsCache = await readJson(STATS_FILE);
let pendingStats = new Map();
let statsDirty = false;
let statsWriteTimer = null;
let statsFlushPromise = null;
let shuttingDown = false;

function markStatsDirty() {
  statsDirty = true;
  if (statsWriteTimer) clearTimeout(statsWriteTimer);
  statsWriteTimer = setTimeout(() => {
    statsWriteTimer = null;
    flushStats().catch((err) => console.error("Failed to write stats:", err));
  }, 2000);
}

async function flushStats(force = false) {
  if (!force && !statsDirty && pendingStats.size === 0) return;
  if (statsFlushPromise) return statsFlushPromise;

  statsFlushPromise = (async () => {
    const lock = await acquireLock(STATS_LOCK_FILE);
    try {
      const disk = await readJson(STATS_FILE);

      for (const [host, delta] of pendingStats.entries()) {
        disk[host] = (Number(disk[host]) || 0) + delta;
      }

      pendingStats.clear();
      statsCache = disk;
      statsDirty = false;

      await atomicWriteJson(STATS_FILE, disk);
    } finally {
      await lock.close().catch(() => {});
      await unlink(STATS_LOCK_FILE).catch(() => {});
      statsFlushPromise = null;
    }
  })();

  return statsFlushPromise;
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  if (statsWriteTimer) {
    clearTimeout(statsWriteTimer);
    statsWriteTimer = null;
  }

  try {
    await flushStats(true);
  } catch (err) {
    console.error("Failed to flush stats on shutdown:", err);
  }

  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

setInterval(() => {
  flushStats().catch((err) => console.error("Failed to write stats:", err));
}, 10000);

app.addHook("preHandler", async (request, reply) => {
  if (request.url === "/" || request.url.endsWith(".html")) {
    const cookies = request.cookies || {};
    const host = normalizeHost(request.headers["x-forwarded-host"] || request.headers.host);

    if (host && !isLocalHost(host) && cookies.stats !== "true") {
      reply.setCookie("stats", "true", {
        maxAge: 365 * 24 * 60 * 60 * 1000,
        httpOnly: false,
        sameSite: "lax",
      });

      statsCache[host] = (Number(statsCache[host]) || 0) + 1;
      pendingStats.set(host, (pendingStats.get(host) || 0) + 1);
      markStatsDirty();
    }
  }
});

io.on("connection", (socket) => {
  socket.data.deviceId = null;
  socket.data.hostname = normalizeHost(socket.handshake.headers.host);

  socket.on("send-announcement", (data) => {
    if (!data || typeof data !== "object") return;
    if (data.user !== process.env.ANNOUNCE_USER || data.pass !== process.env.ANNOUNCE_PASS) return;

    io.emit("announcement", {
      title: String(data.title || "").slice(0, 100),
      html: String(data.html || data.text || "").slice(0, 500),
    });
  });

  socket.on("register-device", (rawDeviceId) => {
    const deviceId = String(rawDeviceId || "").trim();
    if (!deviceId) return;
    if (socket.data.deviceId === deviceId) return;

    const oldDeviceId = socket.data.deviceId;
    if (oldDeviceId && deviceMap.get(oldDeviceId) === socket.id) {
      deviceMap.delete(oldDeviceId);
      deviceOnlineMap.delete(oldDeviceId);
    }

    socketToDevice.set(socket.id, deviceId);
    deviceMap.set(deviceId, socket.id);
    deviceOnlineMap.set(deviceId, socket.data.hostname);
    socket.data.deviceId = deviceId;
    updateOnlineJson();
  });

  socket.on("disconnect", () => {
    const deviceId = socketToDevice.get(socket.id);

    if (deviceId && deviceMap.get(deviceId) === socket.id) {
      deviceMap.delete(deviceId);
      deviceOnlineMap.delete(deviceId);
    }

    socketToDevice.delete(socket.id);
    socket.data.deviceId = null;
    updateOnlineJson();
  });
});

app.get("/api/verify/astra/games", {
  config: {
    rateLimit: {
      max: 60,
      timeWindow: 60 * 1000,
      ban: 0,
    },
  },
}, async (request, reply) => {
  try {
    return { games: await getAstraGames() };
  } catch (error) {
    request.log.error({ err: error }, "Unable to load Astra game catalog");
    return reply.code(502).send({ error: "Cloud game catalog is temporarily unavailable." });
  }
});

app.post("/api/verify/astra/assignment", {
  config: {
    rateLimit: {
      max: 5,
      timeWindow: 60 * 1000,
      ban: 0,
    },
  },
}, async (request, reply) => {
  const apiKey = process.env.ASTRA_SECRET_KEY?.trim();
  if (!apiKey) {
    return reply.code(503).send({ error: "Cloud gaming is not configured on the server." });
  }

  const lesson = request.body?.lesson;
  if (typeof lesson !== "string" || !lesson) {
    return reply.code(400).send({ error: "Choose a cloud game before launching." });
  }

  try {
    const games = await getAstraGames();
    if (!games.some((game) => game.embedId === lesson)) {
      return reply.code(400).send({ error: "That cloud game is not available." });
    }

    const upstream = await fetch(ASTRA_ASSIGNMENTS_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ lesson }),
      signal: AbortSignal.timeout(15000),
    });

    if (!upstream.ok) {
      request.log.error({ statusCode: upstream.status }, "Astra rejected a cloud session request");
      return reply.code(502).send({ error: "Astra could not start this cloud game." });
    }

    let session;
    try {
      session = await upstream.json();
    } catch (error) {
      request.log.error({ err: error }, "Astra returned invalid session data");
      return reply.code(502).send({ error: "Astra returned an invalid cloud session." });
    }

    if (
      !session?.ok ||
      typeof session.enrollmentToken !== "string" ||
      !session.session ||
      !session.lesson?.id
    ) {
      request.log.error("Astra returned an incomplete cloud session");
      return reply.code(502).send({ error: "Astra returned an incomplete cloud session." });
    }

    return session;
  } catch (error) {
    request.log.error({ err: error }, "Unable to create Astra cloud session");
    return reply.code(502).send({ error: "Unable to start the cloud game. Please try again." });
  }
});

app.post("/validate-key", {
  config: {
    rateLimit: {
      max: 10,
      timeWindow: 60 * 1000,
      ban: 0,
    },
  },
}, async (request, reply) => {
  const key = request.body?.key;
  if (!key) return reply.code(400).send({ success: false });
  return { success: validKeys.includes(key) };
});

app.get("/api/verify/", async () => {
  return { verified: true };
});

app.get("/api/verify", async () => {
  return { verified: true };
});

try {
  await app.listen({ port: PORT, host: "127.0.0.1" });
  console.log(`server running on port ${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}