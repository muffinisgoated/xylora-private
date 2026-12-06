const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../public/apps/g26-auth.js"), "utf8");
function setup(status, responseOk = true) {
  const listeners = {}, nodes = {}, errors = [], calls = [];
  const document = {
    pointerLockElement: {},
    getElementById: id => nodes[id],
    createElement: () => ({ style: {}, setAttribute() {} }),
    body: { appendChild(node) { nodes[node.id] = node; } }
  };
  const window = { __xyloraVoiceToken: "signed-token", addEventListener: (type, fn) => { listeners[type] = fn; } };
  const context = vm.createContext({
    window, document, overlayActive: false, Date, encodeURIComponent, AbortSignal,
    console: { error: (...args) => errors.push(args) },
    setTimeout: () => 1, clearTimeout() {},
    fetch: async (...args) => { calls.push(args); return { ok: responseOk, status: 503, json: async () => status }; }
  });
  vm.runInContext(source.slice(source.indexOf("  let muteToastTimer"),
    source.indexOf("  function XyloraWebSocket")), context);
  return { document, window, calls, nodes, errors,
    press: event => listeners.keydown({ code: "KeyT", target: {}, ...event }) };
}

test("opening chat shows permanent mute and literal reason without blocking commands", async () => {
  const state = setup({ muted: true, until: 0, reason: "<img src=x onerror=alert(1)>" });
  let blocked = false;
  await state.press({ preventDefault() { blocked = true; } });
  assert.equal(blocked, false);
  assert.match(state.nodes["xylora-mute-notice"].textContent, /permanently/);
  assert.match(state.nodes["xylora-mute-notice"].textContent, /<img src=x onerror=alert\(1\)>/);
  assert.equal(state.calls[0][0], "/mc-chat-status?token=signed-token");
});

test("slash chat shows timed mute with the reason", async () => {
  const state = setup({ muted: true, until: Date.now() + 120000, reason: "Spam" });
  await state.press({ code: "Slash" });
  assert.match(state.nodes["xylora-mute-notice"].textContent, /another 2 minute/);
  assert.match(state.nodes["xylora-mute-notice"].textContent, /Reason: Spam/);
});

test("unmuted players and focused UI inputs do not receive a warning", async () => {
  const state = setup({ muted: false });
  await state.press({ target: { tagName: "INPUT" } });
  assert.equal(state.calls.length, 0);
  await state.press();
  assert.equal(Object.keys(state.nodes).length, 0);
});

test("keyboard repeat, shortcuts and non-gameplay keys do not request mute status", async () => {
  const state = setup({ muted: true, until: 0, reason: "Spam" });
  await state.press({ repeat: true });
  await state.press({ ctrlKey: true });
  await state.press({ code: "KeyW" });
  state.document.pointerLockElement = null;
  await state.press();
  assert.equal(state.calls.length, 0);
});

test("endpoint failure is logged, not reported as unmuted or a successful warning", async () => {
  const state = setup({}, false);
  await state.press();
  assert.equal(state.errors.length, 1);
  assert.equal(Object.keys(state.nodes).length, 0);
});
