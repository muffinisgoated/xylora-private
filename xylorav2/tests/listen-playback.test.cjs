const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../public/apps/g26-listen.js"), "utf8");
function playbackContext() {
  const track = { uid: "track", dur: 180, cands: ["https://example.test/a", "https://example.test/b"] };
  const player = { paused: false };
  const audio = {
    readyState: 2, paused: false, seeking: true, duration: 180, currentTime: 5,
    buffered: { length: 0 },
    addEventListener() {}, pause() { this.paused = true; }, load() {}, removeAttribute() {},
    play() { this.paused = false; return Promise.resolve(); }
  };
  const messages = [];
  const listeners = {};
  audio.addEventListener = (type, listener) => { listeners[type] = listener; };
  audio.dataset = {};
  const context = vm.createContext({
    audio, Date, console, current: () => track, party: () => player,
    expectedPos: () => 30, applyVolume() {}, render() {}, renderHero() {}, renderMini() {},
    playbackPosition: () => audio.currentTime,
    send: (...args) => messages.push(args), toast() {}, loadLyrics() {},
    setInterval: fn => { context.tick = fn; },
    encodeURIComponent,
    ui: { lyric: {}, miniLyric: {} }
  });
  vm.runInContext(`
    let loadedUid = "track", audioReady = true, needsUnlock = false, candIndex = 0;
    let mismatched = [], lastAudioTime = 5, lastAudioAdvance = Date.now() - 13000;
    let recoveryCount = 0, recoveryAt = 0, failedUid = "", lyrics = [], lyricUid = "";
    let resumePosition = null, restorePosition = null, rebuffering = false, lastBufferEnd = 0, lastBufferAdvance = 0, lastSyncSeek = 0;
  `, context);
  const start = source.indexOf("function failTrack(");
  const end = source.indexOf("// Line-synced lyrics", start);
  vm.runInContext(source.slice(start, end), context);
  return { context, audio, messages, track, player, listeners };
}

test("buffering does not repeatedly seek to the party wall clock", () => {
  const { context, audio } = playbackContext();
  context.sync(false);
  assert.equal(audio.currentTime, 5);
});

test("metadata loading does not seek ahead of downloaded audio", () => {
  const { audio, listeners } = playbackContext();
  audio.seeking = false;
  listeners.loadedmetadata();
  assert.equal(audio.currentTime, 5);
});

test("mismatched audio durations are never accepted as a last resort", () => {
  const { audio, listeners, messages } = playbackContext();
  audio.duration = 90;
  listeners.loadedmetadata();
  assert.equal(audio.src, "/api/mstream?u=https%3A%2F%2Fexample.test%2Fb&v=2");
  listeners.loadedmetadata();
  assert.equal(messages[0][0], "failed");
  assert.equal(messages[0][1].uid, "track");
});

test("healthy playback resynchronizes once the party position is buffered", () => {
  const { context, audio } = playbackContext();
  audio.seeking = false;
  audio.readyState = 4;
  audio.buffered = { length: 1, start: () => 0, end: () => 60 };
  context.sync(false);
  assert.equal(audio.currentTime, 30);
});

test("near-edge buffering never triggers repeated party-clock seeks", () => {
  const { context, audio } = playbackContext();
  audio.currentTime = 28;
  audio.seeking = false;
  audio.readyState = 4;
  audio.buffered = { length: 1, start: () => 0, end: () => 30.7 };
  for (let i = 0; i < 5; i++) context.sync(false);
  assert.equal(audio.currentTime, 28);
  assert.equal(audio.playbackRate, 1);
});

test("small party drift uses playback rate instead of interrupting audio with seeks", () => {
  const { context, audio } = playbackContext();
  audio.currentTime = 28;
  audio.seeking = false;
  audio.readyState = 4;
  audio.buffered = { length: 1, start: () => 0, end: () => 60 };
  context.sync(false);
  assert.equal(audio.currentTime, 28);
  assert.ok(audio.playbackRate > 1 && audio.playbackRate <= 1.04);
});

test("waiting resumes only after an eight-second buffer reserve", () => {
  const { context, audio, listeners } = playbackContext();
  audio.seeking = false;
  audio.buffered = { length: 1, start: () => 0, end: () => 5.8 };
  listeners.waiting();
  assert.equal(audio.paused, true);
  context.tryPlay();
  assert.equal(audio.paused, true);
  audio.readyState = 4;
  audio.buffered.end = () => 13;
  listeners.progress();
  assert.equal(audio.paused, false);
  assert.equal(audio.currentTime, 5);
});

test("explicit party seeks are applied once even before the target is downloaded", () => {
  const { context, audio } = playbackContext();
  audio.seeking = false;
  audio.readyState = 4;
  audio.buffered = { length: 1, start: () => 0, end: () => 10 };
  context.sync(true);
  assert.equal(audio.currentTime, 30);
  assert.equal(audio.paused, true);
  context.sync(false);
  assert.equal(audio.currentTime, 30);
});

test("a growing buffer prevents reconnect loops but a stopped download still recovers", () => {
  const { context, audio } = playbackContext();
  audio.paused = true;
  audio.seeking = false;
  audio.buffered = { length: 1, start: () => 0, end: () => 6 };
  context.tick();
  assert.equal(audio.src, undefined);
  vm.runInContext("lastBufferAdvance = Date.now() - 13000", context);
  context.tick();
  assert.equal(audio.src, "/api/mstream?u=https%3A%2F%2Fexample.test%2Fa&v=2");
});

test("a fully buffered song ending needs only its remaining audio, not eight seconds", () => {
  const { context, audio } = playbackContext();
  audio.currentTime = 178.5;
  audio.paused = true;
  audio.seeking = false;
  audio.readyState = 4;
  audio.buffered = { length: 1, start: () => 0, end: () => 180 };
  context.expectedPos = () => 178.5;
  context.tryPlay();
  assert.equal(audio.paused, false);
});

test("a stalled stream reconnects the same song instead of silently advancing", () => {
  const { context, audio, messages } = playbackContext();
  audio.dataset = {};
  context.tick();
  assert.equal(audio.src, "/api/mstream?u=https%3A%2F%2Fexample.test%2Fa&v=2");
  assert.equal(messages.length, 0);
  assert.equal(vm.runInContext("audioReady", context), false);
});

test("reconnecting a stalled stream resumes locally instead of restarting at zero", () => {
  const { context, audio, listeners } = playbackContext();
  audio.currentTime = 22;
  context.recoverAudio();
  audio.currentTime = 0;
  listeners.loadedmetadata();
  assert.equal(audio.currentTime, 21.75);
});

test("returning from server-wide music resumes the suspended song position", () => {
  const { context, audio, track, listeners } = playbackContext();
  track.uid = "private-track";
  context.stopAudio = () => { vm.runInContext('loadedUid = ""; resumePosition = null;', context); };
  vm.runInContext("restorePosition = 37", context);
  context.sync(false);
  audio.currentTime = 0;
  audio.seeking = true;
  listeners.loadedmetadata();
  assert.equal(audio.currentTime, 36.75);
});

test("broadcast stop message passes the frozen private position to playback", () => {
  const handlers = {};
  const context = vm.createContext({
    window: { addEventListener: (type, fn) => { handlers[type] = fn; } },
    Date, Math, Set,
    sync: () => { context.positionAtSync = vm.runInContext("restorePosition", context); },
    render() {}, maybeFill() {}, stopAudio() {}, open() {}, setTab() {}, toast() {}, inviteToast() {}
  });
  vm.runInContext(`
    let state = {party:{id:"all",global:true,index:0,queue:[{uid:"broadcast"}],pos:4,paused:false}}, clockOffset=0, stateAt=Date.now();
    let restorePosition=null, djMode=false, loadedUid="broadcast", shownInvites=new Set();
    const party=()=>state && state.party;
    const current=()=>party() && party().queue[party().index];
    const expectedPos=()=>party() ? party().pos : 0;
  `, context);
  const start = source.indexOf('window.addEventListener("xylora-listen",');
  vm.runInContext(source.slice(start, source.indexOf("  function hello()", start)), context);
  handlers["xylora-listen"]({ detail: {
    op: "state", now: Date.now(), globalStopped: true, me: "Alice", invites: [],
    party: { id: "private", index: 0, queue: [{ uid: "private-track" }], pos: 37, paused: false, host: "Alice" }
  } });
  assert.equal(context.positionAtSync, 37);
});

test("server-wide playback does not autofill songs the owner did not choose", () => {
  const context = vm.createContext({ party: () => ({ global: true, queue: [{ uid: "song" }] }) });
  vm.runInContext("let fillBusy=false;", context);
  const start = source.indexOf("function maybeFill()");
  vm.runInContext(source.slice(start, source.indexOf("// ---------- messages", start)), context);
  assert.doesNotThrow(() => context.maybeFill());
});

test("autoplay denial is surfaced even after a user gesture", async () => {
  const { context, audio } = playbackContext();
  audio.paused = true;
  audio.seeking = false;
  audio.readyState = 4;
  audio.buffered = { length: 1, start: () => 0, end: () => 60 };
  audio.play = () => Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
  context.tryPlay(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(vm.runInContext("needsUnlock", context), true);
});

test("lyric timestamps preserve repeated tags and instrumental gaps", () => {
  const context = vm.createContext({});
  const start = source.indexOf("function parseListenLrc(");
  vm.runInContext(source.slice(start, source.indexOf("async function loadLyrics(", start)), context);
  const lines = context.parseListenLrc("[00:01.25][00:03.00]one\n[00:02.00]\n[ar:Artist]");
  assert.deepEqual(JSON.parse(JSON.stringify(lines)), [
    { t: 1.25, s: "one" }, { t: 2, s: "" }, { t: 3, s: "one" }
  ]);
});

test("progress and lyrics freeze during buffering and resume with audible playback", () => {
  const audio = { currentTime: 4, seeking: false, readyState: 4 };
  const ui = { lyric: {}, miniLyric: {} };
  const context = vm.createContext({ audio, ui });
  vm.runInContext('let displayTime = 0, audioReady = true, rebuffering = false; let lyrics = [{t:1,s:"one"},{t:5,s:"two"}];', context);
  const start = source.indexOf("function updateLyrics(");
  vm.runInContext(source.slice(start, source.indexOf("// Autoplay like Spotify:", start)), context);
  assert.equal(context.playbackPosition(), 4);
  context.updateLyrics();
  assert.equal(ui.lyric.textContent, "one");
  audio.currentTime = 30;
  audio.seeking = true;
  audio.readyState = 1;
  assert.equal(context.playbackPosition(), 4);
  context.updateLyrics();
  assert.equal(ui.lyric.textContent, "one");
  audio.seeking = false;
  audio.readyState = 4;
  assert.equal(context.playbackPosition(), 30);
  context.updateLyrics();
  assert.equal(ui.lyric.textContent, "two");
  assert.equal(ui.miniLyric.textContent, "two");
  vm.runInContext("rebuffering = true", context);
  audio.currentTime = 40;
  assert.equal(context.playbackPosition(), 30);
});
