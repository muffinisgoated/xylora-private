const Fastify = require("fastify");
const cookie = require("@fastify/cookie");
const websocket = require("@fastify/websocket");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { langscore, createSpamGuard } = require("./chat-moderation.cjs");
const { registerYoutubeProxy } = require("../xylorav2/lib/youtube-proxy.cjs");

const PORT = Number(process.env.CHATPORT || 18722);
const HOST = "127.0.0.1";
const DAY = 86400000;
const OWNERS = ["muffin", "taiigo"];
const CHANS = ["announcements", "general", "links", "extra"];
const EMOJIS = ["👍", "❤️", "😂", "🔥", "💀", "👀", "✨"];
const TESTMODE = process.env.CHATTEST === "1";

const app = Fastify({ logger: false, bodyLimit: 6 * 1024 * 1024, trustProxy: true });

app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
  if (!body || !String(body).trim()) return done(null, {});
  try {
    done(null, JSON.parse(body));
  } catch (e) {
    e.statusCode = 400;
    done(e);
  }
});

async function main() {
  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: 16384 } });
  registerYoutubeProxy(app);

  const { default: Cap } = await import("@cap.js/server");
  const CAPCOUNT = 5;
  const CAPDIFF = 5;
  const TOKEN_TTL = 10 * 60 * 1000;

  const capchallenges = new Map();
  const captokens = new Map();

  function perscap() {
    try {
      fs.mkdirSync(path.dirname(path.join(__dirname, "data", "cap-tokens.json")), { recursive: true });
      fs.writeFileSync(
        path.join(__dirname, "data", "cap-tokens.json"),
        JSON.stringify([...captokens.entries()])
      );
    } catch {}
  }

  const signals = ["SIGINT", "SIGTERM", "SIGQUIT"];
  const previousSignalListeners = new Map(signals.map(signal => [signal, new Set(process.listeners(signal))]));
  const cap = new Cap({
    noFSState: true,
    storage: {
      challenges: {
        store: async (k, v) => capchallenges.set(k, v),
        read: async (k) => capchallenges.get(k) || null,
        get: async (k) => capchallenges.get(k) || null,
        delete: async (k) => capchallenges.delete(k),
      },
      tokens: {
        store: async (k, expires) => {
          captokens.set(k, Math.min(expires, Date.now() + TOKEN_TTL));
          perscap();
        },
        get: async (k) => {
          const e = captokens.get(k);
          if (!e || e < Date.now()) return null;
          return e;
        },
        delete: async (k) => {
          captokens.delete(k);
          perscap();
        },
      },
    },
  });
  // Cap's signal handlers exit immediately; coordinate its cleanup with the chat save instead.
  for (const signal of signals) {
    for (const listener of process.listeners(signal)) {
      if (!previousSignalListeners.get(signal).has(listener)) process.removeListener(signal, listener);
    }
  }

  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of capchallenges) if (v.expires < now) capchallenges.delete(k);
    for (const [k, e] of captokens) if (e < now) captokens.delete(k);
  }, 300000).unref();

  const DATA = path.join(__dirname, "data", process.env.CHATDATA || "chat.json");
  const BAKDIR = path.join(__dirname, "data", "backups");

  function freshdb() {
    return {
      v: 1,
      seq: 0,
      users: [],
      sessions: [],
      friends: [],
      groups: [],
      members: [],
      messages: [],
      config: { regopen: "on", locked: false },
    };
  }

  let db;
  try {
    db = JSON.parse(fs.readFileSync(DATA, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    db = freshdb();
  }
  if (!db.v) db.v = 1;
  if (!db.config) db.config = {};
  if (db.config.regopen === undefined) db.config.regopen = "on";
  if (db.config.locked === undefined) db.config.locked = false;

  let saveT = null;
  let writing = null;
  let dirty = false;
  let lastbackup = "";

  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(flush, 400);
  }

  function flush() {
    dirty = true;
    if (writing) return writing;
    writing = (async () => {
      try {
        while (dirty) {
          dirty = false;
          const data = JSON.stringify(db);
          const tmp = DATA + ".tmp";
          await fs.promises.mkdir(path.dirname(DATA), { recursive: true });
          await fs.promises.writeFile(tmp, data);
          await fs.promises.rename(tmp, DATA);
          rotatebak();
        }
        return true;
      } catch (error) {
        console.error("save failed", error);
        return false;
      } finally {
        writing = null;
      }
    })();
    return writing;
  }

  function rotatebak() {
    const today = new Date().toISOString().slice(0, 10);
    if (lastbackup === today) return;
    lastbackup = today;
    fs.mkdir(BAKDIR, { recursive: true }, () => {
      fs.copyFile(DATA, path.join(BAKDIR, "chat-" + today + ".json"), () => {
        fs.readdir(BAKDIR, (e, files) => {
          if (e) return;
          const old = files.filter((f) => f.startsWith("chat-")).sort();
          while (old.length > 7) fs.unlink(path.join(BAKDIR, old.shift()), () => {});
        });
      });
    });
  }

  const nid = () => ++db.seq;

  const KEYFILE = path.join(__dirname, "data", process.env.CHATDATA ? "secret-" + process.env.CHATDATA + ".key" : "secret.key");
  let mkey;
  try {
    mkey = fs.readFileSync(KEYFILE);
    if (mkey.length !== 32) throw new Error("bad key");
  } catch {
    mkey = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(KEYFILE), { recursive: true });
    fs.writeFileSync(KEYFILE, mkey);
  }

  function enc(t) {
    try {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", mkey, iv);
      const ct = Buffer.concat([c.update(String(t), "utf8"), c.final()]);
      return "enc:" + iv.toString("base64") + ":" + c.getAuthTag().toString("base64") + ":" + ct.toString("base64");
    } catch {
      return t;
    }
  }

  function dec(t) {
    if (!t || !t.startsWith("enc:")) return t;
    try {
      const [ivb, tagb, ctb] = t.slice(4).split(":");
      const d = crypto.createDecipheriv("aes-256-gcm", mkey, Buffer.from(ivb, "base64"));
      d.setAuthTag(Buffer.from(tagb, "base64"));
      return Buffer.concat([d.update(Buffer.from(ctb, "base64")), d.final()]).toString("utf8");
    } catch {
      return null;
    }
  }

  let promoted = false;
  for (const name of OWNERS) {
    const u = db.users.find((x) => x.username === name);
    if (u && u.role !== "owner") {
      u.role = "owner";
      promoted = true;
    }
  }
  if (promoted) flush();

  const bad = (reply, code, error) => reply.code(code).send({ error });

  function getuser(name) {
    return db.users.find((u) => u.username === name) || null;
  }

  function card(u) {
    return u ? {
      username: u.username,
      avatar: u.avatar || "",
      role: u.role,
      displayName: u.displayName || u.username,
      nameFont: u.nameFont || "default",
      nameColor: u.nameColor || "#e8f2ee",
    } : null;
  }

  function replycard(message) {
    if (!message.replyTo) return null;
    const original = db.messages.find((item) => item.id === message.replyTo && item.room === message.room);
    if (!original) return { id: message.replyTo, unavailable: true };
    const text = original.room.startsWith("channel:") ? original.text : dec(original.text);
    if (text == null || text.startsWith("enc:")) return { id: message.replyTo, unavailable: true };
    const author = getuser(original.fromuser);
    return { id: original.id, fromuser: original.fromuser, displayName: author?.displayName || original.fromuser, text: text.slice(0, 160) };
  }

  function newsession(username) {
    const s = { sid: crypto.randomBytes(24).toString("hex"), username, expires: Date.now() + 7 * DAY };
    db.sessions.push(s);
    db.sessions = db.sessions.filter((x) => x.expires > Date.now());
    save();
    return s;
  }

  function userof(req) {
    const sid = req.cookies.sid;
    if (!sid) return null;
    const s = db.sessions.find((x) => x.sid === sid && x.expires > Date.now());
    if (TESTMODE && !s) console.error("[dbg] session miss:", JSON.stringify(sid), "known:", db.sessions.map((x) => x.sid.slice(0, 8)).join(","));
    return s ? getuser(s.username) : null;
  }

  async function auth(req, reply) {
    const u = userof(req);
    if (!u) {
      if (TESTMODE) console.error("[auth-fail]", req.method, req.url, "raw-cookie=", JSON.stringify(req.headers.cookie || ""), "parsed=", String(req.cookies.sid || "").slice(0, 12), "| sessions:", db.sessions.length);
      return bad(reply, 401, "log in first");
    }
    req.user = u;
  }

  async function needmod(req, reply) {
    const u = userof(req);
    if (!u) return bad(reply, 401, "log in first");
    if (!isstaff(u)) return bad(reply, 403, "mods only");
    req.user = u;
  }

  const isownername = (u) => u && OWNERS.includes(u.username);
  const isstaff = (u) => u && (isownername(u) || u.role === "mod" || u.role === "owner");
  const isowner = (u) => u && (isownername(u) || u.role === "owner");

  const ismuted = (u) => u.muteduntil !== null && (u.muteduntil === 0 || u.muteduntil > Date.now());

  function validname(n) {
    return typeof n === "string" && /^[a-z0-9_]{2,20}$/i.test(n) ? n.toLowerCase() : null;
  }

  function strfield(v, max) {
    return typeof v === "string" ? v.trim().slice(0, max) : "";
  }

  const logins = new Map();
  const regs = new Map();
  const slow = new Map();
  const spam = createSpamGuard();

  function bucketok(map, key, window, max) {
    const now = Date.now();
    const arr = (map.get(key) || []).filter((t) => now - t < window);
    if (arr.length >= max) return false;
    arr.push(now);
    map.set(key, arr);
    return true;
  }

  async function captchaok(token) {
    if (TESTMODE && !token) return true;
    try {
      const r = await cap.validateToken(String(token || ""));
      return r.success === true;
    } catch {
      return false;
    }
  }

  setInterval(() => {
    const now = Date.now();
    db.sessions = db.sessions.filter((x) => x.expires > now);
    for (const [k, v] of logins) {
      const keep = v.filter((t) => now - t < 600000);
      if (keep.length) logins.set(k, keep);
      else logins.delete(k);
    }
    for (const [k, v] of regs) {
      const keep = v.filter((t) => now - t < 3600000);
      if (keep.length) regs.set(k, keep);
      else regs.delete(k);
    }
    for (const [k, v] of slow) {
      const keep = v.filter((t) => now - t < 1000);
      if (keep.length) slow.set(k, keep);
      else slow.delete(k);
    }
    spam.prune();
  }, 600000).unref();

  function dmpair(room) {
    if (!room.startsWith("dm:")) return null;
    const p = room.slice(3).split("::");
    if (p.length !== 2 || !p[0] || !p[1] || p[0] === p[1]) return null;
    return p;
  }

  function arefriends(a, b) {
    return db.friends.some(
      (f) => f.status === "accepted" &&
        ((f.sender === a && f.receiver === b) || (f.sender === b && f.receiver === a))
    );
  }

  function groupof(room) {
    if (!room.startsWith("group:")) return null;
    const g = db.groups.find((x) => x.id === Number(room.slice(6)));
    return g || null;
  }

  function membernames(g) {
    return db.members.filter((m) => m.groupid === g.id).map((m) => m.username);
  }

  function membercards(g) {
    return membernames(g)
      .map((n) => card(getuser(n)))
      .filter(Boolean);
  }

  function roompeers(room) {
    if (room.startsWith("channel:")) return null;
    const p = dmpair(room);
    if (p) return new Set(p);
    const g = groupof(room);
    if (g) return new Set(membernames(g));
    return new Set();
  }

  function cansee(user, room) {
    const peers = roompeers(room);
    return peers === null || peers.has(user.username);
  }

  function validroom(room) {
    if (typeof room !== "string") return false;
    if (room.startsWith("channel:")) return CHANS.includes(room.slice(8));
    const p = dmpair(room);
    if (p) return !!getuser(p[0]) && !!getuser(p[1]) && arefriends(p[0], p[1]);
    return !!groupof(room);
  }

  const conns = new Set();

  function closeuser(name) {
    for (const c of [...conns]) {
      if (c.username === name) {
        conns.delete(c);
        try { c.ws.close(4002, "account deleted"); } catch {}
      }
    }
  }

  function onlinecards() {
    const seen = new Map();
    for (const c of conns) {
      if (!seen.has(c.username)) seen.set(c.username, card(getuser(c.username)));
      const current = seen.get(c.username);
      if (current && c.music && c.musicUntil > Date.now()
          && (!current.musicAt || c.musicAt > current.musicAt)) {
        current.music = c.music;
        current.musicAt = c.musicAt;
      }
    }
    return [...seen.values()].filter(Boolean).map(({ musicAt, ...user }) => user);
  }

  function pushall(obj, filter) {
    const data = JSON.stringify(obj);
    for (const c of conns) {
      if (c.ws.readyState !== 1) continue;
      if (filter && !filter(c)) continue;
      try {
        c.ws.send(data);
      } catch {}
    }
  }

  function pushtoroom(room, obj) {
    const peers = roompeers(room);
    pushall(obj, peers ? (c) => peers.has(c.username) : () => true);
  }

  function tellnames(names, obj) {
    const set = new Set(names);
    pushall(obj, (c) => set.has(c.username));
  }

  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    console.log("chat shutting down");
    clearTimeout(saveT);
    const keepAlive = setInterval(() => {}, 1000);
    for (const conn of conns) conn.ws.terminate();
    try {
      await app.close();
      clearTimeout(saveT);
      const saved = await flush();
      await cap.cleanup();
      clearInterval(keepAlive);
      process.exit(saved ? 0 : 1);
    } catch (error) {
      console.error("chat shutdown failed:", error);
      process.exit(1);
    }
  }
  for (const signal of signals) process.on(signal, shutdown);

  function tell(conn, error) {
    try {
      conn.ws.send(JSON.stringify({ type: "err", error }));
    } catch {}
  }

  function presencesend() {
    pushall({ type: "presence", users: onlinecards(), locked: !!db.config.locked });
  }

  app.get("/ws", { websocket: true }, (conn, req) => {
    conn.isAlive = true;
    conn.on("pong", () => { conn.isAlive = true; });
    const raw = String(req.headers.cookie || "");
    const m = raw.match(/(?:^|;\s*)sid=([a-f0-9]+)/);
    const sess = m && db.sessions.find((x) => x.sid === m[1] && x.expires > Date.now());
    const user = sess && getuser(sess.username);
    if (!user) {
      try { conn.close(4001, "unauthorized"); } catch {}
      return;
    }
    const me = { ws: conn, username: user.username, sid: sess.sid, typingAt: 0 };
    conns.add(me);
    try { conn.send(JSON.stringify({ type: "me", muteduntil: user.muteduntil ?? null })); } catch {}
    presencesend();

    conn.on("close", () => {
      conns.delete(me);
      setTimeout(presencesend, 50);
    });
    conn.on("error", () => {});

    conn.on("message", (buf) => {
      let o;
      try {
        o = JSON.parse(buf.toString());
      } catch {
        return;
      }
      if (!o || typeof o !== "object" || Array.isArray(o)) return;
      if (o.type === "music") {
        if (Date.now() - (me.musicUpdateAt || 0) < 500) return;
        me.musicUpdateAt = Date.now();
        const title = strfield(o.title, 120).replace(/[\u0000-\u001f\u007f]/g, " ");
        const artist = strfield(o.artist, 120).replace(/[\u0000-\u001f\u007f]/g, " ");
        const music = title && !langscore(title + " " + artist) ? { title, artist } : null;
        const changed = JSON.stringify(me.music || null) !== JSON.stringify(music);
        me.music = music;
        if (changed) me.musicAt = Date.now();
        me.musicUntil = Date.now() + 90000;
        if (changed) presencesend();
        return;
      }
      if (o.type === "typing") {
        const typingRoom = String(o.room || "");
        if (!validroom(typingRoom) || !cansee(user, typingRoom) || ismuted(user)
            || (db.config.locked && !isstaff(user))
            || (typingRoom === "channel:announcements" && !isstaff(user))) return;
        if (Date.now() - me.typingAt < 1000) return;
        me.typingAt = Date.now();
        pushtoroom(typingRoom, { type: "typing", room: typingRoom, username: user.username });
        return;
      }
      if (o.type !== "msg") return;
      const room = String(o.room || "");
      const text = strfield(o.text, 2000);
      if (!text) return;
      if (!validroom(room)) return tell(me, "that room doesnt exist");
      if (!cansee(user, room)) return tell(me, "no access to that room");
      if (ismuted(user)) return tell(me, "you are muted");
      if (db.config.locked && !isstaff(user)) return tell(me, "chat is locked right now");
      if (room === "channel:announcements" && !isstaff(user)) return tell(me, "only mods can post in announcements");
      let replyTo;
      if (o.replyTo !== undefined) {
        if (!Number.isSafeInteger(o.replyTo) || o.replyTo <= 0
            || !db.messages.some((item) => item.id === o.replyTo && item.room === room))
          return tell(me, "message to reply to is unavailable in this room");
        replyTo = o.replyTo;
      }
      if (!bucketok(slow, user.username, 1000, 1)) return tell(me, "slow down");
      const violation = langscore(text);
      if (violation) return tell(me, "message blocked: " + violation);
      const spamViolation = spam.check(user.username, text);
      if (spamViolation) return tell(me, "message blocked: " + spamViolation);
      const msg = {
        id: nid(),
        room,
        fromuser: user.username,
        text: room.startsWith("channel:") ? text : enc(text),
        time: Date.now(),
        edited: 0,
        reactions: "{}",
      };
      if (replyTo) msg.replyTo = replyTo;
      db.messages.push(msg);
      if (db.messages.length > 20000) db.messages.splice(0, db.messages.length - 20000);
      save();
      pushtoroom(room, { type: "msg", msg: { ...msg, text, reply: replycard(msg), ...card(user), role: isstaff(user) ? user.role : "user" } });
    });
  });

  setInterval(() => {
    let musicExpired = false;
    for (const c of conns) {
      if (c.music && c.musicUntil <= Date.now()) {
        c.music = null;
        musicExpired = true;
      }
    }
    if (musicExpired) presencesend();
    for (const c of [...conns]) {
      if (!c.ws.isAlive) {
        conns.delete(c);
        try { c.ws.terminate(); } catch {}
        continue;
      }
      c.ws.isAlive = false;
      try { c.ws.ping(); } catch {}
    }
  }, 30000).unref();

  const capreqs = new Map();
  const capreds = new Map();

  app.post("/api/captcha/challenge", async (req, reply) => {
    if (!bucketok(capreqs, req.ip, 3600000, 20)) return bad(reply, 429, "too many captcha requests");
    const chall = await cap.createChallenge({ challengeCount: CAPCOUNT, challengeDifficulty: CAPDIFF });
    return { token: chall.token, challenge: chall.challenge, expires: chall.expires };
  });

  app.post("/api/captcha/redeem", async (req, reply) => {
    if (!bucketok(capreds, req.ip, 600000, 30)) return bad(reply, 429, "too many captcha attempts");
    return cap.redeemChallenge(req.body || {});
  });

  app.get("/api/meta", async () => ({ chans: CHANS, emojis: EMOJIS, cap: !TESTMODE }));

  app.post("/api/register", async (req, reply) => {
    if (!TESTMODE) {
      if (!bucketok(regs, req.ip, 3600000, 5)) return bad(reply, 429, "too many signups from this ip, come back later");
      if (!bucketok(logins, req.ip, 600000, 15)) return bad(reply, 429, "too many attempts, wait a bit");
    }
    if (!(await captchaok(req.body && req.body.captchatoken))) return bad(reply, 403, "captcha invalid, solve it again");
    if (db.config.regopen !== "on") return bad(reply, 403, "registration is closed right now");
    const name = validname(req.body && req.body.username);
    const pass = strfield(req.body && req.body.password, 100);
    if (!name) return bad(reply, 400, "username: 2-20 letters, numbers, underscores");
    if (pass.length < 4) return bad(reply, 400, "password too short, 4+ characters");
    if (getuser(name)) return bad(reply, 409, "that username is taken");
    const forceOwner = OWNERS.includes(name) || db.users.length === 0;
    const u = {
      username: name,
      passhash: await bcrypt.hash(pass, 10),
      avatar: "",
      role: forceOwner ? "owner" : "user",
      muteduntil: null,
      created: Date.now(),
    };
    db.users.push(u);
    const s = newsession(name);
    reply.setCookie("sid", s.sid, { path: "/", httpOnly: true, sameSite: "lax", secure: "auto", maxAge: 7 * DAY });
    save();
    return card(u);
  });

  app.post("/api/login", async (req, reply) => {
    if (!TESTMODE) {
      if (!bucketok(logins, req.ip, 600000, 15)) return bad(reply, 429, "too many attempts, wait a bit");
    }
    if (!(await captchaok(req.body && req.body.captchatoken))) return bad(reply, 403, "captcha invalid, solve it again");
    const name = strfield(req.body && req.body.username, 30).toLowerCase();
    const pass = strfield(req.body && req.body.password, 100);
    const u = getuser(name);
    if (!u || !(await bcrypt.compare(pass, u.passhash))) return bad(reply, 401, "wrong username or password");
    const s = newsession(name);
    reply.setCookie("sid", s.sid, { path: "/", httpOnly: true, sameSite: "lax", secure: "auto", maxAge: 7 * DAY });
    return card(u);
  });

  app.post("/api/logout", async (req, reply) => {
    const sid = req.cookies.sid;
    if (sid) {
      db.sessions = db.sessions.filter((s) => s.sid !== sid);
      for (const conn of conns) {
        if (conn.sid === sid) conn.ws.close(4001, "logged out");
      }
      save();
    }
    reply.clearCookie("sid", { path: "/", httpOnly: true, sameSite: "lax", secure: "auto" });
    return { ok: true };
  });

  app.get("/api/me", { preHandler: auth }, async (req) => {
    const u = req.user;
    return {
      ...card(u),
      role: isowner(u) ? "owner" : u.role,
      muteduntil: u.muteduntil ?? null,
      bio: u.bio || "",
    };
  });

  app.get("/api/profile/:username", { preHandler: auth }, async (req, reply) => {
    const name = validname(req.params.username);
    const user = name && getuser(name);
    if (!user) return bad(reply, 404, "user not found");
    const friendship = friendrow(req.user.username, user.username);
    const friendshipStatus = !friendship ? "none" : friendship.status === "accepted" ? "friend"
      : friendship.sender === req.user.username ? "outgoing" : "incoming";
    return { ...card(user), bio: user.bio || "", created: user.created || null, friendshipStatus };
  });

  app.post("/api/profile", { preHandler: auth }, async (req, reply) => {
    const { displayName, bio, nameFont, nameColor } = req.body || {};
    if (typeof displayName !== "string" || displayName.trim().length > 32 ||
        /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(displayName)) {
      return bad(reply, 400, "display name must be at most 32 characters on one line");
    }
    if (typeof bio !== "string" || bio.trim().length > 240 ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(bio)) {
      return bad(reply, 400, "bio must be at most 240 characters");
    }
    if (!["default", "serif", "mono", "rounded", "modern", "bold-italic", "script", "headline", "futuristic", "engraved"].includes(nameFont)) return bad(reply, 400, "invalid font");
    if (typeof nameColor !== "string" || !/^#[0-9a-f]{6}$/i.test(nameColor)) return bad(reply, 400, "invalid color");
    const display = displayName.trim();
    const about = bio.trim();
    const violation = langscore(display) || langscore(about);
    if (violation) return bad(reply, 400, "profile blocked: " + violation);
    Object.assign(req.user, { displayName: display, bio: about, nameFont, nameColor: nameColor.toLowerCase() });
    save();
    const user = card(req.user);
    pushall({ type: "profile", user: { username: user.username, displayName: user.displayName, nameFont: user.nameFont, nameColor: user.nameColor } });
    return { ...user, bio: about, created: req.user.created || null };
  });

  app.post("/api/avatar", { preHandler: auth }, async (req, reply) => {
    const av = strfield(req.body && req.body.avatar, 3500000);
    if (!av.startsWith("data:image/")) return bad(reply, 400, "not an image");
    req.user.avatar = av;
    save();
    return { ok: true };
  });

  app.post("/api/password", { preHandler: auth }, async (req, reply) => {
    const cur = strfield(req.body && req.body.current, 100);
    const nxt = strfield(req.body && req.body.new, 100);
    if (!(await bcrypt.compare(cur, req.user.passhash))) return bad(reply, 403, "current password is wrong");
    if (nxt.length < 4) return bad(reply, 400, "new password too short, 4+ characters");
    req.user.passhash = await bcrypt.hash(nxt, 10);
    const sid = req.cookies.sid;
    db.sessions = db.sessions.filter((s) => s.username !== req.user.username || s.sid === sid);
    save();
    return { ok: true };
  });

  app.get("/api/users", { preHandler: auth }, async (req) => {
    const q = strfield(req.query.q, 30).toLowerCase();
    const me = req.user.username;
    const list = db.users
      .filter((u) => u.username !== me && u.username.includes(q))
      .sort((a, b) => a.username.localeCompare(b.username))
      .slice(0, 15)
      .map((u) => {
        const f = friendrow(me, u.username);
        let status = "none";
        if (f && f.status === "accepted") status = "friend";
        else if (f && f.sender === me) status = "outgoing";
        else if (f) status = "incoming";
        return { ...card(u), status };
      });
    return { users: list };
  });

  function friendrow(a, b) {
    return db.friends.find(
      (f) => (f.sender === a && f.receiver === b) || (f.sender === b && f.receiver === a)
    );
  }

  app.get("/api/friends", { preHandler: auth }, async (req) => {
    const me = req.user.username;
    const accepted = [];
    const incoming = [];
    const outgoing = [];
    for (const f of db.friends) {
      if (f.sender !== me && f.receiver !== me) continue;
      const other = getuser(f.sender === me ? f.receiver : f.sender);
      if (!other) continue;
      if (f.status === "accepted") accepted.push(card(other));
      else if (f.receiver === me) incoming.push(card(other));
      else outgoing.push(card(other));
    }
    accepted.sort((a, b) => a.username.localeCompare(b.username));
    return { accepted, incoming, outgoing };
  });

  app.post("/api/friends/request", { preHandler: auth }, async (req, reply) => {
    const me = req.user.username;
    const name = validname(req.body && req.body.username);
    if (!name || name === me) return bad(reply, 400, "pick someone else");
    const other = getuser(name);
    if (!other) return bad(reply, 404, "no user called that");
    if (friendrow(me, name)) return bad(reply, 409, "already friends or pending");
    const pendingout = db.friends.filter((f) => f.sender === me && f.status === "pending").length;
    if (pendingout >= 30) return bad(reply, 429, "too many pending requests, wait for replies");
    db.friends.push({ id: nid(), sender: me, receiver: name, status: "pending" });
    save();
    tellnames([name], { type: "side" });
    return { ok: true };
  });

  app.post("/api/friends/respond", { preHandler: auth }, async (req, reply) => {
    const me = req.user.username;
    const name = validname(req.body && req.body.username);
    const yes = !!(req.body && req.body.accept);
    const f = name && db.friends.find((x) => x.sender === name && x.receiver === me && x.status === "pending");
    if (!f) return bad(reply, 404, "no request from that user");
    if (yes) {
      const countof = (n) =>
        db.friends.filter(
          (x) => x.status === "accepted" && (x.sender === n || x.receiver === n)
        ).length;
      if (countof(me) >= 50) return bad(reply, 409, "you hit the 50 friend cap");
      if (countof(name) >= 50) return bad(reply, 409, "they hit the 50 friend cap");
    }
    db.friends = db.friends.filter((x) => x.id !== f.id);
    if (yes) {
      db.friends.push({ id: nid(), sender: f.sender, receiver: f.receiver, status: "accepted" });
    }
    save();
    tellnames([me, name], { type: "side" });
    return { ok: true };
  });

  app.post("/api/friends/remove", { preHandler: auth }, async (req, reply) => {
    const me = req.user.username;
    const name = validname(req.body && req.body.username);
    if (!name) return bad(reply, 400, "who?");
    const before = db.friends.length;
    db.friends = db.friends.filter(
      (f) => !((f.sender === me && f.receiver === name) || (f.sender === name && f.receiver === me))
    );
    if (db.friends.length === before) return bad(reply, 404, "you arent friends");
    save();
    tellnames([me, name], { type: "side" });
    return { ok: true };
  });

  app.post("/api/groups", { preHandler: auth }, async (req, reply) => {
    const name = strfield(req.body && req.body.name, 30);
    if (!name) return bad(reply, 400, "give the group a name");
    if (langscore(name)) return bad(reply, 400, "that name isnt allowed here");
    if (db.groups.filter((g) => g.owner === req.user.username).length >= 20)
      return bad(reply, 409, "you own 20 groups already");
    const g = { id: nid(), name, owner: req.user.username };
    db.groups.push(g);
    db.members.push({ groupid: g.id, username: req.user.username });
    save();
    return g;
  });

  app.get("/api/groups", { preHandler: auth }, async (req) => {
    const mine = db.members.filter((m) => m.username === req.user.username).map((m) => m.groupid);
    return {
      groups: db.groups
        .filter((g) => mine.includes(g.id))
        .map((g) => ({ id: g.id, name: g.name, owner: g.owner, members: membercards(g) })),
    };
  });

  app.post("/api/groups/invite", { preHandler: auth }, async (req, reply) => {
    const g = db.groups.find((x) => x.id === Number(req.body && req.body.groupid));
    if (!g) return bad(reply, 404, "no such group");
    if (g.owner !== req.user.username) return bad(reply, 403, "group owner only");
    const name = validname(req.body && req.body.username);
    const other = name && getuser(name);
    if (!other) return bad(reply, 404, "no user called that");
    if (!arefriends(req.user.username, name)) return bad(reply, 403, "you can only invite friends");
    if (membernames(g).includes(name)) return bad(reply, 409, "already in the group");
    if (membernames(g).length >= 10) return bad(reply, 409, "group is full, 10 max");
    db.members.push({ groupid: g.id, username: name });
    save();
    tellnames([name], { type: "side" });
    return { ok: true };
  });

  app.post("/api/groups/kick", { preHandler: auth }, async (req, reply) => {
    const g = db.groups.find((x) => x.id === Number(req.body && req.body.groupid));
    if (!g) return bad(reply, 404, "no such group");
    if (g.owner !== req.user.username) return bad(reply, 403, "group owner only");
    const name = validname(req.body && req.body.username);
    if (!name || name === g.owner) return bad(reply, 400, "cant kick that person");
    const before = db.members.length;
    db.members = db.members.filter((m) => !(m.groupid === g.id && m.username === name));
    if (db.members.length === before) return bad(reply, 404, "they arent in the group");
    save();
    tellnames(membernames(g).concat([name, g.owner]), { type: "side" });
    return { ok: true };
  });

  app.post("/api/groups/leave", { preHandler: auth }, async (req, reply) => {
    const g = db.groups.find((x) => x.id === Number(req.body && req.body.groupid));
    if (!g) return bad(reply, 404, "no such group");
    const me = req.user.username;
    if (!membernames(g).includes(me)) return bad(reply, 404, "you arent in that group");
    const others = membernames(g).filter((n) => n !== me);
    db.members = db.members.filter((m) => !(m.groupid === g.id && m.username === me));
    let deleted = false;
    if (me === g.owner) {
      if (others.length) {
        g.owner = others[0];
      } else {
        db.groups = db.groups.filter((x) => x.id !== g.id);
        deleted = true;
      }
    }
    save();
    tellnames(others.concat([me]), { type: "side", deleted });
    return { ok: true, deleted };
  });

  app.get("/api/messages/:room", { preHandler: auth }, async (req, reply) => {
    const room = String(req.params.room || "");
    if (!validroom(room)) return bad(reply, 404, "no such room");
    if (!cansee(req.user, room)) return bad(reply, 403, "no access");
    const before = Number(req.query.before || 0);
    const out = [];
    for (let i = db.messages.length - 1; i >= 0 && out.length < 50; i--) {
      const m = db.messages[i];
      if (m.room === room && (!before || m.id < before)) out.push(m);
    }
    out.reverse();
    return {
      messages: out.map((m) => {
        const author = getuser(m.fromuser);
        let txt = m.text;
        let lost = false;
        if (m.room.startsWith("channel:")) {
          if (txt.startsWith("enc:")) {
            lost = true;
            txt = "";
          }
        } else {
          txt = dec(txt);
          lost = txt === null;
          if (lost) txt = "";
        }
        return { ...m, text: txt, lost, reply: replycard(m), ...card(author), role: author ? (isstaff(author) ? author.role : "user") : "user" };
      }),
    };
  });

  app.post("/api/react", { preHandler: auth }, async (req, reply) => {
    const id = Number(req.body && req.body.msgid);
    const emoji = strfield(req.body && req.body.emoji, 8);
    const m = db.messages.find((x) => x.id === id);
    if (!m) return bad(reply, 404, "message gone");
    if (!cansee(req.user, m.room)) return bad(reply, 403, "no access");
    if (!EMOJIS.includes(emoji)) return bad(reply, 400, "pick from the emoji list");
    let rx = {};
    try {
      rx = JSON.parse(m.reactions || "{}");
    } catch {}
    const list = rx[emoji] || [];
    const i = list.indexOf(req.user.username);
    if (i === -1) list.push(req.user.username);
    else list.splice(i, 1);
    if (list.length) rx[emoji] = list;
    else delete rx[emoji];
    m.reactions = JSON.stringify(rx);
    save();
    pushtoroom(m.room, { type: "react", id: m.id, room: m.room, reactions: m.reactions });
    return { ok: true };
  });

  app.post("/api/edit", { preHandler: auth }, async (req, reply) => {
    const id = Number(req.body && req.body.id);
    const text = strfield(req.body && req.body.text, 2000);
    const m = db.messages.find((x) => x.id === id);
    if (!m) return bad(reply, 404, "message gone");
    if (m.fromuser !== req.user.username) return bad(reply, 403, "not your message");
    if (!text) return bad(reply, 400, "say something");
    const violation = langscore(text);
    if (violation) return bad(reply, 400, "message blocked: " + violation);
    const spamViolation = spam.check(req.user.username, text);
    if (spamViolation) return bad(reply, 429, "message blocked: " + spamViolation);
    m.text = m.room.startsWith("channel:") ? text : enc(text);
    m.edited = 1;
    save();
    pushtoroom(m.room, { type: "edit", id: m.id, room: m.room, text });
    return { ok: true };
  });

  app.post("/api/delete", { preHandler: auth }, async (req, reply) => {
    const id = Number(req.body && req.body.id);
    const m = db.messages.find((x) => x.id === id);
    if (!m) return bad(reply, 404, "message gone");
    if (m.fromuser !== req.user.username && !isstaff(req.user)) return bad(reply, 403, "not yours");
    db.messages = db.messages.filter((x) => x.id !== id);
    save();
    pushtoroom(m.room, { type: "del", id: m.id, room: m.room });
    return { ok: true };
  });

  app.get("/api/mod/users", { preHandler: needmod }, async (req) => {
    const q = strfield(req.query.q, 30).toLowerCase();
    const list = db.users
      .filter((u) => u.username.includes(q))
      .sort((a, b) => a.username.localeCompare(b.username))
      .slice(0, 25)
      .map((u) => ({ username: u.username, role: u.role, muteduntil: u.muteduntil ?? null }));
    return { users: list };
  });

  app.post("/api/mod/mute", { preHandler: needmod }, async (req, reply) => {
    const name = validname(req.body && req.body.username);
    const dur = Number(req.body && req.body.duration);
    const u = name && getuser(name);
    if (!u) return bad(reply, 404, "no user called that");
    if (isstaff(u)) return bad(reply, 403, "cant mute staff");
    if (![600000, 3600000, 86400000, 0].includes(dur)) return bad(reply, 400, "bad duration");
    u.muteduntil = dur === 0 ? 0 : Date.now() + dur;
    save();
    tellnames([name], { type: "me", muteduntil: u.muteduntil });
    return { ok: true };
  });

  app.post("/api/mod/unmute", { preHandler: needmod }, async (req, reply) => {
    const name = validname(req.body && req.body.username);
    const u = name && getuser(name);
    if (!u) return bad(reply, 404, "no user called that");
    u.muteduntil = null;
    save();
    tellnames([name], { type: "me", muteduntil: null });
    return { ok: true };
  });

  app.post("/api/mod/delete-account", { preHandler: needmod }, async (req, reply) => {
    const name = validname(req.body && req.body.username);
    const u = name && getuser(name);
    if (!u) return bad(reply, 404, "no user called that");
    if (isowner(u)) return bad(reply, 403, "cant delete the owner");
    if (isstaff(u) && !isowner(req.user)) return bad(reply, 403, "only the owner deletes mods");
    if (u.username === req.user.username) return bad(reply, 400, "use logout instead");
    const affected = db.friends
      .filter((f) => f.sender === name || f.receiver === name)
      .map((f) => (f.sender === name ? f.receiver : f.sender));
    closeuser(name);
    db.users = db.users.filter((x) => x.username !== name);
    db.sessions = db.sessions.filter((x) => x.username !== name);
    db.friends = db.friends.filter((f) => f.sender !== name && f.receiver !== name);
    db.members = db.members.filter((m) => m.username !== name);
    for (const g of db.groups.filter((x) => x.owner === name)) {
      db.members = db.members.filter((mm) => mm.groupid !== g.id);
      db.groups = db.groups.filter((x) => x.id !== g.id);
    }
    db.messages = db.messages.filter((m) => m.fromuser !== name);
    save();
    tellnames(affected, { type: "side" });
    presencesend();
    return { ok: true };
  });

  app.post("/api/mod/wipe", { preHandler: needmod }, async (req, reply) => {
    const name = validname(req.body && req.body.username);
    const u = name && getuser(name);
    if (!u) return bad(reply, 404, "no user called that");
    const count = db.messages.filter((m) => m.fromuser === name).length;
    db.messages = db.messages.filter((m) => m.fromuser !== name);
    save();
    pushall({ type: "wipe", username: name });
    return { ok: true, count };
  });

  app.post("/api/mod/reg", { preHandler: needmod }, async (req) => {
    db.config.regopen = req.body && req.body.open ? "on" : "off";
    save();
    return { regopen: db.config.regopen === "on" };
  });

  app.post("/api/mod/lock", { preHandler: needmod }, async (req) => {
    db.config.locked = !!(req.body && req.body.locked);
    save();
    pushall({ type: "lock", locked: db.config.locked });
    return { locked: db.config.locked };
  });

  app.post("/api/mod/setrole", { preHandler: needmod }, async (req, reply) => {
    if (!isowner(req.user)) return bad(reply, 403, "owner only");
    const name = validname(req.body && req.body.username);
    const role = strfield(req.body && req.body.role, 10);
    const u = name && getuser(name);
    if (!u) return bad(reply, 404, "no user called that");
    if (!["user", "mod"].includes(role)) return bad(reply, 400, "role must be user or mod");
    if (u.username === req.user.username || OWNERS.includes(u.username)) return bad(reply, 400, "cant change that role");
    u.role = role;
    save();
    presencesend();
    tellnames([name], { type: "me", role: u.role });
    return { ok: true };
  });

  app.get("/api/config", async () => ({
    regopen: db.config.regopen === "on",
    locked: !!db.config.locked,
  }));

  await app.listen({ port: PORT, host: HOST });
  console.log(`chat api running on ${HOST}:${PORT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
