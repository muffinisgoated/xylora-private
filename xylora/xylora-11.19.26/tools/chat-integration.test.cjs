const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const WebSocket = require("ws");

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function event(ws, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ws.off("message", receive); reject(new Error("event timeout")); }, 5000);
    function receive(raw) {
      const message = JSON.parse(raw);
      if (!predicate(message)) return;
      clearTimeout(timer);
      ws.off("message", receive);
      resolve(message);
    }
    ws.on("message", receive);
  });
}
async function unusedPort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test("music presence, moderation, spam and shutdown work together", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xylora-chat-test-"));
  const root = path.join(__dirname, "..");
  fs.copyFileSync(path.join(root, "chat.cjs"), path.join(dir, "chat.cjs"));
  fs.copyFileSync(path.join(root, "chat-moderation.cjs"), path.join(dir, "chat-moderation.cjs"));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  const port = await unusedPort();
  const base = `http://127.0.0.1:${port}`;
  let child;
  let output = "";
  const sockets = [];
  async function start() {
    child = spawn(process.execPath, ["chat.cjs"], {
      cwd: dir, env: { ...process.env, CHATTEST: "1", CHATPORT: String(port), CHATDATA: "test.json" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", data => output += data);
    child.stderr.on("data", data => output += data);
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error("chat failed: " + output);
      try { if ((await fetch(base + "/api/meta")).ok) return; } catch {}
      await delay(50);
    }
    throw new Error("chat startup timed out: " + output);
  }
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const exited = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
    child.kill("SIGTERM");
    const result = await exited;
    assert.deepEqual(result, { code: 0, signal: null }, output);
  }
  async function request(url, body, cookie) {
    const response = await fetch(base + url, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  async function connect(cookie) {
    const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie } });
    sockets.push(ws);
    await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    return ws;
  }
  try {
    await start();
    assert.ok(!(await request("/api/meta")).data.chans.includes("casino"));
    assert.equal((await request("/api/casino")).status, 404);
    const alice = await request("/api/register", { username: "testalice", password: "pass1234" });
    const bob = await request("/api/register", { username: "testbob", password: "pass1234" });
    assert.equal(alice.status, 200);
    assert.equal(bob.status, 200);
    const observer = await connect(bob.cookie);
    const chat = await connect(alice.cookie);
    const player = await connect(alice.cookie);
    assert.equal((await request("/api/profile/testalice")).status, 401);
    const initialProfile = (await request("/api/profile/testalice", null, bob.cookie)).data;
    assert.equal(initialProfile.displayName, "testalice");
    assert.ok(Number.isFinite(initialProfile.created));
    assert.equal(initialProfile.friendshipStatus, "none");
    assert.equal((await request("/api/friends/request", { username: "testalice" }, bob.cookie)).status, 200);
    assert.equal((await request("/api/profile/testalice", null, bob.cookie)).data.friendshipStatus, "outgoing");
    assert.equal((await request("/api/profile/testbob", null, alice.cookie)).data.friendshipStatus, "incoming");
    assert.equal((await request("/api/friends/respond", { username: "testbob", accept: true }, alice.cookie)).status, 200);
    assert.equal((await request("/api/profile/testalice", null, bob.cookie)).data.friendshipStatus, "friend");
    const profile = { displayName: "Alice", bio: "Hello!\nWelcome.", nameFont: "serif", nameColor: "#aabbcc" };
    assert.equal((await request("/api/profile", { ...profile, nameFont: "url(evil)" }, alice.cookie)).status, 400);
    assert.equal((await request("/api/profile", { ...profile, nameColor: "red" }, alice.cookie)).status, 400);
    assert.equal((await request("/api/profile", { ...profile, bio: "p.o.r.n" }, alice.cookie)).status, 400);
    assert.equal((await request("/api/profile", { ...profile, displayName: "x".repeat(33) }, alice.cookie)).status, 400);
    for (const nameFont of ["script", "headline", "futuristic", "engraved"])
      assert.equal((await request("/api/profile", { ...profile, nameFont }, alice.cookie)).status, 200);
    const changed = event(observer, m => m.type === "profile" && m.user.username === "testalice");
    const savedProfile = await request("/api/profile", profile, alice.cookie);
    assert.equal(savedProfile.status, 200);
    assert.equal((await changed).user.displayName, "Alice");
    assert.equal((await request("/api/profile/testalice", null, bob.cookie)).data.bio, profile.bio);
    assert.equal((await request("/api/me", null, alice.cookie)).data.username, "testalice");
    let update = event(observer, m => m.type === "presence" && m.users.some(u => u.username === "testalice" && u.music?.title === "A song"));
    player.send(JSON.stringify({ type: "music", title: "A song", artist: "An artist" }));
    assert.equal((await update).users.find(u => u.username === "testalice").music.artist, "An artist");
    const player2 = await connect(alice.cookie);
    update = event(observer, m => m.type === "presence" && m.users.some(u => u.username === "testalice" && u.music?.title === "New song"));
    player2.send(JSON.stringify({ type: "music", title: "New song", artist: "Artist" }));
    await update;
    await delay(550);
    player.send(JSON.stringify({ type: "music", title: "A song", artist: "An artist" }));
    await delay(50);
    update = event(observer, m => m.type === "presence");
    const extra = await connect(bob.cookie);
    assert.equal((await update).users.find(u => u.username === "testalice").music.title, "New song");
    extra.close();
    update = event(observer, m => m.type === "presence" && m.users.some(u => u.username === "testalice" && u.music?.title === "A song"));
    player2.close();
    await update;
    update = event(observer, m => m.type === "presence" && m.users.some(u => u.username === "testalice" && !u.music));
    player.close();
    await update;
    const dmRoom = "dm:testalice::testbob";
    let dmEvent = event(chat, m => m.type === "msg" && m.msg.room === dmRoom);
    observer.send(JSON.stringify({ type: "msg", room: dmRoom, text: "private original" }));
    const dmOriginal = (await dmEvent).msg;
    await delay(1100);
    dmEvent = event(chat, m => m.type === "msg" && m.msg.room === dmRoom);
    observer.send(JSON.stringify({ type: "msg", room: dmRoom, text: "private reply", replyTo: dmOriginal.id }));
    const dmReply = (await dmEvent).msg;
    assert.equal(dmReply.reply.text, "private original");
    const dmHistory = await request("/api/messages/" + encodeURIComponent(dmRoom), null, alice.cookie);
    assert.equal(dmHistory.data.messages.find(m => m.id === dmReply.id).reply.text, "private original");
    const crossRoom = event(observer, m => m.type === "err");
    await delay(1100);
    observer.send(JSON.stringify({ type: "msg", room: "channel:general", text: "invalid reference", replyTo: dmOriginal.id }));
    assert.match((await crossRoom).error, /unavailable/);
    assert.equal((await request("/api/delete", { id: dmOriginal.id }, bob.cookie)).status, 200);
    assert.equal((await request("/api/messages/" + encodeURIComponent(dmRoom), null, alice.cookie)).data.messages.find(m => m.id === dmReply.id).reply.unavailable, true);
    let received = event(observer, m => m.type === "msg");
    chat.send(JSON.stringify({ type: "msg", room: "channel:general", text: "fuck, nice game" }));
    const message = (await received).msg;
    assert.equal(message.text, "fuck, nice game");
    assert.equal(message.displayName, "Alice");
    assert.equal(message.nameFont, "serif");
    const edit = await request("/api/edit", { id: message.id, text: "p.o.r.n" }, alice.cookie);
    assert.equal(edit.status, 400);
    assert.match(edit.data.error, /sexual content/);
    const unsafeEdit = await request("/api/edit", { id: message.id, text: "I LIKE LITTLE KIDS" }, alice.cookie);
    assert.equal(unsafeEdit.status, 400);
    assert.match(unsafeEdit.data.error, /minors/);
    const unsafeMessage = event(chat, m => m.type === "err");
    await delay(1100);
    chat.send(JSON.stringify({ type: "msg", room: "channel:general", text: "I LIKE LITTLE KIDS" }));
    assert.match((await unsafeMessage).error, /minors/);
    for (let i = 0; i < 2; i++) {
      await delay(1100);
      received = event(observer, m => m.type === "msg");
      chat.send(JSON.stringify({ type: "msg", room: "channel:general", text: "same message" }));
      await received;
    }
    await delay(1100);
    const rejected = event(chat, m => m.type === "err");
    chat.send(JSON.stringify({ type: "msg", room: "channel:general", text: "same message!" }));
    assert.match((await rejected).error, /repeated/);
    await delay(1100);
    received = event(observer, m => m.type === "msg");
    chat.send(JSON.stringify({ type: "msg", room: "channel:general", text: "saved right before shutdown" }));
    assert.equal((await received).msg.text, "saved right before shutdown");
    await stop();
    const stored = JSON.parse(fs.readFileSync(path.join(dir, "data", "test.json"), "utf8"));
    assert.ok(stored.messages.some(m => m.text === "saved right before shutdown"), "message was not flushed at shutdown: " + output);
    assert.ok(stored.messages.find(m => m.id === dmReply.id).text.startsWith("enc:"));
    await start();
    const messages = await request("/api/messages/channel%3Ageneral", null, alice.cookie);
    assert.equal(messages.status, 200);
    assert.ok(messages.data.messages.some(m => m.text === "saved right before shutdown"), JSON.stringify(messages.data));
    assert.equal(messages.data.messages.find(m => m.text === "saved right before shutdown").displayName, "Alice");
    const restoredProfile = await request("/api/profile/testalice", null, bob.cookie);
    assert.equal(restoredProfile.data.bio, profile.bio);
    assert.equal(restoredProfile.data.nameColor, "#aabbcc");
    const restoredDm = await request("/api/messages/" + encodeURIComponent(dmRoom), null, alice.cookie);
    assert.equal(restoredDm.data.messages.find(m => m.id === dmReply.id).reply.unavailable, true);
  } finally {
    for (const ws of sockets) ws.terminate();
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
