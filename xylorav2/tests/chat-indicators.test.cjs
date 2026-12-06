const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync(path.join(__dirname, "../public/chat.html"), "utf8");
const script = fs.readFileSync(path.join(__dirname, "../public/storage/js/chat.js"), "utf8");

test("typing names expire and new messages are counted while scrolled up", () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
  const { window } = dom;
  window.EMOJI = ["👍"];
  window.fetch = () => new Promise(() => {});
  window.eval(script + `
    me = { username: "alice", role: "user", muteduntil: null };
    window.testChat = { handle, painttyping, scrollbottom, typingUsers };
  `);
  const chat = window.testChat;
  const box = window.document.getElementById("msgs");
  Object.defineProperties(box, {
    scrollHeight: { configurable: true, value: 1000 },
    clientHeight: { configurable: true, value: 200 },
  });

  box.scrollTop = 100;
  chat.handle({ type: "typing", room: "channel:general", username: "bob" });
  assert.equal(window.document.getElementById("typingStatus").textContent, "bob is typing...");
  chat.typingUsers.set("bob", Date.now() - 1);
  chat.painttyping();
  assert.equal(window.document.getElementById("typingStatus").textContent, "");
  chat.handle({ type: "msg", msg: { id: 1, room: "channel:general", fromuser: "bob", text: "hello", time: Date.now() } });
  chat.handle({ type: "msg", msg: { id: 2, room: "channel:general", fromuser: "bob", text: "again", time: Date.now() } });
  const pill = window.document.getElementById("scrollPill");
  assert.equal(pill.textContent, "2 new messages");
  assert.ok(pill.classList.contains("on"));
  chat.scrollbottom();
  assert.ok(!pill.classList.contains("on"));
  } finally {
    dom.window.close();
  }
});

test("online list displays currently playing music as text", () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    window.EMOJI = ["👍"];
    window.fetch = () => new Promise(() => {});
    window.eval(script + `
      me = { username: "alice", role: "user", muteduntil: null };
      window.testHandle = handle;
    `);
    window.testHandle({ type: "presence", users: [
      { username: "bob", role: "user", music: { title: "<Song>", artist: "Artist" } },
    ] });
    const status = window.document.querySelector(".member-music");
    assert.equal(status.textContent, "♫ Listening to <Song> — Artist");
    assert.equal(status.querySelector("song"), null);
    window.testHandle({ type: "presence", users: [{ username: "bob", role: "user" }] });
    assert.equal(window.document.querySelector(".member-music"), null);
  } finally {
    dom.window.close();
  }
});

test("login is visible during startup and account creation enters chat", async () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    let signedIn = false;
    window.WebSocket = class {
      constructor() { this.readyState = 1; }
      send() {}
      close() {}
    };
    window.fetch = async (url, options) => {
      let data = {};
      let status = 200;
      if (url === "/api/meta") data = { chans: ["general"], emojis: ["👍"], cap: false };
      else if (url === "/api/me") {
        if (signedIn) data = { username: "alice", role: "user", muteduntil: null };
        else status = 401;
      } else if (url === "/api/register") {
        assert.equal(JSON.parse(options.body).username, "alice");
        signedIn = true;
      } else if (url === "/api/friends") data = { accepted: [], incoming: [], outgoing: [] };
      else if (url === "/api/groups") data = { groups: [] };
      else if (url === "/api/config") data = { regopen: true, locked: false };
      else if (url.startsWith("/api/messages/")) data = { messages: [] };
      return { ok: status === 200, json: async () => data };
    };
    assert.ok(window.document.getElementById("auth").classList.contains("on"));
    window.eval(script);
    await new Promise(resolve => setTimeout(resolve, 20));
    window.document.getElementById("tabReg").click();
    assert.equal(window.document.querySelector("#authForm h1").textContent, "Create an account");
    window.document.getElementById("authUser").value = "alice";
    window.document.getElementById("authPass").value = "pass1234";
    window.document.getElementById("authForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.ok(window.document.getElementById("app").classList.contains("on"));
    assert.ok(!window.document.getElementById("auth").classList.contains("on"));
  } finally {
    dom.window.close();
  }
});

test("authentication waits for verification and retries after a rejected token", async () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    const calls = [];
    window.fetch = async (url, options) => {
      if (url === "/api/meta") return { ok: true, json: async () => ({ cap: true }) };
      if (url === "/api/me") return { ok: false, json: async () => ({ error: "not signed in" }) };
      if (url === "/api/login") {
        calls.push(JSON.parse(options.body));
        return { ok: false, json: async () => ({ error: "wrong username or password" }) };
      }
      return { ok: true, json: async () => ({}) };
    };
    const widget = window.document.getElementById("capWidget");
    let resets = 0;
    widget.reset = () => resets++;
    window.eval(script);
    await new Promise(resolve => setTimeout(resolve, 20));
    window.document.getElementById("authUser").value = "alice";
    window.document.getElementById("authPass").value = "pass1234";
    const form = window.document.getElementById("authForm");
    const submit = () => form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    submit();
    const afterFirst = resets;
    submit();
    assert.equal(resets, afterFirst);
    assert.equal(calls.length, 0);
    assert.equal(window.document.getElementById("capWrap").style.display, "flex");
    widget.dispatchEvent(new window.CustomEvent("solve", { detail: { token: "proof" } }));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].captchatoken, "proof");
    assert.equal(window.document.getElementById("authFeedback").textContent, "wrong username or password");
    assert.equal(window.document.getElementById("capWrap").style.display, "none");
    submit();
    assert.equal(window.document.getElementById("capWrap").style.display, "flex");
  } finally {
    dom.window.close();
  }
});

test("profiles can be opened, edited and updated without changing account identity", async () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    let profile = { username: "alice", displayName: "alice", bio: "", nameFont: "default", nameColor: "#e8f2ee", role: "user" };
    window.fetch = async (url, options) => {
      if (url === "/api/profile/alice") return { ok: true, json: async () => profile };
      if (url === "/api/profile" && options.method === "POST") {
        profile = { ...profile, ...JSON.parse(options.body) };
        return { ok: true, json: async () => profile };
      }
      return new Promise(() => {});
    };
    window.eval(script + `
      me = { username: "alice", displayName: "alice", role: "user", muteduntil: null };
      paintme();
      window.testHandle = handle;
    `);
    window.testHandle({ type: "msg", msg: { id: 1, room: "channel:general", fromuser: "alice", text: "hello", time: Date.now() } });
    const handle = window.document.querySelector(".message-handle");
    assert.ok(handle.hidden);
    window.document.getElementById("myProfileBtn").click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(window.document.getElementById("profileAction").textContent, "Edit profile");
    window.document.getElementById("profileAction").click();
    window.document.getElementById("profileDisplayName").value = "Alice";
    window.document.getElementById("profileBioInput").value = "Hello";
    window.document.getElementById("profileFont").value = "serif";
    window.document.getElementById("profileColor").value = "#aabbcc";
    window.document.getElementById("profileForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(profile.username, "alice");
    assert.equal(window.document.getElementById("profileBio").textContent, "Hello");
    assert.equal(window.document.getElementById("myName").textContent, "Alice");
    assert.equal(window.document.getElementById("profileHandle").textContent, "@alice");
    assert.equal(window.document.querySelector(".msg .profile-display").textContent, "Alice");
    assert.equal(handle.hidden, false);
    window.testHandle({ type: "profile", user: { ...profile, displayName: "New name" } });
    assert.equal(window.document.getElementById("myName").textContent, "New name");
  } finally {
    dom.window.close();
  }
});

test("message authors remain visible, edits require acceptance, and context actions follow ownership", async () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    let rejectEdit = true;
    window.EMOJI = ["👍"];
    window.fetch = async (url) => {
      if (url === "/api/edit") return { ok: !rejectEdit, json: async () => rejectEdit ? { error: "message blocked" } : { ok: true } };
      if (url === "/api/profile/bob") return { ok: true, json: async () => ({ username: "bob", bio: "Hi", created: Date.UTC(2020, 0, 2), friendshipStatus: "none" }) };
      if (url === "/api/friends/request") return { ok: true, json: async () => ({ ok: true }) };
      if (url === "/api/friends") return { ok: true, json: async () => ({ accepted: [], incoming: [], outgoing: [] }) };
      if (url === "/api/groups") return { ok: true, json: async () => ({ groups: [] }) };
      return new Promise(() => {});
    };
    window.eval(script + `
      me = { username: "alice", role: "user", muteduntil: null };
      window.testHandle = handle;
    `);
    const send = (id, fromuser, text) => window.testHandle({ type: "msg", msg: { id, room: "channel:general", fromuser, text, time: Date.now() } });
    send(1, "bob", "first");
    send(2, "alice", "old");
    send(3, "alice", "next");
    window.testHandle({ type: "del", id: 2 });
    const own = window.document.querySelector('[data-id="3"]');
    assert.equal(own.querySelector(".meta b").textContent, "alice");
    own.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    const menu = window.document.getElementById("messageMenu");
    assert.match(menu.textContent, /Edit message/);
    assert.match(menu.textContent, /Delete message/);
    [...menu.querySelectorAll("button")].find(button => button.textContent === "Edit message").click();
    let input = own.querySelector(".edbox input");
    input.value = "blocked text";
    own.querySelector(".edbox button").click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(own.querySelector("p").textContent, "next");
    assert.match(window.document.getElementById("toast").textContent, /message blocked/);
    rejectEdit = false;
    input.value = "accepted text";
    own.querySelector(".edbox button").click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.match(own.querySelector("p").textContent, /^accepted text/);
    own.querySelector(".message-more").click();
    [...menu.querySelectorAll("button")].find(button => button.textContent === "Edit message").click();
    input = own.querySelector(".edbox input");
    assert.equal(input.value, "accepted text");
    own.querySelectorAll(".edbox button")[1].click();
    window.testHandle({ type: "edit", id: 3, text: "updated elsewhere" });
    own.querySelector(".message-more").click();
    [...menu.querySelectorAll("button")].find(button => button.textContent === "Edit message").click();
    assert.equal(own.querySelector(".edbox input").value, "updated elsewhere");
    own.querySelectorAll(".edbox button")[1].click();
    const other = window.document.querySelector('[data-id="1"]');
    other.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    assert.match(menu.textContent, /React/);
    assert.doesNotMatch(menu.textContent, /Edit message|Delete message/);
    other.querySelector(".meta b").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const userMenu = window.document.getElementById("userMenu");
    assert.match(userMenu.textContent, /Mention/);
    [...userMenu.querySelectorAll("button")].find(button => button.textContent === "View profile").click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(menu.hidden);
    assert.equal(window.document.getElementById("profileHandle").textContent, "@bob");
    assert.match(window.document.getElementById("profileJoined").textContent, /2020/);
    window.document.getElementById("profileAction").click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(window.document.getElementById("profileAction").textContent, "Friend request sent");
    assert.ok(window.document.getElementById("profileAction").disabled);
  } finally {
    dom.window.close();
  }
});

test("reply composer, user menu and local appearance settings work", () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    const sent = [];
    window.fetch = () => new Promise(() => {});
    window.eval(script + `
      me = { username: "alice", role: "user", muteduntil: null };
      ws = { readyState: 1, send: data => window.testSent.push(JSON.parse(data)) };
      window.testHandle = handle;
    `);
    window.testSent = sent;
    window.testHandle({ type: "msg", msg: { id: 21, room: "channel:general", fromuser: "bob", displayName: "Bob", text: "hello", time: Date.now() } });
    const other = window.document.querySelector('[data-id="21"]');
    other.querySelector(".meta b").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    [...window.document.querySelectorAll("#userMenu button")].find(button => button.textContent === "Mention").click();
    assert.equal(window.document.getElementById("entryInput").value, "@bob ");
    other.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    [...window.document.querySelectorAll("#messageMenu button")].find(button => button.textContent === "Reply").click();
    assert.equal(window.document.getElementById("replyComposerName").textContent, "Bob");
    window.document.getElementById("entryInput").value = "Thanks!";
    window.document.getElementById("sendBtn").click();
    assert.equal(sent.at(-1).replyTo, 21);
    assert.ok(window.document.getElementById("replyComposer").hidden);
    window.testHandle({ type: "msg", msg: { id: 22, room: "channel:general", fromuser: "alice", text: "Thanks!", time: Date.now(), replyTo: 21, reply: { id: 21, fromuser: "bob", displayName: "Bob", text: "hello" } } });
    assert.match(window.document.querySelector('[data-id="22"] .reply-reference').textContent, /Bob.*hello/);
    window.testHandle({ type: "edit", id: 21, text: "updated" });
    assert.match(window.document.querySelector('[data-id="22"] .reply-reference').textContent, /updated/);
    window.testHandle({ type: "del", id: 21 });
    assert.match(window.document.querySelector('[data-id="22"] .reply-reference').textContent, /unavailable/);
    window.document.getElementById("compactBtn").click();
    assert.equal(window.localStorage.getItem("chatCompact"), "on");
    assert.ok(window.document.body.classList.contains("compact-messages"));
    window.document.getElementById("pingVolume").value = "25";
    window.document.getElementById("pingVolume").dispatchEvent(new window.Event("input"));
    assert.equal(window.localStorage.getItem("chatPingVolume"), "25");
  } finally {
    dom.window.close();
  }
});

test("mention sound uses two gentle tones and does not play for your own messages", () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    const tones = [];
    window.fetch = () => new Promise(() => {});
    window.AudioContext = class {
      constructor() { this.currentTime = 0; this.state = "running"; this.destination = {}; }
      createOscillator() {
        const oscillator = { frequency: { value: 0 }, connect() {}, start() { tones.push(this.frequency.value); }, stop() {} };
        return oscillator;
      }
      createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    };
    window.eval(script + `
      me = { username: "alice", role: "user", muteduntil: null };
      window.testHandle = handle;
    `);
    window.testHandle({ type: "msg", msg: { id: 1, room: "channel:general", fromuser: "alice", text: "@alice", time: Date.now() } });
    assert.equal(tones.length, 0);
    window.testHandle({ type: "msg", msg: { id: 2, room: "channel:general", fromuser: "bob", text: "hello @alice", time: Date.now() } });
    assert.deepEqual(tones, [620, 830]);
    window.document.getElementById("previewSound").click();
    assert.equal(tones.length, 4);
  } finally {
    dom.window.close();
  }
});

test("staff controls show an unmute action for permanently muted users", async () => {
  const dom = new JSDOM(html, { url: "https://example.test/chat.html", runScripts: "outside-only" });
  try {
    const { window } = dom;
    window.fetch = async (url) => {
      if (url.startsWith("/api/mod/users")) return { ok: true, json: async () => ({ users: [{ username: "bob", role: "user", muteduntil: 0 }] }) };
      if (url === "/api/config") return { ok: true, json: async () => ({ regopen: true, locked: false }) };
      return new Promise(() => {});
    };
    window.eval(script + `
      me = { username: "alice", role: "owner", muteduntil: null };
      paintme();
    `);
    window.document.getElementById("settingsBtn").click();
    window.document.getElementById("stStaff").click();
    await new Promise(resolve => setTimeout(resolve, 10));
    const actions = [...window.document.querySelectorAll("#modResults button")].map((button) => button.textContent);
    assert.ok(actions.includes("unmute"));
    assert.ok(!actions.includes("mute"));
  } finally {
    dom.window.close();
  }
});
