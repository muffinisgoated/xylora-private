import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { Readable } from "node:stream";
import { Server } from "socket.io";
import crypto from "node:crypto";
import net from "node:net";
import http from "node:http";
import websocket from "@fastify/websocket";
import { writeFile, rename } from "node:fs/promises";
import { watchFile, readFileSync, statSync, writeFileSync } from "fs";
import { registerPresence } from "./lib/presence.js";
import { createFastifyUpgradeServer } from "./lib/socket-upgrades.js";
import { createListenParty } from "./lib/listen-party.js";
import { registerMinecraftEmotes } from "./lib/minecraft-emotes.js";
import { createMinecraftAdmission } from "./lib/minecraft-admission.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 18721);
const MINECRAFT_BACKEND = { host: "127.0.0.1", port: 25662 };
const MAX_MINECRAFT_BRIDGES = 70;
const SOCKET_IO_PATH = "/xylora-socket";
const MINECRAFT_BRIDGE_MAX_BUFFER = 8 * 1024 * 1024;
const MINECRAFT_BRIDGE_IDLE_TIMEOUT = 120_000;
const MINECRAFT_BACKEND_CONNECT_TIMEOUT = 30_000;
const MINECRAFT_BACKEND_RETRY_DELAY = 500;
const MINECRAFT_WEBSOCKET_PING_INTERVAL = 30_000;
const MINECRAFT_WEBSOCKET_PONG_TIMEOUT = 60_000;
const CDN_ORIGINS = new Set([
  "https://cdn.jsdelivr.net",
  "https://fastly.jsdelivr.net",
  "https://gcore.jsdelivr.net",
  "https://testingcf.jsdelivr.net",
]);
let activeMinecraftBridges = 0;
const minecraftAdmission = createMinecraftAdmission();
const app = Fastify({
  logger: { level: "warn" },
  trustProxy: 1,
  bodyLimit: 20 * 1024,
});

await app.register(rateLimit, {
  global: false,
  addHeaders: {
    "x-ratelimit-limit": true,
    "x-ratelimit-remaining": true,
    "x-ratelimit-reset": true,
  },
});

await app.register(fastifyStatic, {
  root: [path.join(__dirname, "public"), path.join(__dirname, "static")],
  prefix: "/",
  index: ["index.html"],
});

await app.register(fastifyStatic, {
  root: path.join(__dirname, "node_modules", "katex", "dist"),
  prefix: "/vendor/katex/",
  decorateReply: false,
});

const fastifyUpgradeServer = createFastifyUpgradeServer(app.server, SOCKET_IO_PATH);
await app.register(websocket, {
  options: {
    server: fastifyUpgradeServer,
    maxPayload: 4 * 1024 * 1024,
    perMessageDeflate: false,
  },
});

const server = app.server;
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.maxConnections = 2000;

const hits = new Map();
setInterval(() => hits.clear(), 10 * 1000);

const io = new Server(server, {
  path: SOCKET_IO_PATH,
  destroyUpgrade: false,
  transports: ["polling", "websocket"],
  pingInterval: 40000,
  pingTimeout: 60000,
  maxHttpBufferSize: 1e5,
  allowRequest: (req, callback) => {
    const ip =
      (req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress || "")
        .trim();

    const count = (hits.get(ip) || 0) + 1;
    hits.set(ip, count);

    callback(null, count <= 20);
  },
});

registerPresence(io);

io.on("connection", (socket) => {
  socket.on("send-announcement", (data) => {
    if (!data || typeof data !== "object") return;
    if (data.user !== process.env.ANNOUNCE_USER || data.pass !== process.env.ANNOUNCE_PASS) return;

    io.emit("announcement", {
      title: String(data.title || "").slice(0, 100),
      html: String(data.html || data.text || "").slice(0, 500),
    });
  });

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
const MC_PASSWORD_RESET_TOKEN_FILE = path.join(__dirname, "data", "mc-password-reset.token");
const MC_AUTH_SECONDS = 80;
const MC_AUTH_PBKDF2_ITERATIONS = 210_000;
const MC_AUTH_MAX_ATTEMPTS_PER_CONNECTION = 5;
const MC_AUTH_LOCK_FAILURES = 5;
const MC_AUTH_LOCK_MS = 5 * 60_000;
const MC_AUTH_FAILURE_WINDOW_MS = 5 * 60_000;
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

function mcFailureKey(key, ip) {
  return `${key}:${ip}`;
}
function mcLoginFailure(key, ip) {
  const failureKey = mcFailureKey(key, ip);
  const failure = mcLoginFailures.get(failureKey);
  if (failure && Math.max(failure.expiresAt, failure.lockedUntil) > Date.now()) return failure;
  mcLoginFailures.delete(failureKey);
  return { count: 0, lockedUntil: 0, expiresAt: Date.now() + MC_AUTH_FAILURE_WINDOW_MS };
}
setInterval(() => {
  for (const [key, failure] of mcLoginFailures) {
    if (Math.max(failure.expiresAt, failure.lockedUntil) <= Date.now()) mcLoginFailures.delete(key);
  }
  for (const [ip, times] of mcRegistrationsByIp) {
    const recent = times.filter((time) => Date.now() - time < 3_600_000);
    if (recent.length) mcRegistrationsByIp.set(ip, recent);
    else mcRegistrationsByIp.delete(ip);
  }
}, 60_000).unref();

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
let mcIpBans = { mtime: 0, ips: new Map(), names: new Map() };
function mcBanned(ip, key) {
  try {
    const st = statSync(MC_IPBANS_FILE);
    if (st.mtimeMs !== mcIpBans.mtime) {
      const j = JSON.parse(readFileSync(MC_IPBANS_FILE, "utf8"));
      mcIpBans = { mtime: st.mtimeMs, ips: new Map(Object.entries(j.ips || {})),
        names: new Map(Object.entries(j.names || {}).map(([name, entry]) => [name.toLowerCase(), entry])) };
    }
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (mcIpBans.names.has(key)) return mcIpBans.names.get(key);
  const ipBan = mcIpBans.ips.get(ip);
  // A player's last IP is evidence, not an identity: schools/mobile networks share it.
  // Only an operator's explicit numeric-IP ban blocks the whole connection.
  return ipBan && (ipBan.scope === "ip" || ipBan.user === ip) ? ipBan : null;
}
function mcClientIp(request) {
  return (request.ip || "").trim();
}

function saveMcAccounts() {
  const write = mcAccountsWrite.catch(() => {}).then(async () => {
    const temp = `${MC_ACCOUNTS_FILE}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(mcAccounts), { mode: 0o600 });
    await rename(temp, MC_ACCOUNTS_FILE);
  });
  mcAccountsWrite = write.catch((error) => {
    console.error("Could not save Minecraft accounts", error);
  });
  return write;
}

function mcHashPassword(password, salt, iterations) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, 32, "sha256", (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

app.post("/api/admin/minecraft/password-reset", {
  config: { rateLimit: { max: 10, timeWindow: 60 * 1000 } },
}, async (request, reply) => {
  let expectedToken;
  try {
    expectedToken = readFileSync(MC_PASSWORD_RESET_TOKEN_FILE, "utf8").trim();
  } catch (error) {
    request.log.error({ err: error }, "Minecraft password reset token is unavailable");
    return reply.code(503).send({ error: "Password reset is unavailable." });
  }

  const authorization = request.headers.authorization || "";
  const suppliedToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const expected = Buffer.from(expectedToken);
  const supplied = Buffer.from(suppliedToken);
  if (!expected.length || expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    return reply.code(403).send({ error: "Forbidden." });
  }

  const name = request.body?.name;
  if (typeof name !== "string" || !/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    return reply.code(400).send({ error: "Provide a valid Minecraft username." });
  }

  const key = name.toLowerCase();
  const account = mcAccounts[key];
  if (!account) return reply.code(404).send({ error: "Account not found." });

  delete mcAccounts[key];
  for (const failureKey of mcLoginFailures.keys()) {
    if (failureKey.startsWith(`${key}:`)) mcLoginFailures.delete(failureKey);
  }
  try {
    await saveMcAccounts();
  } catch (error) {
    if (!mcAccounts[key]) mcAccounts[key] = account;
    request.log.error({ err: error, username: account.name }, "Could not reset Minecraft password");
    return reply.code(500).send({ error: "Could not save the password reset." });
  }

  return reply.send({ name: account.name });
});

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
const VOICE_RANGE = 48;
const VOICE_FULL = 10;
const VOICE_TOKEN_MS = 12 * 3600 * 1000;
const VOICE_MAX_FRAME = 640;
const VOICE_MAX_FRAMES_PER_SECOND = 80;
const voicePeers = new Map();
let voiceNextId = 1;
let voicePositions = new Map();
let voicePositionsUpdatedAt = 0;
let voicePositionsPending = false;
let voicePositionErrorLoggedAt = 0;
const voiceSecretFile = new URL("./voice-secret.key", import.meta.url);
let voiceSecret;
try {
  voiceSecret = readFileSync(voiceSecretFile, "utf8").trim();
} catch {
  voiceSecret = crypto.randomBytes(32).toString("hex");
  writeFileSync(voiceSecretFile, voiceSecret, { mode: 0o600 });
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
registerMinecraftEmotes(app, readVoiceToken);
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
  }
}, 250).unref();
setInterval(() => {
  if (voicePeers.size === 0) return;
  const mapped = [...voicePeers.values()].filter((p) => voicePositions.has(p.key)).length;
  console.log(`[voice] peers=${voicePeers.size} withPosition=${mapped} relayed=${voiceRelayed}`);
  voiceRelayed = 0;
}, 30_000).unref();

setInterval(async () => {
  if (voicePeers.size === 0 || voicePositionsPending) return;
  voicePositionsPending = true;
  try {
    const response = await fetch("http://127.0.0.1:18741/positions", { signal: AbortSignal.timeout(1500) });
    if (!response.ok) throw new Error(`Position service returned HTTP ${response.status}`);
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error("Position service returned invalid data");
    const next = new Map();
    for (const entry of entries) {
      if (typeof entry.n !== "string" || typeof entry.w !== "string"
          || ![entry.x, entry.y, entry.z, entry.r].every(Number.isFinite)) {
        throw new Error("Position service returned an invalid player position");
      }
      next.set(entry.n.toLowerCase(), entry);
    }
    voicePositions = next;
    voicePositionsUpdatedAt = Date.now();
  } catch (error) {
    if (Date.now() - voicePositionErrorLoggedAt > 30000) {
      console.error("Unable to update voice positions:", error);
      voicePositionErrorLoggedAt = Date.now();
    }
  } finally {
    voicePositionsPending = false;
  }
}, 100).unref();

function voiceSend(peer, data) {
  if (peer.ws.readyState === 1 && peer.ws.bufferedAmount < 262144) peer.ws.send(data);
}

// Voice parties: members hear each other at full volume anywhere on the server
const VOICE_PARTY_MAX = 8;
const VOICE_INVITE_MS = 60_000;
const VOICE_PARTY_GRACE_MS = 90_000;
const voiceParties = new Map();
const voicePartyOf = new Map();
const voiceInvites = new Map();
const voiceNames = new Map();
const voiceLeaveTimers = new Map();
let voicePartyNext = 1;
function voicePeerByKey(key) {
  for (const p of voicePeers.values()) if (p.key === key) return p;
  return null;
}
function voiceSendKey(key, msg) {
  const peer = voicePeerByKey(key);
  if (peer) voiceSend(peer, JSON.stringify(msg));
}
function voicePartyState(party) {
  if (!party) return null;
  return {
    id: party.id,
    leader: voiceNames.get(party.leader) || party.leader,
    members: [...party.members].map((k) => ({ name: voiceNames.get(k) || k, online: !!voicePeerByKey(k) })),
  };
}
function voicePartyBroadcast(party) {
  const state = voicePartyState(party);
  for (const k of party.members) voiceSendKey(k, { t: "party", party: state });
}
function voicePartyLeave(key, quiet) {
  const id = voicePartyOf.get(key);
  const party = voiceParties.get(id);
  voicePartyOf.delete(key);
  clearTimeout(voiceLeaveTimers.get(key));
  voiceLeaveTimers.delete(key);
  if (!party) return;
  party.members.delete(key);
  if (!quiet) voiceSendKey(key, { t: "party", party: null });
  if (party.members.size <= 1) {
    for (const k of party.members) {
      voicePartyOf.delete(k);
      voiceSendKey(k, { t: "party", party: null });
      voiceSendKey(k, { t: "toast", text: "Your voice party ended." });
    }
    voiceParties.delete(id);
    return;
  }
  if (party.leader === key) party.leader = [...party.members][0];
  for (const k of party.members) voiceSendKey(k, { t: "toast", text: `${voiceNames.get(key) || key} left the voice party.` });
  voicePartyBroadcast(party);
}
function voicePartyJoin(key, party) {
  if (voicePartyOf.get(key) === party.id) return;
  if (voicePartyOf.has(key)) voicePartyLeave(key, true);
  for (const k of party.members) voiceSendKey(k, { t: "toast", text: `${voiceNames.get(key) || key} joined the voice party.`, good: true });
  party.members.add(key);
  voicePartyOf.set(key, party.id);
  voicePartyBroadcast(party);
}
function voicePartyInvite(fromKey, toName) {
  const toKey = String(toName || "").toLowerCase();
  const toast = (text) => voiceSendKey(fromKey, { t: "toast", text });
  if (!/^[a-z0-9_]{1,16}$/.test(toKey) || toKey === fromKey) return toast("Pick another player to invite.");
  if (!voicePeerByKey(toKey)) return toast(`${toName} isn't in voice chat right now.`);
  let party = voiceParties.get(voicePartyOf.get(fromKey));
  if (party && party.members.has(toKey)) return toast(`${voiceNames.get(toKey)} is already in your party.`);
  if (party && party.members.size >= VOICE_PARTY_MAX) return toast(`Voice parties can have up to ${VOICE_PARTY_MAX} players.`);
  if (!party) {
    party = { id: voicePartyNext++, leader: fromKey, members: new Set([fromKey]) };
    voiceParties.set(party.id, party);
    voicePartyOf.set(fromKey, party.id);
    voicePartyBroadcast(party);
  }
  if (!voiceInvites.has(toKey)) voiceInvites.set(toKey, new Map());
  voiceInvites.get(toKey).set(fromKey, { party: party.id, expires: Date.now() + VOICE_INVITE_MS });
  voiceSendKey(toKey, { t: "invite", from: voiceNames.get(fromKey) || fromKey, size: party.members.size });
  voiceSendKey(fromKey, { t: "toast", text: `Invited ${voiceNames.get(toKey)} to your voice party.`, good: true });
}
function voicePartyAnswer(key, fromName, accept) {
  const fromKey = String(fromName || "").toLowerCase();
  const mine = voiceInvites.get(key);
  const invite = mine && mine.get(fromKey);
  if (mine) mine.delete(fromKey);
  if (!invite || invite.expires < Date.now()) return voiceSendKey(key, { t: "toast", text: "That invite expired." });
  if (!accept) return voiceSendKey(fromKey, { t: "toast", text: `${voiceNames.get(key) || key} declined your voice party invite.` });
  const party = voiceParties.get(invite.party);
  if (!party) return voiceSendKey(key, { t: "toast", text: "That voice party already ended." });
  if (party.members.size >= VOICE_PARTY_MAX) return voiceSendKey(key, { t: "toast", text: "That voice party is full." });
  voicePartyJoin(key, party);
}
function voicePartyControl(peer, m) {
  if (m.t === "invite") voicePartyInvite(peer.key, m.to);
  else if (m.t === "accept" || m.t === "decline") voicePartyAnswer(peer.key, m.from, m.t === "accept");
  else if (m.t === "leave") voicePartyLeave(peer.key);
  else if (m.t === "scope") peer.partyOnly = !!m.party;
  else if (m.t === "kick") {
    const party = voiceParties.get(voicePartyOf.get(peer.key));
    const target = String(m.name || "").toLowerCase();
    if (!party || party.leader !== peer.key || !party.members.has(target) || target === peer.key) return;
    voicePartyLeave(target, false);
    voiceSendKey(target, { t: "toast", text: `${peer.name} removed you from the voice party.` });
  } else if (m.t === "lead") {
    const party = voiceParties.get(voicePartyOf.get(peer.key));
    const target = String(m.name || "").toLowerCase();
    if (!party || party.leader !== peer.key || !party.members.has(target)) return;
    party.leader = target;
    voicePartyBroadcast(party);
  }
}
setInterval(() => {
  const now = Date.now();
  for (const [key, mine] of voiceInvites) {
    for (const [from, inv] of mine) if (inv.expires < now) mine.delete(from);
    if (!mine.size) voiceInvites.delete(key);
  }
}, 30_000).unref();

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
  const peer = { id: voiceNextId++ & 0xffff || 1, name: info.name, key, ws: client, windowStart: 0, frames: 0, pan: Number(request.query?.v || 0), partyOnly: false };
  voicePeers.set(peer.id, peer);
  voiceNames.set(key, info.name);
  clearTimeout(voiceLeaveTimers.get(key));
  voiceLeaveTimers.delete(key);
  voiceSend(peer, JSON.stringify({
    t: "hello", id: peer.id, range: VOICE_RANGE,
    peers: [...voicePeers.values()].filter((other) => other !== peer).map((other) => ({ id: other.id, name: other.name })),
    party: voicePartyState(voiceParties.get(voicePartyOf.get(key))),
  }));
  const rejoined = voiceParties.get(voicePartyOf.get(key));
  if (rejoined) voicePartyBroadcast(rejoined);
  for (const other of voicePeers.values()) {
    if (other !== peer) voiceSend(other, JSON.stringify({ t: "join", id: peer.id, name: peer.name }));
  }

  client.on("message", (data, isBinary) => {
    if (!isBinary) {
      if (data.length > 512) return;
      let m;
      try { m = JSON.parse(String(data)); } catch { return; }
      if (m && typeof m.t === "string") voicePartyControl(peer, m);
      return;
    }
    if (!Buffer.isBuffer(data) || data.length < 1 || data.length > VOICE_MAX_FRAME) return;
    const now = Date.now();
    if (now - peer.windowStart > 1000) {
      peer.windowStart = now;
      peer.frames = 0;
    }
    if (++peer.frames > VOICE_MAX_FRAMES_PER_SECOND) return;
    peer.lastFrame = now;
    const fresh = now - voicePositionsUpdatedAt <= 1000;
    const from = fresh ? voicePositions.get(peer.key) : null;
    const partyId = voicePartyOf.get(peer.key);
    for (const other of voicePeers.values()) {
      if (other === peer) continue;
      const together = partyId !== undefined && voicePartyOf.get(other.key) === partyId;
      if (peer.partyOnly && !together) continue;
      const to = from ? voicePositions.get(other.key) : null;
      const near = to && to.w === from.w;
      if (!near && !together) continue;
      if (!near) {
        // party member far away or in another world: full volume, straight ahead
        const head = [peer.id >> 8, peer.id & 255, 255];
        if (other.pan >= 3) head.push(0, 0, 3);
        else if (other.pan === 2) head.push(128);
        voiceSend(other, Buffer.concat([Buffer.from(head), data]));
        voiceRelayed++;
        continue;
      }
      const dx = from.x - to.x, dz = from.z - to.z;
      const distance = Math.hypot(dx, to.y - from.y, dz);
      if (distance > VOICE_RANGE && !together) continue;
      const level = together || distance <= VOICE_FULL ? 1 : 1 - 0.88 * ((distance - VOICE_FULL) / (VOICE_RANGE - VOICE_FULL));
      const gain = Math.max(24, Math.round(255 * level));
      const head = [peer.id >> 8, peer.id & 255, gain];
      if (other.pan >= 3) {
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
    const party = voiceParties.get(voicePartyOf.get(peer.key));
    if (party) {
      voicePartyBroadcast(party);
      clearTimeout(voiceLeaveTimers.get(peer.key));
      voiceLeaveTimers.set(peer.key, setTimeout(() => {
        if (!voicePeerByKey(peer.key)) voicePartyLeave(peer.key, true);
      }, VOICE_PARTY_GRACE_MS));
    }
  });
  client.on("error", () => {});
}

const LISTEN_KEY_FILE = path.join(__dirname, "data", "listen-internal.key");
let listenKey;
try {
  listenKey = readFileSync(LISTEN_KEY_FILE, "utf8").trim();
} catch {}
if (!listenKey) {
  listenKey = crypto.randomBytes(24).toString("hex");
  writeFileSync(LISTEN_KEY_FILE, listenKey + "\n", { mode: 0o600 });
}
const listenParty = createListenParty({ log: app.log, secret: listenKey, internalPort: 18742 });

const voiceInternal = http.createServer((req, res) => {
  const done = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const given = Buffer.from(String(req.headers["x-listen-key"] || ""));
  const want = Buffer.from(listenKey);
  if (req.method !== "POST" || req.url !== "/voice-open" || given.length !== want.length || !crypto.timingSafeEqual(given, want)) return done(403, { ok: false });
  let body = "";
  req.setEncoding("utf8");
  req.on("data", (chunk) => { body += chunk; if (body.length > 2048) req.destroy(); });
  req.on("end", () => {
    let msg;
    try { msg = JSON.parse(body); } catch { return done(400, { ok: false }); }
    const key = String(msg.name || "").toLowerCase();
    const invite = String(msg.invite || "");
    const peer = /^[a-z0-9_]{1,16}$/.test(key) ? voicePeerByKey(key) : null;
    if (!peer) return done(200, { ok: false, error: "Voice chat isn't connected. Reload the game page, then try /vc again." });
    voiceSend(peer, JSON.stringify({ t: "open", tab: invite ? "party" : "" }));
    if (invite) voicePartyInvite(key, invite);
    done(200, { ok: true });
  });
});
voiceInternal.on("error", (error) => app.log.error({ err: error }, "Voice internal server failed"));
voiceInternal.listen(18743, "127.0.0.1");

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
  let listenName = null;
  let listenUnregister = null;
  let connectDeadline = 0;
  let cancelAdmission = null;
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
    cancelAdmission?.();
    if (gate?.timer) clearTimeout(gate.timer);
    if (client.readyState === 1) client.close(code, reason);
    backend?.destroy();
    listenUnregister?.();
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
    if (payload.mode === "ok" && payload.name && !listenUnregister) {
      listenName = payload.name;
      listenUnregister = listenParty.register(payload.name, (text) => {
        if (client.readyState === 1 && client.bufferedAmount < MINECRAFT_BRIDGE_MAX_BUFFER) client.send(text);
      });
    }
  }

  function startBackend(login = true) {
    if (!gate || closed) return;
    if (gate.timer) clearTimeout(gate.timer);
    pendingMessages.push(gate.buf);
    pendingBytes += gate.buf.length;
    gate = null;
    const admit = () => {
      cancelAdmission = null;
      if (closed || client.readyState !== 1) return;
      connectDeadline = Date.now() + MINECRAFT_BACKEND_CONNECT_TIMEOUT;
      try {
        connectBackend();
      } catch (error) {
        request.log.error({ err: error }, "Minecraft backend admission failed");
        closeConnection(1011, "Minecraft connection failed. Rejoin shortly.");
      }
    };
    if (!login) admit();
    else cancelAdmission = minecraftAdmission.enqueue(admit, reason => {
      request.log.warn({ reason }, "Minecraft join queue rejected a connection");
      closeConnection(1013, "Many players are joining. Rejoin in 20 seconds.");
    });
  }

  function beginAuth(name) {
    const key = name.toLowerCase();
    const clientIp = mcClientIp(request);
    let ban;
    try {
      ban = mcBanned(clientIp, key);
    } catch (error) {
      request.log.error({ err: error, player: name }, "Could not check Minecraft bans");
      sendAuth({ mode: "unavailable", name, error: "The server could not check bans. Retry shortly; you have not been banned." });
      setTimeout(() => closeConnection(1011, "Ban check unavailable."), 500);
      return;
    }
    if (ban) {
      request.log.warn({ player: name, banType: mcIpBans.names.has(key) ? "name" : "ip" },
        "Minecraft login denied by ban");
      sendAuth({ mode: "banned", name, error: `You are banned from this server. Reason: ${ban.reason || "Banned by an operator."}` });
      setTimeout(() => closeConnection(1008, "You are banned from this server."), 500);
      return;
    }
    if (clientIp) {
      mcIps[key] = clientIp;
      mcIpsDirty = true;
    }
    const failure = mcLoginFailure(key, clientIp);
    if (failure && failure.lockedUntil > Date.now()) {
      request.log.warn({ player: name }, "Minecraft login denied by temporary password lock");
      sendAuth({ mode: "locked", name, error: `Too many wrong passwords from this connection. Retry in ${Math.ceil((failure.lockedUntil - Date.now()) / 1000)} seconds. This is not a ban.` });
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
          const ip = mcClientIp(request);
          const recent = (mcRegistrationsByIp.get(ip) || []).filter((t) => Date.now() - t < 3_600_000);
          if (recent.length >= MC_AUTH_REGISTER_PER_IP_PER_HOUR) {
            request.log.warn({ player: name }, "Minecraft registration rate limit reached");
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
        const ip = mcClientIp(request);
        const failureKey = mcFailureKey(key, ip);
        const failure = mcLoginFailure(key, ip);
        if (failure.lockedUntil > Date.now()) {
          request.log.warn({ player: name }, "Minecraft login denied by temporary password lock");
          sendAuth({ mode: "locked", name, error: `Too many wrong passwords from this connection. Retry in ${Math.ceil((failure.lockedUntil - Date.now()) / 1000)} seconds. This is not a ban.` });
          setTimeout(() => closeConnection(1008, "Account temporarily locked."), 500);
          return;
        }
        const expected = Buffer.from(account.hash, "hex");
        const actual = await mcHashPassword(password, Buffer.from(account.salt, "hex"), account.iterations);
        if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
          mcLoginFailures.delete(failureKey);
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
            request.log.warn({ player: name }, "Minecraft temporary password lock triggered");
          }
          mcLoginFailures.set(failureKey, failure);
          if (gate.attempts >= MC_AUTH_MAX_ATTEMPTS_PER_CONNECTION || failure.lockedUntil > Date.now()) {
            sendAuth({ mode: "locked", name, error: "Too many wrong passwords from this connection. Retry in 5 minutes. This is not a ban." });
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
    if (opening.kind === "status") startBackend(false);
    else beginAuth(opening.name);
  }

  client.on("message", (data, isBinary) => {
    if (gate && !isBinary) {
      handleAuthSubmit(Buffer.isBuffer(data) ? data.toString("utf8") : Buffer.from(data).toString("utf8"));
      return;
    }
    if (!isBinary) {
      if (!gate) {
        if (listenName && data.length < 16384) {
          let msg = null;
          try { msg = JSON.parse(data.toString("utf8")); } catch {}
          if (msg?.type === "xylora-listen") listenParty.handle(listenName, msg);
        }
        return;
      }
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
    cancelAdmission?.();
    if (retryTimer) clearTimeout(retryTimer);
    if (gate?.timer) clearTimeout(gate.timer);
    release();
    backend?.destroy();
    listenUnregister?.();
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

let keys = [];

function loadkeys() {
  try {
    const content = readFileSync(path.join(__dirname, ".env"), "utf8");
    const match = content.match(/^AD_FREE_KEYS=(.*)$/m);
    keys = match ? match[1].split(",").map((item) => item.trim()).filter(Boolean) : [];
  } catch {
    keys = [];
  }
}

loadkeys();

watchFile(path.join(__dirname, ".env"), { interval: 5000 }, (curr, prev) => {
  if (curr.mtime === prev.mtime) return;
  delete process.env.AD_FREE_KEYS;
  delete process.env.ANNOUNCE_USER;
  delete process.env.ANNOUNCE_PASS;
  delete process.env.ASTRA_SECRET_KEY;
  delete process.env.ASTRA_BASE_URL;
  dotenv.config();
  loadkeys();
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
  return { success: keys.includes(key) };
});

const baseurl = () =>
  (process.env.ASTRA_BASE_URL || "https://astra-education.top/astra").replace(/\/+$/, "");

async function astrajson(url, options) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { res, data };
}

const cache = { at: 0, data: null };

app.get("/api/cloud/studies", {
  config: {
    rateLimit: {
      max: 60,
      timeWindow: 60 * 1000,
      ban: 0,
    },
  },
}, async (request, reply) => {
  if (cache.data && Date.now() - cache.at < 5 * 60 * 1000) {
    reply.header("cache-control", "public, max-age=300");
    return cache.data;
  }

  try {
    const base = baseurl();
    const out = await astrajson(`${base}/api/cg/games`, {
      headers: { accept: "application/json" },
    });
    if (!out.res.ok || !out.data || !Array.isArray(out.data.games)) {
      throw new Error("studies unavailable");
    }

    const studies = out.data.games
      .filter((item) => item && item.embedId)
      .map((item) => ({
        name: String(item.gameName || "").trim(),
        lesson: String(item.embedId),
        logo: item.logo
          ? /^https?:\/\//i.test(item.logo)
            ? item.logo
            : `${base}${item.logo.startsWith("/") ? "" : "/"}${item.logo}`
          : "",
        provider: item.provider || "",
      }))
      .filter((item) => item.name && item.lesson);

    cache.at = Date.now();
    cache.data = { ok: true, studies };
    reply.header("cache-control", "public, max-age=300");
    return cache.data;
  } catch (err) {
    request.log.error({ err }, "failed to load studies");
    return reply.code(502).send({ ok: false, error: "studies unavailable" });
  }
});

app.get("/api/cloud/image", {
  config: {
    rateLimit: {
      max: 600,
      timeWindow: 60 * 1000,
      ban: 0,
    },
  },
}, async (request, reply) => {
  const source = request.query?.src;
  if (typeof source !== "string") {
    return reply.code(400).send({ error: "A cloud image URL is required." });
  }

  let target;
  let base;
  try {
    base = new URL(baseurl());
    target = new URL(source);
  } catch {
    return reply.code(400).send({ error: "Invalid cloud image URL." });
  }

  const basePath = base.pathname.replace(/\/+$/, "");
  if (
    target.protocol !== "https:" ||
    target.origin !== base.origin ||
    target.username ||
    target.password ||
    !target.pathname.startsWith(`${basePath}/`)
  ) {
    return reply.code(400).send({ error: "Unsupported cloud image URL." });
  }

  try {
    const upstream = await fetch(target, {
      headers: {
        accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        "user-agent": "Xylora/1.0 (https://xylora.network)",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const contentType = upstream.headers.get("content-type") || "";
    if (!upstream.ok || !/^image\/(?:avif|gif|jpeg|png|svg\+xml|webp|x-icon)(?:;|$)/i.test(contentType)) {
      await upstream.body?.cancel();
      request.log.warn({ status: upstream.status, contentType }, "cloud image upstream returned an invalid response");
      return reply.code(502).send({ error: "Cloud image is unavailable." });
    }

    reply
      .header("content-type", contentType)
      .header("cache-control", "public, max-age=86400, stale-while-revalidate=604800")
      .header("x-content-type-options", "nosniff");
    const length = upstream.headers.get("content-length");
    if (length) reply.header("content-length", length);
    if (!upstream.body) return reply.code(502).send({ error: "Cloud image is unavailable." });
    return reply.send(Readable.fromWeb(upstream.body));
  } catch (error) {
    request.log.warn({ err: error }, "cloud image proxy request failed");
    return reply.code(error.name === "TimeoutError" ? 504 : 502).send({ error: "Cloud image is unavailable." });
  }
});

app.post("/api/cloud/studies/session", {
  config: {
    rateLimit: {
      max: 10,
      timeWindow: 60 * 1000,
      ban: 0,
    },
  },
}, async (request, reply) => {
  const secret = process.env.ASTRA_SECRET_KEY;
  if (!secret) {
    return reply.code(503).send({ ok: false, error: "cloud study is not configured" });
  }

  const lesson = String(request.body?.lesson || "").trim();
  if (!/^[a-z0-9_-]{1,64}$/i.test(lesson)) {
    return reply.code(400).send({ ok: false, error: "invalid lesson" });
  }

  for (let i = 0; i < 2; i++) {
    try {
      const out = await astrajson(`${baseurl()}/api/v1/assignments`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ lesson }),
      });

      if (out.data) {
        reply.header("cache-control", "no-store");
        return reply.code(out.res.status).send(out.data);
      }

      if (out.res.status < 500) break;
    } catch (err) {
      if (i) break;
    }
    await sleep(250);
  }

  return reply.code(502).send({ ok: false, error: "session unavailable" });
});

const proxies = {
  "/api/deezer": "https://api.deezer.com",
  "/api/musicbrainz": "https://musicbrainz.org",
  "/api/listenbrainz": "https://labs.api.listenbrainz.org",
  "/api/meting": "https://api.qijieya.cn/meting",
  "/api/lrclib": "https://lrclib.net",
};

function copyheaders(res, reply) {
  const names = [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "cache-control",
    "etag",
    "last-modified",
  ];
  for (const name of names) {
    const value = res.headers.get(name);
    if (value) reply.header(name, value);
  }
}

async function proxyjson(request, reply, base, prefix) {
  try {
    const raw = request.raw.url || "";
    const index = raw.indexOf("?");
    const pathname = raw.slice(prefix.length, index === -1 ? undefined : index);
    const search = index === -1 ? "" : raw.slice(index);
    const target =
      base + (pathname ? (pathname.startsWith("/") ? pathname : `/${pathname}`) : "") + search;

    const headers = {
      "accept-encoding": "identity",
      "user-agent": "Xylora/1.0 (https://xylora.network)",
    };
    for (const name of ["accept", "content-type", "if-none-match", "if-modified-since", "range"]) {
      if (request.headers[name]) headers[name] = request.headers[name];
    }

    const res = await fetch(target, {
      method: request.method,
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });

    copyheaders(res, reply);
    reply.code(res.status);
    if (request.method === "HEAD" || !res.body) return reply.send();
    return reply.send(Readable.fromWeb(res.body));
  } catch (err) {
    request.log.error({ err }, "proxy failed");
    return reply.code(502).send({ error: "proxy failed" });
  }
}

for (const [prefix, base] of Object.entries(proxies)) {
  const handler = (request, reply) => proxyjson(request, reply, base, prefix);
  app.route({ method: ["GET", "HEAD"], url: prefix, handler });
  app.route({ method: ["GET", "HEAD"], url: `${prefix}/*`, handler });
}

const ytmSearchCache = new Map();
const ytmText = value =>
  Array.isArray(value?.runs)
    ? value.runs.map(run => run.text || "").join("")
    : value?.simpleText || "";

app.get("/api/ytmusic/search", {
  config: { rateLimit: { max: 90, timeWindow: 60 * 1000 } },
}, async (request, reply) => {
  const query = typeof request.query?.q === "string" ? request.query.q.trim() : "";
  if (!query || query.length > 120) {
    return reply.code(400).send({ error: "Search query must be between 1 and 120 characters." });
  }

  const cacheKey = query.toLowerCase();
  const cached = ytmSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 60_000) {
    return reply.header("cache-control", "public, max-age=60").send({ results: cached.results });
  }

  try {
    const response = await fetch("https://music.youtube.com/youtubei/v1/search?prettyPrint=false", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://music.youtube.com",
        referer: "https://music.youtube.com/",
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB_REMIX",
            clientVersion: "1.20241118.01.00",
            hl: "en",
            gl: "US",
          },
        },
        query,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`YouTube Music returned HTTP ${response.status}`);

    const data = await response.json();
    const stack = [data];
    const seen = new Set();
    const results = [];
    while (stack.length && results.length < 30) {
      const current = stack.pop();
      if (!current || typeof current !== "object") continue;
      if (Array.isArray(current)) {
        for (let i = current.length - 1; i >= 0; i--) stack.push(current[i]);
        continue;
      }

      const item = current.musicResponsiveListItemRenderer;
      if (item) {
        const columns = item.flexColumns || [];
        const titleColumn = columns[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
        const title = ytmText(titleColumn).trim();
        const metadata = columns.slice(1).map(column =>
          ytmText(column.musicResponsiveListItemFlexColumnRenderer?.text)
        );
        const songMeta = metadata.find(text => text.startsWith("Song • "));
        const artist = songMeta?.slice("Song • ".length).trim();
        const videoId =
          titleColumn?.runs?.find(run => run.navigationEndpoint?.watchEndpoint?.videoId)
            ?.navigationEndpoint?.watchEndpoint?.videoId ||
          item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
            ?.playNavigationEndpoint?.watchEndpoint?.videoId;
        const rawCover = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url;
        let cover = "";
        try {
          const image = new URL(rawCover);
          if (
            image.protocol === "https:" &&
            ["yt3.ggpht.com", "yt3.googleusercontent.com", "i.ytimg.com", "lh3.googleusercontent.com"].includes(image.hostname)
          ) cover = image.href;
        } catch {}
        const durationText = metadata.join(" • ").match(/(?:^| • )(\d{1,2}:\d{2})$/)?.[1];
        const [minutes, seconds] = durationText ? durationText.split(":").map(Number) : [0, 0];

        if (
          songMeta &&
          artist &&
          title &&
          /^[\w-]{11}$/.test(videoId || "") &&
          !seen.has(videoId)
        ) {
          seen.add(videoId);
          results.push({
            videoId,
            title: title.slice(0, 200),
            artist: artist.slice(0, 200),
            cover,
            duration: minutes * 60 + seconds,
          });
        }
      }
      for (const value of Object.values(current)) {
        if (value && typeof value === "object") stack.push(value);
      }
    }

    if (ytmSearchCache.size >= 150) {
      ytmSearchCache.delete(ytmSearchCache.keys().next().value);
    }
    ytmSearchCache.set(cacheKey, { at: Date.now(), results });
    return reply.header("cache-control", "public, max-age=60").send({ results });
  } catch (err) {
    request.log.warn({ err }, "YouTube Music search failed");
    return reply.code(502).send({ error: "YouTube Music search is temporarily unavailable." });
  }
});

function publicurl(raw) {
  if (typeof raw !== "string" || !raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return null;
  }
  return url;
}

app.route({
  method: ["GET", "HEAD"],
  url: "/api/mstream",
  handler: async (request, reply) => {
    const target = publicurl(request.query?.u);
    if (!target) return reply.code(400).send({ error: "invalid url" });

    try {
      const headers = {
        accept: "*/*",
        "accept-encoding": "identity",
        "user-agent": "Xylora/1.0",
      };
      if (request.headers.range) headers.range = request.headers.range;

      const res = await fetch(target, {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(30000),
      });

      copyheaders(res, reply);
      reply.code(res.status);
      if (request.method === "HEAD" || !res.body) return reply.send();
      return reply.send(Readable.fromWeb(res.body));
    } catch (err) {
      request.log.error({ err }, "stream proxy failed");
      return reply.code(502).send({ error: "stream unavailable" });
    }
  },
});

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

const HUB_DIR = "/home/ubuntu/eagler-stage-26.3-live-20261106/plugins/XyloraGameHub";
app.get("/mc-chat-status", async (request, reply) => {
  reply.header("Cache-Control", "no-store");
  const info = readVoiceToken(request.query?.token);
  if (!info) return reply.code(401).send({ error: "Log in to Minecraft first." });
  const file = path.join(HUB_DIR, "..", "XyloraAccounts", "mutes.json");
  try {
    const records = JSON.parse(readFileSync(file, "utf8"));
    const mute = records[info.name.toLowerCase()];
    const muted = !!mute && (mute.until === 0 || mute.until > Date.now());
    return muted ? { muted: true, until: mute.until, reason: mute.reason } : { muted: false };
  } catch (error) {
    if (error.code === "ENOENT") return { muted: false };
    request.log.error({ err: error }, "Could not read Minecraft chat mutes");
    return reply.code(503).send({ error: "Mute status is unavailable." });
  }
});
let skinKeys = { mtime: 0, map: new Map() };
function skinKeyFor(uuid) {
  try {
    const file = path.join(HUB_DIR, "skins.yml");
    const mtime = statSync(file).mtimeMs;
    if (mtime !== skinKeys.mtime) {
      const map = new Map();
      let cur = "";
      for (const line of readFileSync(file, "utf8").split("\n")) {
        const head = /^([0-9a-f-]{36}):\s*$/.exec(line);
        if (head) { cur = head[1]; continue; }
        const key = /^\s+key:\s*(\S+)/.exec(line);
        if (key && cur) map.set(cur, key[1].replace(/^["']|["']$/g, ""));
      }
      skinKeys = { mtime, map };
    }
  } catch {}
  return skinKeys.map.get(uuid) || "";
}
function offlineUuid(name) {
  const h = crypto.createHash("md5").update("OfflinePlayer:" + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
// Raw skin PNG for a player name; the listen panel crops the face (+hat layer) like the tab list.
app.get("/mcskin-of/:name", {
  config: { rateLimit: { max: 240, timeWindow: 60 * 1000 } },
}, async (request, reply) => {
  const name = String(request.params.name || "");
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return reply.code(400).send({ error: "Bad name" });
  const uuid = offlineUuid(name);
  const key = skinKeyFor(uuid);
  const tries = [];
  if (key === "custom") tries.push(path.join(HUB_DIR, "skins-custom", uuid + ".png"));
  else if (/^skin\d+$/.test(key)) tries.push(path.join(HUB_DIR, "skins", key + ".png"));
  tries.push(path.join(HUB_DIR, "skins", "skin1.png"));
  for (const file of tries) {
    try {
      const data = readFileSync(file);
      return reply.header("Content-Type", "image/png").header("Cache-Control", "public, max-age=120").send(data);
    } catch {}
  }
  return reply.code(404).send({ error: "No skin" });
});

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

app.get("/api/verify/", async () => {
  return { verified: true };
});

app.get("/api/verify", async () => {
  return { verified: true };
});

app.get("/", async (request, reply) => {
  return reply.sendFile("index.html");
});

try {
  await app.listen({ port: PORT, host: "127.0.0.1" });
  console.log(`server running on port ${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
