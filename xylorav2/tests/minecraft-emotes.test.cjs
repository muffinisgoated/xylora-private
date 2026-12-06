const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../lib/minecraft-emotes.js"), "utf8");

function setup({ token = { name: "EmoteProbe" }, response, failure, fileFailure, fileContents } = {}) {
  const handlers = {};
  const calls = [], errors = [];
  const app = {
    get(url, handler) { handlers[url] = handler; },
    post(url, options, handler) { handlers[url] = handler; }
  };
  const context = vm.createContext({
    fs: { readFileSync(file) {
      if (fileFailure) throw new Error("File unavailable");
      return fileContents ? fileContents(file) : "test-key";
    } },
    AbortSignal,
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (failure) throw new Error("Connection refused");
      return response || { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
  });
  vm.runInContext(source.replace('import fs from "node:fs";', "").replace("export function", "function"), context);
  context.registerMinecraftEmotes(app, () => token);
  return {
    calls, errors,
    async invoke(body, url = "/api/mc-emotes", query) {
      const reply = {
        status: 200, headers: {}, body: null,
        header(name, value) { this.headers[name] = value; return this; },
        code(status) { this.status = status; return this; },
        send(body) { this.body = body; return this; }
      };
      await handlers[url]({ body, query, log: { error: (...args) => errors.push(args) } }, reply);
      return reply;
    }
  };
}

test("emote actions require login and reject command-like emote IDs", async () => {
  const unauthenticated = setup({ token: null });
  assert.equal((await unauthenticated.invoke({ op: "play", id: "waving" })).status, 401);
  assert.equal(unauthenticated.calls.length, 0);
  const state = setup();
  for (const id of ["wave\nop Player", "../wave", null, "stop;give"]) {
    assert.equal((await state.invoke({ op: "play", id })).status, 400);
  }
  assert.equal(state.calls.length, 0);
});

test("hash-addressed downloads keep their advertised bytes when the latest pack changes", async () => {
  const sha1 = "a".repeat(40);
  let latest = "old-pack";
  const state = setup({ fileContents(file) {
    if (file.endsWith(`/packs/${sha1}.zip`)) return "old-pack";
    if (file.endsWith("/output/main.zip")) return latest;
    throw new Error("Unexpected resource-pack path");
  } });
  latest = "new-pack";
  const pinned = await state.invoke(null, "/apps/xc/xylora-emotes.zip", { sha1 });
  assert.equal(pinned.body, "old-pack");
  assert.equal(pinned.headers["Cache-Control"], "public, max-age=31536000, immutable");
  const current = await state.invoke(null, "/apps/xc/xylora-emotes.zip");
  assert.equal(current.body, "new-pack");
  assert.equal(current.headers["Cache-Control"], "no-store");
});

test("invalid and missing hash versions never silently serve a different pack", async () => {
  const state = setup({ fileContents() {
    const error = new Error("Snapshot not found");
    error.code = "ENOENT";
    throw error;
  } });
  for (const sha1 of ["../main", ["a".repeat(40)], "g".repeat(40)]) {
    assert.equal((await state.invoke(null, "/apps/xc/xylora-emotes.zip", { sha1 })).status, 400);
  }
  const missing = await state.invoke(null, "/apps/xc/xylora-emotes.zip", { sha1: "b".repeat(40) });
  assert.equal(missing.status, 404);
  assert.equal(state.errors.length, 1);
});

test("the authenticated name, not a client-supplied name, controls emote playback", async () => {
  const state = setup();
  const reply = await state.invoke({ token: "token", name: "OtherPlayer", op: "play", id: "waving" });
  assert.equal(reply.status, 200);
  assert.deepEqual(JSON.parse(state.calls[0].options.body), { name: "EmoteProbe", op: "play", id: "waving" });
  assert.equal(reply.headers["Cache-Control"], "no-store");
});

test("plugin refusals stay refusals and unavailable services are explicitly logged", async () => {
  const refused = setup({ response: { ok: false, status: 409, json: async () => ({ error: "Wait before emoting." }) } });
  const reply = await refused.invoke({ op: "play", id: "waving" });
  assert.equal(reply.status, 409);
  assert.equal(reply.body.error, "Wait before emoting.");
  for (const options of [{ failure: true }, { fileFailure: true },
    { response: { ok: true, status: 200, json: async () => ({ failed: true }) } }]) {
    const state = setup(options);
    assert.equal((await state.invoke({ op: "play", id: "waving" })).status, 503);
    assert.equal(state.errors.length, 1);
  }
});

test("invalid catalogs and missing resource packs do not become successful responses", async () => {
  const invalid = setup();
  assert.equal((await invalid.invoke({ op: "catalog" })).status, 503);
  const missing = setup({ fileFailure: true });
  assert.equal((await missing.invoke(null, "/apps/xc/xylora-emotes.zip")).status, 503);
  assert.equal(missing.errors.length, 1);
});

test("hold-B selection has a neutral center and wraps correctly across the top wedge", () => {
  const wheel = fs.readFileSync(path.join(__dirname, "../public/apps/g26-emotes.js"), "utf8");
  const context = vm.createContext({ Math });
  vm.runInContext(wheel.slice(0, wheel.indexOf("(function")), context);
  const select = context.xyloraEmoteSelection;
  assert.equal(select(0, 0, 7), -1);
  assert.equal(select(0, -100, 7), 0);
  assert.equal(select(-1, -100, 7), 0);
  assert.equal(select(1, -100, 7), 0);
  assert.equal(select(100, 0, 7), 2);
  assert.equal(select(-100, 0, 7), 5);
});

test("repaired empty skin assets bypass the stale immutable cache without changing healthy URLs", async () => {
  const auth = fs.readFileSync(path.join(__dirname, "../public/apps/g26-auth.js"), "utf8");
  const start = auth.lastIndexOf("(function", auth.indexOf("// Server skins use"));
  const requests = [];
  const context = vm.createContext({
    window: { fetch: async url => {
      requests.push(url);
      return { blob: async () => ({}) };
    } },
    location: { origin: "https://mirror.example" },
    XMLHttpRequest: class { open() {} },
    HTMLImageElement: class {},
    FileReader: class { readAsDataURL() {} }
  });
  vm.runInContext(auth.slice(start, auth.indexOf("})();", start) + 5), context);
  for (const hash of ["244c8609d1c39c15b752757b1c4f58c96db3c0cd",
    "4e56b38e068d59dfcc6a629db101a13a869ee7ea"]) {
    await context.window.fetch(`https://textures.minecraft.net/texture/${hash}`);
    assert.equal(requests.at(-1), `https://mirror.example/mcskins/${hash}.png?repair=20261206`);
  }
  const healthy = "873280c58f0a74d5b287f076f17b587745c3ad10";
  await context.window.fetch(`https://textures.minecraft.net/texture/${healthy}`);
  assert.equal(requests.at(-1), `https://mirror.example/mcskins/${healthy}.png`);
});

test("wheel lists group dances first, page large catalogs and keep Stop on every page", () => {
  const wheel = fs.readFileSync(path.join(__dirname, "../public/apps/g26-emotes.js"), "utf8");
  const context = vm.createContext({ Math });
  vm.runInContext(wheel.slice(0, wheel.indexOf("(function")), context);
  const items = [
    { id: "waving", name: "Wave", category: "Gestures" },
    ...Array.from({ length: 9 }, (_, i) => ({ id: `dance_${i}`, name: `Dance ${i}`, category: "Dances" }))
  ];
  const pages = context.xyloraEmotePages(items);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].category, "Dances");
  assert.equal(pages[1].number, 2);
  assert.equal(pages[1].items[2], null);
  assert.equal(pages[2].items[0].id, "waving");
  for (const page of pages) {
    assert.equal(page.items.length, 8);
    assert.equal(page.items[7].id, "stop");
  }
  assert.equal(context.xyloraEmotePages([{ id: "roll", name: "Roll" }])[0].category, "Gestures");
});

test("the launcher automatically enables Xylora packs and keeps a configured entry unchanged", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/apps/g26.html"), "utf8");
  const context = vm.createContext({ TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView });
  vm.runInContext(html.slice(html.indexOf("const xyloraServerName ="),
    html.indexOf("async function configureXyloraServer()")), context);
  const relay = "wss://example.test/minecraft?target=example.test";
  const saved = context.addXyloraServer(null, relay);
  const fields = context.parseServerCompound(saved, { offset: 18 });
  assert.equal(fields.acceptTextures, 1);
  assert.equal(fields.hidden, 0);
  assert.equal(context.addXyloraServer(saved.buffer, relay), null);
});

test("the launcher migrates Xylora pack consent without changing another saved server", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/apps/g26.html"), "utf8");
  const context = vm.createContext({ TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView });
  vm.runInContext(html.slice(html.indexOf("const xyloraServerName ="),
    html.indexOf("async function configureXyloraServer()")), context);
  const relay = "wss://example.test/minecraft?target=example.test";
  const old = Buffer.from(context.addXyloraServer(null, relay));
  old[old.indexOf("acceptTextures") + "acceptTextures".length] = 0;
  const other = Buffer.from(old.subarray(18, -1));
  other[other.indexOf("XyloraMC")] = "Z".charCodeAt(0);
  const header = Buffer.from(old.subarray(0, 18));
  header.writeInt32BE(2, 14);
  const combined = Buffer.concat([header, old.subarray(18, -1), other, Buffer.from([0])]);
  const updated = context.addXyloraServer(new Uint8Array(combined), relay);
  assert.equal(context.parseServerCompound(updated, { offset: 18 }).acceptTextures, 1);
  assert.deepEqual(Buffer.from(updated).subarray(-other.length - 1, -1), other);
});
