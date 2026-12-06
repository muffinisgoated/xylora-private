const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("music player publishes only while the current track is playing", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/spotify.html"), "utf8");
  const code = html.slice(html.indexOf("let musicPresenceSocket=null;"), html.indexOf("let startedPosted=false"));
  const events = {};
  const audio = { paused: true, ended: false, trackId: 1, addEventListener: (name, fn) => { events[name] = fn; } };
  const track = { id: 1, title: "Song", artist: "Artist" };
  const sockets = [];
  class Socket {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
  }
  let tick, timeout;
  let now = 10000;
  const context = { audio, P: { cur: () => track }, WebSocket: Socket,
    location: { protocol: "https:", host: "example.test" }, setInterval: fn => { tick = fn; },
    setTimeout: fn => { timeout = fn; return 1; }, clearTimeout: () => { timeout = null; },
    Date: { now: () => now }, console };
  vm.runInNewContext(code, context);
  tick();
  assert.equal(sockets.length, 0);
  audio.paused = false;
  events.playing();
  const socket = sockets[0];
  assert.equal(socket.url, "wss://example.test/ws");
  socket.readyState = Socket.OPEN;
  socket.onopen();
  assert.equal(socket.sent[0].title, "Song");
  assert.equal(socket.sent[0].artist, "Artist");
  track.artist = "Enriched artist";
  events.playing();
  assert.equal(socket.sent.length, 1);
  assert.ok(timeout);
  now += 600;
  timeout();
  assert.equal(socket.sent[1].artist, "Enriched artist");
  audio.paused = true;
  events.pause();
  assert.equal(socket.readyState, 3);
  tick();
  assert.equal(sockets.length, 1);
});
