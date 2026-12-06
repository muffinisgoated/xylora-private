import crypto from "node:crypto";
import http from "node:http";

const MSTREAM = "http://127.0.0.1:18730/api/mstream";
const MAX_QUEUE = 150;
const INVITE_MS = 120_000;
const GRACE_MS = 25_000;
const MAX_PARTY = 16;
const OWNER = "mrmuffinpaws";

const str = (value, max) => (typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, max) : "");
const httpsUrl = (value) => {
  const text = str(value, 400);
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(text) ? text : "";
};

function cleanTrack(raw, by) {
  if (!raw || typeof raw !== "object") return null;
  const title = str(raw.title, 160);
  const artist = str(raw.artist, 160);
  if (!title || !artist) return null;
  const dur = Number(raw.dur);
  return {
    uid: crypto.randomBytes(6).toString("hex"),
    id: str(String(raw.id ?? ""), 32),
    title,
    artist,
    artistId: str(String(raw.artistId ?? ""), 32),
    album: str(raw.album, 160),
    cover: httpsUrl(raw.cover),
    coverXl: httpsUrl(raw.coverXl) || httpsUrl(raw.cover),
    dur: Number.isFinite(dur) && dur > 0 && dur < 4 * 3600 ? Math.round(dur) : 0,
    by,
    cands: null,
    failed: false,
  };
}

export function createListenParty({ log, secret, internalPort }) {
  const conns = new Map();      // lower name -> { name, send }
  const parties = new Map();    // id -> party
  const memberOf = new Map();   // lower name -> party id
  const invites = new Map();    // lower target -> Map(lower from -> { from, partyId, at })
  const graceTimers = new Map();
  const rates = new Map();
  let broadcastParty = null;
  let djConnection = null;
  const suspended = new Map();
  let presenceTimer = null;

  const key = (name) => String(name || "").toLowerCase();
  const displayName = (lower) => conns.get(lower)?.name || lower;

  function partyPos(p) {
    if (p.index < 0 || p.index >= p.queue.length) return 0;
    return p.paused ? p.pos : p.pos + (Date.now() - p.at) / 1000;
  }

  function publicParty(p, global = false) {
    return {
      id: p.id,
      host: displayName(p.host),
      members: global
        ? [...conns.entries()].filter(([, c]) => c.ready).map(([m]) => ({ name: displayName(m), online: true, host: m === p.host }))
        : [...p.members].map((m) => ({ name: displayName(m), online: conns.has(m), host: m === p.host })),
      queue: p.queue.map(publicTrack),
      index: p.index,
      paused: p.paused,
      pos: partyPos(p),
      rev: p.rev,
      global,
    };
  }

  function freeze(p) {
    p.pos = partyPos(p);
    p.at = Date.now();
  }

  function publicTrack(t) {
    if (!t) return null;
    const { cands, ...rest } = t;
    return { ...rest, cands: cands ? cands.map((c) => c.url) : null };
  }

  function invitesFor(lower) {
    const list = invites.get(lower);
    if (!list) return [];
    const now = Date.now();
    const out = [];
    for (const [from, inv] of list) {
      const p = parties.get(inv.partyId);
      if (now - inv.at > INVITE_MS || !p) { list.delete(from); continue; }
      const cur = p.queue[p.index];
      out.push({ from: inv.from, partyId: inv.partyId, size: p.members.size, track: cur ? { title: cur.title, artist: cur.artist, cover: cur.cover } : null });
    }
    if (!list.size) invites.delete(lower);
    return out;
  }

  function stateFor(lower) {
    const pid = memberOf.get(lower);
    const p = pid ? parties.get(pid) : null;
    return {
      type: "xylora-listen",
      op: "state",
      me: displayName(lower),
      now: Date.now(),
      online: [...conns.values()].filter((c) => c.ready).map((c) => c.name).sort((a, b) => a.localeCompare(b)),
      invites: invitesFor(lower),
      party: broadcastParty ? publicParty(broadcastParty, true) : p ? publicParty(p) : null,
    };
  }

  function sendTo(lower, payload) {
    const conn = conns.get(lower);
    // Clients on an old cached page never say hello and would hand these text frames to the game
    if (!conn || !conn.ready) return;
    try { conn.send(JSON.stringify(payload)); } catch {}
  }

  function sendState(lower, extra) {
    const state = stateFor(lower);
    sendTo(lower, extra ? { ...state, ...extra } : state);
  }

  function broadcast(p) {
    p.rev++;
    if (p === broadcastParty) {
      for (const lower of conns.keys()) sendState(lower);
      return;
    }
    for (const m of p.members) sendState(m);
  }

  function startBroadcast() {
    if (broadcastParty) return broadcastParty;
    for (const p of parties.values()) {
      suspended.set(p.id, p.paused);
      freeze(p);
      p.paused = true;
    }
    broadcastParty = {
      id: `all-${crypto.randomBytes(5).toString("hex")}`,
      host: OWNER, members: new Set(), queue: [], index: -1,
      paused: true, pos: 0, at: Date.now(), rev: 0,
    };
    parties.set(broadcastParty.id, broadcastParty);
    return broadcastParty;
  }

  function stopBroadcast() {
    if (!broadcastParty) return false;
    parties.delete(broadcastParty.id);
    broadcastParty = null;
    for (const [id, wasPaused] of suspended) {
      const p = parties.get(id);
      if (!p) continue;
      p.paused = wasPaused;
      p.at = Date.now();
    }
    suspended.clear();
    for (const lower of conns.keys()) sendState(lower, { globalStopped: true });
    return true;
  }

  function schedulePresence() {
    if (presenceTimer) return;
    presenceTimer = setTimeout(() => {
      presenceTimer = null;
      for (const lower of conns.keys()) sendState(lower);
    }, 1500);
    presenceTimer.unref?.();
  }

  function resolveCurrent(p) {
    const t = p.queue[p.index];
    if (!t || t.cands || t.resolving) return;
    t.resolving = true;
    const url = `${MSTREAM}?resolve=1&title=${encodeURIComponent(t.title)}&artist=${encodeURIComponent(t.artist)}`
      + `&full=${encodeURIComponent(`${t.title} ${t.artist}`)}`;
    fetch(url, { signal: AbortSignal.timeout(25_000) })
      .then((r) => {
        if (!r.ok) throw new Error(`Music resolver returned ${r.status}`);
        return r.json();
      })
      .catch((error) => {
        log.error({ err: error }, "Listening party music lookup failed");
        return { cands: [] };
      })
      .then((data) => {
        t.resolving = false;
        t.cands = Array.isArray(data?.cands) ? data.cands.filter((c) => c && typeof c.url === "string").slice(0, 6) : [];
        if (!t.cands.length) t.failed = true;
        if (!parties.has(p.id)) return;
        if (p.queue[p.index] === t) {
          // Start the clock once everyone can actually load the audio
          p.pos = 0;
          p.at = Date.now() + 1200;
          if (t.failed) {
            const listeners = p === broadcastParty ? conns.keys() : p.members;
            for (const listener of listeners) {
              sendTo(listener, { type: "xylora-listen", op: "toast", text: `No matching audio found for “${t.title}” by ${t.artist}.` });
            }
            advance(p, 1);
            return;
          }
        }
        broadcast(p);
      });
  }

  function setIndex(p, index) {
    p.index = index;
    p.pos = 0;
    p.at = Date.now();
    p.endedFor = null;
    if (index >= 0 && index < p.queue.length) {
      p.paused = false;
      resolveCurrent(p);
    }
  }

  function advance(p, dir) {
    const next = p.index + dir;
    if (next < 0) { setIndex(p, 0); broadcast(p); return; }
    if (next >= p.queue.length) {
      p.index = p.queue.length;
      p.paused = true;
      p.pos = 0;
      p.needFill = true;
      broadcast(p);
      p.needFill = false;
      return;
    }
    setIndex(p, next);
    broadcast(p);
  }

  function createParty(hostLower) {
    const p = {
      id: crypto.randomBytes(5).toString("hex"),
      host: hostLower,
      members: new Set([hostLower]),
      queue: [],
      index: -1,
      paused: true,
      pos: 0,
      at: Date.now(),
      rev: 0,
    };
    parties.set(p.id, p);
    memberOf.set(hostLower, p.id);
    return p;
  }

  function ensureParty(lower) {
    const pid = memberOf.get(lower);
    return (pid && parties.get(pid)) || createParty(lower);
  }

  function leaveParty(lower, silent) {
    const pid = memberOf.get(lower);
    if (!pid) return;
    memberOf.delete(lower);
    const p = parties.get(pid);
    if (!p) return;
    p.members.delete(lower);
    if (!p.members.size) {
      parties.delete(pid);
      for (const [target, list] of invites) {
        for (const [from, inv] of list) if (inv.partyId === pid) list.delete(from);
        if (!list.size) invites.delete(target);
      }
      return;
    }
    if (p.host === lower) p.host = [...p.members].find((m) => conns.has(m)) || [...p.members][0];
    for (const m of p.members) {
      sendTo(m, { type: "xylora-listen", op: "toast", text: `${displayName(lower)} left the party` });
    }
    broadcast(p);
    if (!silent) sendState(lower);
  }

  function joinParty(lower, pid) {
    const p = parties.get(pid);
    if (!p) return false;
    if (memberOf.get(lower) === pid) return true;
    if (p.members.size >= MAX_PARTY) return false;
    leaveParty(lower, true);
    p.members.add(lower);
    memberOf.set(lower, pid);
    for (const m of p.members) {
      if (m !== lower) sendTo(m, { type: "xylora-listen", op: "toast", text: `${displayName(lower)} joined the party` });
    }
    broadcast(p);
    return true;
  }

  function limited(lower) {
    const now = Date.now();
    const r = rates.get(lower) || { tokens: 30, at: now };
    r.tokens = Math.min(30, r.tokens + ((now - r.at) / 1000) * 8);
    r.at = now;
    rates.set(lower, r);
    if (r.tokens < 1) return true;
    r.tokens--;
    return false;
  }

  function handle(name, msg) {
    const lower = key(name);
    if (!conns.has(lower) || !msg || typeof msg !== "object" || limited(lower)) return;
    const op = str(msg.op, 16);
    if (!conns.get(lower).ready) {
      conns.get(lower).ready = true;
      schedulePresence();
    }
    const toast = (text) => sendTo(lower, { type: "xylora-listen", op: "toast", text });
    const pid = memberOf.get(lower);
    let p = pid ? parties.get(pid) : null;
    const dj = lower === OWNER && conns.get(lower)?.send === djConnection;
    if (broadcastParty) {
      if (!dj && !["hello", "ended", "failed"].includes(op)) {
        toast("The server-wide DJ is playing; your listening party will resume afterward.");
        return;
      }
      p = broadcastParty;
    } else if (msg.global === true && (!dj || !["play", "queue"].includes(op))) {
      toast("Only the owner can control the server-wide DJ.");
      return;
    }
    if (p === broadcastParty && broadcastParty && !["hello", "play", "queue", "fill", "skip", "prev",
        "ended", "failed", "pause", "resume", "seek", "jump", "remove"].includes(op)) {
      toast("Use /listen all stop to end the server-wide music.");
      return;
    }

    switch (op) {
      case "hello":
        sendState(lower);
        return;
      case "invite": {
        const target = key(str(msg.to, 16));
        if (!target || target === lower) return;
        if (!conns.has(target)) { toast(`${str(msg.to, 16)} is not online`); return; }
        if (!conns.get(target).ready) { toast(`${displayName(target)} needs to reload their game page first`); return; }
        const party = ensureParty(lower);
        if (party.members.has(target)) { toast(`${displayName(target)} is already in your party`); return; }
        if (!invites.has(target)) invites.set(target, new Map());
        const list = invites.get(target);
        if (list.size >= 10 && !list.has(lower)) { toast(`${displayName(target)} has too many invites right now`); return; }
        list.set(lower, { from: displayName(lower), partyId: party.id, at: Date.now() });
        const cur = party.queue[party.index];
        sendTo(target, {
          type: "xylora-listen", op: "invite", from: displayName(lower), partyId: party.id,
          track: cur ? { title: cur.title, artist: cur.artist, cover: cur.cover } : null,
        });
        sendState(target);
        toast(`Invite sent to ${displayName(target)}`);
        broadcast(party);
        return;
      }
      case "accept": {
        const list = invites.get(lower);
        const inv = [...(list?.values() || [])].find((i) => i.partyId === str(msg.partyId, 20));
        if (!inv || Date.now() - inv.at > INVITE_MS || !parties.has(inv.partyId)) {
          toast("That invite expired");
          sendState(lower);
          return;
        }
        list.delete(key(inv.from));
        if (!joinParty(lower, inv.partyId)) { toast("That party is full"); sendState(lower); }
        return;
      }
      case "decline": {
        const list = invites.get(lower);
        const pidWanted = str(msg.partyId, 20);
        if (list) for (const [from, inv] of list) {
          if (inv.partyId === pidWanted) {
            list.delete(from);
            sendTo(from, { type: "xylora-listen", op: "toast", text: `${displayName(lower)} declined your invite` });
          }
        }
        sendState(lower);
        return;
      }
      case "leave":
        leaveParty(lower);
        return;
      case "play":
      case "queue": {
        const track = cleanTrack(msg.track, displayName(lower));
        if (!track) return;
        const party = msg.global === true && dj ? startBroadcast()
          : p === broadcastParty && broadcastParty ? p : ensureParty(lower);
        if (party.queue.length >= MAX_QUEUE) {
          const drop = Math.min(party.index, party.queue.length - MAX_QUEUE + 1);
          if (drop > 0) { party.queue.splice(0, drop); party.index -= drop; }
          if (party.queue.length >= MAX_QUEUE) { toast("The queue is full"); return; }
        }
        const idle = party.index < 0 || party.index >= party.queue.length;
        // like Spotify: a new song starts a new autoplay radio, and queued songs go before autoplay
        if (!idle) party.queue = party.queue.filter((q, i) => i <= party.index || q.by !== "Radio" || op === "queue");
        if (op === "play" && !idle) {
          party.queue.splice(party.index + 1, 0, track);
          setIndex(party, party.index + 1);
        } else if (op === "queue" && !idle) {
          let at = party.index + 1;
          while (at < party.queue.length && party.queue[at].by !== "Radio") at++;
          party.queue.splice(at, 0, track);
          toast(`Added “${track.title}” to the queue`);
        } else {
          party.queue.push(track);
          if (idle) setIndex(party, party.queue.length - 1);
          else if (op === "queue") toast(`Added “${track.title}” to the queue`);
        }
        broadcast(party);
        return;
      }
      case "fill": {
        if (!p || !Array.isArray(msg.tracks)) return;
        if (msg.seed) {
          const seed = [...p.queue].reverse().find((q) => q.by !== "Radio");
          if (seed && seed.uid !== msg.seed) return;
        }
        const idle = p.index >= p.queue.length;
        let added = 0;
        for (const raw of msg.tracks.slice(0, 15)) {
          const t = cleanTrack(raw, "Radio");
          if (!t || p.queue.length >= MAX_QUEUE) continue;
          if (p.queue.slice(-40).some((q) => q.title.toLowerCase() === t.title.toLowerCase() && q.artist === t.artist)) continue;
          p.queue.push(t);
          added++;
        }
        if (added && idle) setIndex(p, p.index);
        if (added) broadcast(p);
        return;
      }
      case "skip":
        if (p && p.index < p.queue.length) advance(p, 1);
        return;
      case "prev":
        if (!p || !p.queue.length) return;
        if (partyPos(p) > 4 && p.index < p.queue.length) { setIndex(p, p.index); broadcast(p); }
        else advance(p, -1);
        return;
      case "ended": {
        if (!p) return;
        const cur = p.queue[p.index];
        if (!cur || cur.uid !== str(msg.uid, 16) || p.endedFor === cur.uid) return;
        if (partyPos(p) < 5) return;
        p.endedFor = cur.uid;
        advance(p, 1);
        return;
      }
      case "failed": {
        if (!p) return;
        const cur = p.queue[p.index];
        if (!cur || cur.uid !== str(msg.uid, 16) || p.endedFor === cur.uid) return;
        p.failVotes ??= new Map();
        const votes = p.failVotes.get(cur.uid) || new Set();
        votes.add(lower);
        p.failVotes.set(cur.uid, votes);
        const online = p === broadcastParty
          ? [...conns.values()].filter((c) => c.ready).length
          : [...p.members].filter((m) => conns.has(m)).length;
        if (votes.size * 2 >= online) {
          p.endedFor = cur.uid;
          for (const m of p.members) sendTo(m, { type: "xylora-listen", op: "toast", text: `Couldn't play “${cur.title}”, skipping` });
          advance(p, 1);
        }
        return;
      }
      case "pause":
      case "resume":
        if (!p || p.index < 0 || p.index >= p.queue.length) return;
        if ((op === "pause") === p.paused) { sendState(lower); return; }
        freeze(p);
        p.paused = op === "pause";
        broadcast(p);
        return;
      case "seek": {
        if (!p || p.index < 0 || p.index >= p.queue.length) return;
        const t = Number(msg.t);
        if (!Number.isFinite(t)) return;
        const cur = p.queue[p.index];
        p.pos = Math.max(0, Math.min(t, cur.dur ? cur.dur - 1 : t));
        p.at = Date.now();
        broadcast(p);
        return;
      }
      case "jump": {
        if (!p) return;
        const i = p.queue.findIndex((t) => t.uid === str(msg.uid, 16));
        if (i < 0) return;
        setIndex(p, i);
        broadcast(p);
        return;
      }
      case "remove": {
        if (!p) return;
        const i = p.queue.findIndex((t) => t.uid === str(msg.uid, 16));
        if (i < 0) return;
        p.queue.splice(i, 1);
        if (i < p.index) p.index--;
        else if (i === p.index) setIndex(p, p.index);
        broadcast(p);
        return;
      }
      case "kick": {
        if (!p || p.host !== lower) return;
        const target = key(str(msg.name, 16));
        if (!target || target === lower || !p.members.has(target)) return;
        sendTo(target, { type: "xylora-listen", op: "toast", text: `${displayName(lower)} removed you from the party` });
        leaveParty(target);
        return;
      }
      default:
    }
  }

  function register(name, send) {
    const lower = key(name);
    conns.set(lower, { name, send });
    const grace = graceTimers.get(lower);
    if (grace) { clearTimeout(grace); graceTimers.delete(lower); }
    const pid = memberOf.get(lower);
    if (pid && parties.has(pid)) broadcast(parties.get(pid));
    schedulePresence();
    return () => {
      if (conns.get(lower)?.send !== send) return;
      conns.delete(lower);
      if (lower === OWNER && djConnection === send) djConnection = null;
      rates.delete(lower);
      schedulePresence();
      if (!memberOf.has(lower)) return;
      const p = parties.get(memberOf.get(lower));
      if (p) broadcast(p);
      graceTimers.set(lower, setTimeout(() => {
        graceTimers.delete(lower);
        if (!conns.has(lower)) leaveParty(lower, true);
      }, GRACE_MS));
    };
  }

  function open(name, invite) {
    const lower = key(name);
    if (!conns.get(lower)?.ready) return { ok: false, error: "Reload the game page to use /listen." };
    sendState(lower, { open: true });
    if (invite) handle(name, { op: "invite", to: invite });
    return { ok: true };
  }

  function openDj(name) {
    const lower = key(name);
    if (lower !== OWNER || !conns.get(lower)?.ready) return { ok: false, error: "Owner must reload the game page first." };
    djConnection = conns.get(lower).send;
    sendTo(lower, { type: "xylora-listen", op: "dj" });
    return { ok: true };
  }

  const internal = http.createServer((req, res) => {
    const done = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const given = Buffer.from(String(req.headers["x-listen-key"] || ""));
    const want = Buffer.from(secret);
    if (req.method !== "POST" || req.url !== "/listen-open" || given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      done(403, { ok: false });
      return;
    }
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2048) req.destroy();
    });
    req.on("end", () => {
      let msg;
      try { msg = JSON.parse(body); } catch { done(400, { ok: false }); return; }
      const name = str(msg.name, 16);
      if (!name) { done(400, { ok: false }); return; }
      const action = str(msg.action, 20);
      if (action === "all" || action === "all-stop") {
        if (key(name) !== OWNER) { done(403, { ok: false }); return; }
        if (action === "all") { done(200, openDj(name)); return; }
        const stopped = stopBroadcast();
        const wasDj = djConnection && conns.get(OWNER)?.send === djConnection;
        if (!stopped && wasDj) sendTo(OWNER, { type: "xylora-listen", op: "dj-stop" });
        djConnection = null;
        done(200, stopped || wasDj ? { ok: true } : { ok: false, error: "No server-wide music is playing." });
        return;
      }
      done(200, open(name, str(msg.invite, 16)));
    });
  });
  const ticker = setInterval(() => {
    for (const p of parties.values()) {
      const cur = p.queue[p.index];
      if (!cur || p.paused || !cur.dur || !cur.cands || p.endedFor === cur.uid) continue;
      if (partyPos(p) > cur.dur + 5) { p.endedFor = cur.uid; advance(p, 1); }
    }
  }, 2000).unref();

  internal.on("error", (error) => log.error({ err: error }, "Listen party internal server failed"));
  internal.listen(internalPort, "127.0.0.1");

  return {
    register, handle,
    address: () => internal.address(),
    close: () => {
      clearInterval(ticker);
      if (presenceTimer) clearTimeout(presenceTimer);
      for (const timer of graceTimers.values()) clearTimeout(timer);
      internal.close();
    },
  };
}
