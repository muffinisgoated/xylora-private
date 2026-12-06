const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");

function prng(seed, length) {
  let state = 2166136261;
  for (const char of seed) {
    state ^= char.charCodeAt(0);
    state += (state << 1) + (state << 4) + (state << 7) + (state << 8) + (state << 24);
  }
  state >>>= 0;
  let result = "";
  while (result.length < length) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    result += (state >>> 0).toString(16).padStart(8, "0");
  }
  return result.slice(0, length);
}

test("production captcha protects registration and login", { timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xylora-auth-test-"));
  const root = path.join(__dirname, "..");
  fs.copyFileSync(path.join(root, "chat.cjs"), path.join(dir, "chat.cjs"));
  fs.copyFileSync(path.join(root, "chat-moderation.cjs"), path.join(dir, "chat-moderation.cjs"));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, CHATPORT: String(port), CHATDATA: "auth-test.json" };
  delete env.CHATTEST;
  const child = spawn(process.execPath, ["chat.cjs"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", data => output += data);
  child.stderr.on("data", data => output += data);

  async function request(url, body, cookie) {
    const response = await fetch(base + url, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  async function proof() {
    const { data } = await request("/api/captcha/challenge", {});
    assert.equal(data.challenge.c, 5);
    assert.equal(data.challenge.d, 5);
    const solutions = [];
    for (let i = 1; i <= data.challenge.c; i++) {
      const salt = prng(`${data.token}${i}`, data.challenge.s);
      const target = prng(`${data.token}${i}d`, data.challenge.d);
      let n = 0;
      while (!createHash("sha256").update(salt + n).digest("hex").startsWith(target)) n++;
      solutions.push(n);
    }
    const redeemed = await request("/api/captcha/redeem", { token: data.token, solutions });
    assert.equal(redeemed.data.success, true);
    assert.equal((await request("/api/captcha/redeem", { token: data.token, solutions })).data.success, false);
    return redeemed.data.token;
  }
  try {
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error("chat failed: " + output);
      try { if ((await fetch(base + "/api/meta")).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal((await request("/api/meta")).data.cap, true);
    const credentials = { username: "testalice", password: "pass1234" };
    assert.equal((await request("/api/register", credentials)).status, 403);
    const registerToken = await proof();
    const registered = await request("/api/register", { ...credentials, captchatoken: registerToken });
    assert.equal(registered.status, 200);
    assert.ok(registered.cookie);
    assert.equal((await request("/api/me", null, registered.cookie)).data.username, credentials.username);
    assert.equal((await request("/api/logout", {}, registered.cookie)).status, 200);
    assert.equal((await request("/api/me", null, registered.cookie)).status, 401);
    assert.equal((await request("/api/login", { ...credentials, captchatoken: registerToken })).status, 403);
    const wrongToken = await proof();
    assert.equal((await request("/api/login", { ...credentials, password: "wrong", captchatoken: wrongToken })).status, 401);
    const loginToken = await proof();
    const loggedIn = await request("/api/login", { ...credentials, captchatoken: loginToken });
    assert.equal(loggedIn.status, 200);
    assert.equal((await request("/api/me", null, loggedIn.cookie)).data.username, credentials.username);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once("exit", resolve));
      child.kill("SIGTERM");
      await exited;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
