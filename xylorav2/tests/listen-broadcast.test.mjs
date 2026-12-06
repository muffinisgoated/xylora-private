import test from "node:test";
import assert from "node:assert/strict";
import { createListenParty } from "../lib/listen-party.js";

test("owner broadcast suspends private sessions and restores their prior positions and pause states", async () => {
  const originalFetch = globalThis.fetch;
  const messages = new Map();
  globalThis.fetch = async (url, opts) => String(url).startsWith("http://127.0.0.1:18730/")
    ? new Response(JSON.stringify({ cands: [{ url: "https://example.test/a.mp3" }] }))
    : originalFetch(url, opts);
  const service = createListenParty({ log: { error: assert.fail }, secret: "test-secret", internalPort: 0 });
  const register = (name) => {
    const inbox = [];
    messages.set(name, inbox);
    service.register(name, (msg) => inbox.push(JSON.parse(msg)));
    service.handle(name, { op: "hello" });
    return inbox;
  };
  const state = (name) => messages.get(name).filter((m) => m.op === "state").at(-1);
  const send = (name, op, extra = {}) => service.handle(name, { op, ...extra });
  const track = (title) => ({ title, artist: "artist", dur: 180 });
  const settled = () => new Promise((resolve) => setTimeout(resolve, 30));
  try {
    while (!service.address()) await settled();
    const endpoint = `http://127.0.0.1:${service.address().port}/listen-open`;
    const command = async (name, action, secret = "test-secret") => {
      const response = await originalFetch(endpoint, {
        method: "POST", headers: { "content-type": "application/json", "x-listen-key": secret },
        body: JSON.stringify({ name, action }),
      });

      test("unmatched DJ selections are reported rather than silently substituted", async () => {
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async () => new Response(JSON.stringify({ cands: [] }));
        const messages = [];
        const service = createListenParty({ log: { error: assert.fail }, secret: "test-secret", internalPort: 0 });
        try {
          while (!service.address()) await new Promise(resolve => setTimeout(resolve, 10));
          service.register("mrmuffinpaws", msg => messages.push(JSON.parse(msg)));
          service.handle("mrmuffinpaws", { op: "hello" });
          const response = await originalFetch(`http://127.0.0.1:${service.address().port}/listen-open`, {
            method: "POST", headers: { "content-type": "application/json", "x-listen-key": "test-secret" },
            body: JSON.stringify({ name: "mrmuffinpaws", action: "all" }),
          });
          assert.equal(response.status, 200);
          service.handle("mrmuffinpaws", { op: "play", global: true, track: { title: "Unknown song", artist: "Artist", dur: 180 } });
          await new Promise(resolve => setTimeout(resolve, 30));
          assert.ok(messages.some(message => message.op === "toast" && message.text.includes("No matching audio found")));
        } finally {
          service.close();
          globalThis.fetch = originalFetch;
        }
      });
      return { status: response.status, body: await response.json() };
    };
    register("mrmuffinpaws");
    register("Alice");
    register("Bob");
    send("Alice", "play", { track: track("Alice song") });
    send("Bob", "play", { track: track("Bob song") });
    await settled();
    send("Alice", "seek", { t: 27 });
    send("Bob", "seek", { t: 42 });
    send("Bob", "pause");
    assert.equal((await command("Alice", "all")).status, 403);
    assert.equal((await command("mrmuffinpaws", "all", "wrong")).status, 403);
    send("Alice", "play", { global: true, track: track("forged") });
    assert.equal(state("Alice").party.queue[0].title, "Alice song");
    assert.equal((await command("mrmuffinpaws", "all")).body.ok, true);
    assert.equal(messages.get("mrmuffinpaws").at(-1).op, "dj");
    send("mrmuffinpaws", "play", { global: true, track: track("DJ song") });
    await settled();
    assert.equal(state("Alice").party.global, true);
    assert.equal(state("Bob").party.queue[0].title, "DJ song");
    send("Alice", "skip");
    send("Alice", "play", { track: track("takeover") });
    send("Alice", "hello");
    assert.equal(state("Alice").party.queue[0].title, "DJ song");
    assert.equal((await command("Alice", "all-stop")).status, 403);
    assert.equal((await command("mrmuffinpaws", "all-stop")).body.ok, true);
    assert.equal(state("Alice").party.queue[0].title, "Alice song");
    assert.equal(state("Alice").party.paused, false);
    assert.ok(state("Alice").party.pos >= 27 && state("Alice").party.pos < 28);
    assert.equal(state("Bob").party.queue[0].title, "Bob song");
    assert.ok(state("Bob").party.pos >= 42 && state("Bob").party.pos < 42.1);
    assert.equal(state("Bob").party.paused, true);
    assert.equal((await command("mrmuffinpaws", "all-stop")).body.ok, false);
  } finally {
    service.close();
    globalThis.fetch = originalFetch;
  }
});
