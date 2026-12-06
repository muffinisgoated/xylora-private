const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");

const source = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
const hash = password => crypto.createHash("sha256").update(password).digest();

function setup(bans = { names: {}, ips: {} }) {
  let now = 1_000_000;
  const failures = new Map(), registrations = new Map(), accounts = {};
  const backends = [], timers = [];
  const context = vm.createContext({
    Buffer, crypto, Date: { now: () => now }, Math, Map, Set, JSON,
    MC_AUTH_SECONDS: 80, MC_AUTH_LOCK_MS: 300_000, MC_AUTH_FAILURE_WINDOW_MS: 300_000,
    MC_AUTH_LOCK_FAILURES: 5, MC_AUTH_MAX_ATTEMPTS_PER_CONNECTION: 5,
    MC_AUTH_REGISTER_PER_IP_PER_HOUR: 50, MC_AUTH_PBKDF2_ITERATIONS: 210_000,
    MC_IPBANS_FILE: "bans.json", mcAccounts: accounts, mcIps: {}, mcIpsDirty: false,
    mcLoginFailures: failures, mcRegistrationsByIp: registrations,
    mcIpBans: { mtime: 0, names: new Map(), ips: new Map() },
    statSync: () => ({ mtimeMs: 1 }), readFileSync: () => JSON.stringify(bans),
    activeMinecraftBridges: 0, MINECRAFT_BACKEND_CONNECT_TIMEOUT: 30_000,
    MINECRAFT_WEBSOCKET_PONG_TIMEOUT: 60_000, MINECRAFT_WEBSOCKET_PING_INTERVAL: 30_000,
    MINECRAFT_BRIDGE_IDLE_TIMEOUT: 120_000, MINECRAFT_BRIDGE_MAX_BUFFER: 8 * 1024 * 1024,
    MINECRAFT_BACKEND: {}, MINECRAFT_BACKEND_RETRY_DELAY: 500,
    setInterval: () => ({ unref() {} }), clearInterval() {},
    setTimeout: (fn, delay) => { const timer = { fn, delay }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cancelled = true; },
    minecraftAdmission: { enqueue(admit) { admit(); return () => {}; } },
    mcHashPassword: async password => hash(password),
    saveMcAccounts: async () => {}, issueVoiceToken: () => "test-token",
    listenParty: { register: () => () => {} },
    parseMinecraftOpening: () => ({ kind: "login", name: context.testName }),
    net: { createConnection: () => {
      const socket = Object.assign(new EventEmitter(), {
        setNoDelay() {}, setTimeout() {}, destroy() {}
      });
      backends.push(socket);
      return socket;
    } }
  });
  vm.runInContext(
    source.slice(source.indexOf("function mcFailureKey"), source.indexOf("setInterval(() => {\n  for (const [key, failure]")) +
    source.slice(source.indexOf("function mcBanned"), source.indexOf("function saveMcAccounts")) +
    source.slice(source.indexOf("function handleMinecraftWebSocket"), source.indexOf('app.get("/minecraft"')),
    context
  );
  return {
    context, failures, registrations, accounts, backends, timers,
    advance: milliseconds => { now += milliseconds; },
    addAccount(name) { accounts[name.toLowerCase()] = { name, salt: "00", hash: hash("correct").toString("hex"), iterations: 1 }; },
    connect(name, ip = "192.0.2.1") {
      context.testName = name;
      const client = new EventEmitter();
      client.readyState = 1;
      client.messages = [];
      client.send = message => client.messages.push(JSON.parse(message));
      client.close = () => { client.readyState = 3; };
      const request = { ip, headers: { "x-forwarded-for": "198.51.100.99" },
        log: { warn() {}, error() {}, info() {} } };
      context.handleMinecraftWebSocket(client, request);
      client.emit("message", Buffer.from([0]), true);
      return {
        messages: client.messages, client,
        async submit(password, confirm = password) {
          client.emit("message", JSON.stringify({ password, confirm }), false);
          await new Promise(resolve => setImmediate(resolve));
          return client.messages.at(-1);
        }
      };
    }
  };
}

test("five failures lock only that username/IP, and expire after five minutes", async () => {
  const state = setup();
  state.addAccount("PlayerA");
  const client = state.connect("PlayerA");
  for (let i = 0; i < 4; i++) assert.equal((await client.submit("wrong")).mode, "login");
  const locked = await client.submit("wrong");
  assert.equal(locked.mode, "locked");
  assert.match(locked.error, /5 minutes.*not a ban/);
  assert.equal(state.connect("PlayerA").messages[0].mode, "locked");
  const otherIp = state.connect("PlayerA", "192.0.2.2");
  assert.equal((await otherIp.submit("correct")).mode, "ok");
  state.advance(300_000);
  assert.equal((await state.connect("PlayerA").submit("correct")).mode, "ok");
});

test("slow password entry and a queued join do not consume the backend retry deadline", async () => {
  const state = setup();
  let admit;
  state.context.minecraftAdmission = { enqueue(callback) { admit = callback; return () => {}; } };
  state.addAccount("PlayerA");
  const connection = state.connect("PlayerA");
  state.advance(45000);
  assert.equal((await connection.submit("correct")).mode, "ok");
  assert.equal(state.backends.length, 0);
  state.advance(15000);
  admit();
  assert.equal(state.backends.length, 1);
  state.backends[0].emit("error", new Error("ECONNREFUSED"));
  assert.equal(connection.client.readyState, 1);
  assert.equal(state.timers.at(-1).delay, 500);
});

test("status requests bypass admission and disconnected queued clients never connect", async () => {
  const state = setup();
  let admits = 0, cancelled = 0, callback;
  state.context.minecraftAdmission = {
    enqueue(admit) { admits++; callback = admit; return () => { cancelled++; }; }
  };
  state.context.parseMinecraftOpening = () => ({ kind: "status" });
  state.connect("Status");
  assert.equal(state.backends.length, 1);
  assert.equal(admits, 0);
  state.context.parseMinecraftOpening = () => ({ kind: "login", name: "PlayerA" });
  state.addAccount("PlayerA");
  const connection = state.connect("PlayerA");
  await connection.submit("correct");
  connection.client.readyState = 3;
  connection.client.emit("close");
  assert.equal(cancelled, 1);
  callback();
  assert.equal(state.backends.length, 1);
});

test("old mistakes do not accumulate indefinitely and successful login clears failures", async () => {
  const state = setup();
  state.addAccount("PlayerA");
  for (let i = 0; i < 4; i++) await state.connect("PlayerA").submit("wrong");
  state.advance(300_000);
  assert.equal((await state.connect("PlayerA").submit("wrong")).mode, "login");
  assert.equal((await state.connect("PlayerA").submit("correct")).mode, "ok");
  assert.equal(state.failures.size, 0);
});

test("a player-linked IP ban does not ban other accounts; named bans retain their reason", () => {
  const state = setup({
    names: { BannedPlayer: { reason: "Operator decision" } },
    ips: { "192.0.2.1": { user: "BannedPlayer", created: 1 } }
  });
  assert.equal(state.connect("NewPlayer").messages[0].mode, "register");
  const banned = state.connect("BannedPlayer").messages[0];
  assert.equal(banned.mode, "banned");
  assert.match(banned.error, /Reason: Operator decision/);
});

test("explicit numeric-IP bans still block everyone at that address", () => {
  const state = setup({ names: {}, ips: { "192.0.2.1": { user: "192.0.2.1", reason: "Explicit IP ban" } } });
  assert.equal(state.connect("PlayerA").messages[0].mode, "banned");
  assert.equal(state.connect("PlayerA", "192.0.2.2").messages[0].mode, "register");
});

test("registration limit uses the trusted client IP, allows existing logins, and expires", async () => {
  const state = setup();
  state.registrations.set("192.0.2.1", Array(49).fill(1_000_000));
  assert.equal((await state.connect("NewPlayer").submit("secret")).mode, "ok");
  assert.match((await state.connect("AnotherPlayer").submit("secret")).error, /Too many accounts/);
  assert.equal((await state.connect("OtherNetwork", "192.0.2.2").submit("secret")).mode, "ok");
  assert.equal((await state.connect("NewPlayer").submit("secret")).mode, "ok");
  state.advance(3_600_000);
  assert.equal((await state.connect("AnotherPlayer").submit("secret")).mode, "ok");
});

test("ban lookup failures are surfaced instead of admitting players or claiming a ban", () => {
  const state = setup();
  state.context.readFileSync = () => { throw new SyntaxError("Invalid ban JSON"); };
  assert.equal(state.connect("PlayerA").messages[0].mode, "unavailable");
});

test("both auth screens display bans and temporary locks without the misleading retry suffix", () => {
  for (const file of ["g26-auth.js", "xyloracraft-auth.js"]) {
    const ui = fs.readFileSync(path.join(__dirname, "../public/apps", file), "utf8");
    const nodes = [];
    const root = { dataset: {}, appendChild(node) { nodes.push(node); } };
    const context = vm.createContext({
      ticker: null, clearInterval() {}, ensureOverlay: () => root,
      el: (_tag, _css, text) => ({ textContent: text }), SHADOW: ""
    });
    vm.runInContext(ui.slice(ui.indexOf("  function handleAuth("),
      ui.indexOf('    const register = message.mode === "register"')) + "}", context);
    context.handleAuth({}, { mode: "banned", error: "Banned. Reason: <example>" });
    assert.equal(nodes.at(-1).textContent, "Banned. Reason: <example>");
    context.handleAuth({}, { mode: "locked", error: "Retry in 30 seconds. This is not a ban." });
    assert.equal(nodes.at(-1).textContent, "Retry in 30 seconds. This is not a ban.");
  }
});
