(function () {
  "use strict";

  // Built-in proximity voice chat. Audio is 16 kHz mu-law frames relayed over /api/voice.
  var STORE = "xylora.voice.v1";
  var RATE = 16000;
  var FRAME = 320;
  var FRAME_SECONDS = FRAME / RATE;
  var HINT_MS = 8000;
  var HINT_COOLDOWN_MS = 20000;
  var MIC_IDLE_MS = 8000;
  var BOOST = 1.6;
  var GATE_HOLD_MS = 450;
  var gateUntil = 0;

  var cfg = { volume: 0.8, listen: true, mode: "hold", device: "", muted: {}, hints: true, speakers: true, pvol: {}, deaf: false, gate: 34, ns: true, sounds: true, partyOnly: false };
  try {
    var saved = JSON.parse(localStorage.getItem(STORE) || "{}");
    for (var k in saved) if (k in cfg) cfg[k] = saved[k];
  } catch (e) { /* defaults */ }
  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
  }

  var MU_DECODE = new Float32Array(256);
  (function () {
    for (var i = 0; i < 256; i++) {
      var u = ~i & 255, sign = u & 128, exp = (u >> 4) & 7, mant = u & 15;
      var s = (((mant << 3) + 132) << exp) - 132;
      MU_DECODE[i] = (sign ? -s : s) / 32768;
    }
  })();
  function muEncode(sample) {
    var s = Math.max(-1, Math.min(1, sample)) * 32767 | 0;
    var sign = (s >> 8) & 128;
    if (sign) s = -s;
    if (s > 32635) s = 32635;
    s += 132;
    var exp = 7;
    for (var mask = 16384; (s & mask) === 0 && exp > 0; exp--, mask >>= 1) { /* find exponent */ }
    return ~(sign | (exp << 4) | ((s >> (exp + 3)) & 15)) & 255;
  }

  var ws = null, retry = 0, retryTimer = 0, closedForGood = false, token = "";
  var myId = 0, peers = {}, connected = false;
  var ctx = null, master = null, limiter = null;
  var stream = null, micSource = null, worklet = null, muteNode = null, micBusy = null, micTimer = 0;
  var vHeld = false, latched = false, testing = false, talking = false, micError = "";
  var micLevel = 0;
  var menuOpen = false, hintUntil = 0, lastHint = 0;
  var ui = null;

  function now() { return Date.now(); }
  function lockActive() { return !!document.pointerLockElement; }

  // ---------- audio output ----------
  function audio() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.gain.value = cfg.volume * BOOST;
      limiter = ctx.createDynamicsCompressor();
      master.connect(limiter);
      limiter.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume().catch(function () {});
    return ctx;
  }
  // Browsers only let audio start after a gesture, so build the context on the first click or key press
  ["pointerdown", "mousedown", "click", "keydown", "touchstart", "touchend"].forEach(function (type) {
    window.addEventListener(type, function () { if (token) audio(); }, true);
  });
  document.addEventListener("pointerlockchange", function () { if (token) audio(); });

  function play(peer, data, gain, pos) {
    var c = audio();
    if (!c || c.state !== "running") return;
    var buffer = c.createBuffer(1, FRAME, RATE);
    var out = buffer.getChannelData(0);
    var n = Math.min(FRAME, data.length);
    for (var i = 0; i < n; i++) out[i] = MU_DECODE[data[i]];
    if (!peer.gain) {
      peer.gain = c.createGain();
      // HRTF gives real front/back/left/right cues; the relay sends where the speaker is relative to you
      peer.panner = c.createPanner();
      peer.panner.panningModel = "HRTF";
      peer.panner.distanceModel = "linear";
      peer.panner.rolloffFactor = 0;
      peer.panner.refDistance = 1;
      peer.panner.maxDistance = 1000;
      peer.gain.connect(peer.panner);
      peer.panner.connect(master);
      if (pos) {
        peer.panner.positionX.value = pos[0];
        peer.panner.positionY.value = pos[1];
        peer.panner.positionZ.value = pos[2];
      }
    }
    peer.gain.gain.value = gain * peerVolume(peer);
    if (pos) {
      var pn = peer.panner, when = c.currentTime;
      pn.positionX.setTargetAtTime(pos[0], when, 0.04);
      pn.positionY.setTargetAtTime(pos[1], when, 0.04);
      pn.positionZ.setTargetAtTime(pos[2], when, 0.04);
    }
    var t = c.currentTime;
    if (!peer.next || peer.next < t + 0.01) peer.next = t + 0.12;
    if (peer.next - t > 0.8) peer.next = t + 0.12;
    var source = c.createBufferSource();
    source.buffer = buffer;
    source.connect(peer.gain);
    source.start(peer.next);
    peer.next += FRAME_SECONDS;
  }

  // ---------- network ----------
  function url() {
    return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/voice?v=3&token=" + encodeURIComponent(token);
  }
  function connect() {
    if (!token || closedForGood || (ws && ws.readyState <= 1)) return;
    var socket = new WebSocket(url());
    socket.binaryType = "arraybuffer";
    ws = socket;
    socket.onopen = function () { retry = 0; };
    socket.onmessage = function (event) {
      if (typeof event.data === "string") return control(event.data);
      var d = new Uint8Array(event.data);
      if (d.length < 7) return;
      var from = d[0] << 8 | d[1];
      var peer = peers[from];
      if (from === myId || !peer) return;
      var t = now();
      if (t - peer.last > 1500) peer.started = t;
      peer.last = t;
      if (!cfg.listen || cfg.deaf || cfg.muted[peer.name.toLowerCase()]) return;
      function sb(v) { return (v > 127 ? v - 256 : v) / 2.6; }
      // listener faces -z in Web Audio, so "forward" is negative z
      play(peer, d.subarray(6), d[2] / 255, [sb(d[3]), sb(d[4]), -sb(d[5])]);
    };
    socket.onclose = function (event) {
      if (ws !== socket) return;
      ws = null;
      connected = false;
      render();
      if (event.code === 1008) { closedForGood = true; return; }
      if (event.code === 4001) { closedForGood = true; micError = "Voice chat is open in another tab, so this one was disconnected."; render(); return; }
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connect, Math.min(15000, 1000 * Math.pow(2, retry++)));
    };
    socket.onerror = function () {};
  }
  function control(text) {
    var m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (m.t === "hello") {
      myId = m.id;
      peers = {};
      (m.peers || []).forEach(function (p) { peers[p.id] = { id: p.id, name: p.name, last: 0, started: 0 }; });
      connected = true;
      party = m.party || null;
      sendScope();
    } else if (m.t === "party" || m.t === "invite" || m.t === "toast" || m.t === "open") {
      return onPartyMessage(m);
    } else if (m.t === "join") {
      peers[m.id] = { id: m.id, name: m.name, last: 0, started: 0 };
    } else if (m.t === "leave") {
      if (peers[m.id] && peers[m.id].gain) peers[m.id].gain.disconnect();
      delete peers[m.id];
    }
    render();
  }

  // ---------- microphone ----------
  var WORKLET = "class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/" + RATE +
    ";this.p=0;this.a=0;this.n=0;this.o=new Float32Array(" + FRAME + ");this.k=0}" +
    "process(i){var c=i[0]&&i[0][0];if(!c)return true;for(var j=0;j<c.length;j++){this.a+=c[j];this.n++;this.p++;" +
    "if(this.p>=this.r){this.p-=this.r;this.o[this.k++]=this.a/this.n;this.a=0;this.n=0;" +
    "if(this.k===" + FRAME + "){this.port.postMessage(this.o.slice());this.k=0}}}return true}}" +
    "registerProcessor('xv-cap',P);";
  var workletLoaded = false;

  // True when a parent page embeds the game without allow="microphone", which no site setting can override
  function embeddedWithoutMic() {
    try {
      var policy = document.featurePolicy || document.permissionsPolicy;
      if (policy && policy.allowsFeature) return !policy.allowsFeature("microphone");
    } catch (e) { /* unknown */ }
    return false;
  }
  function openOwnTab() {
    var target = "https://xylora.org/apps/g26.html";
    try { if (/xylora\.org$/.test(location.hostname)) target = location.origin + "/apps/g26.html"; } catch (e) { /* ignore */ }
    window.open(target, "_blank", "noopener");
  }

  function wantMic() { return talking || testing || vHeld || latched; }

  function openMic() {
    clearTimeout(micTimer);
    if (stream) return Promise.resolve();
    if (micBusy) return micBusy;
    var c = audio();
    if (!c || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !c.audioWorklet) {
      micError = "This browser cannot use the microphone here.";
      return Promise.reject(new Error("unsupported"));
    }
    var constraints = { audio: { echoCancellation: true, noiseSuppression: cfg.ns !== false, autoGainControl: cfg.ns !== false, channelCount: 1 } };
    if (cfg.device) constraints.audio.deviceId = { ideal: cfg.device };
    micBusy = navigator.mediaDevices.getUserMedia(constraints).catch(function (error) {
      // A restrictive constraint set can fail on some devices; retry with the plain default microphone
      if (error && (error.name === "OverconstrainedError" || error.name === "NotReadableError" || error.name === "AbortError")) {
        return navigator.mediaDevices.getUserMedia({ audio: true });
      }
      throw error;
    }).then(function (s) {
      stream = s;
      micError = "";
      var p = workletLoaded ? Promise.resolve() : c.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })));
      return p.then(function () {
        workletLoaded = true;
        micSource = c.createMediaStreamSource(stream);
        worklet = new AudioWorkletNode(c, "xv-cap");
        muteNode = c.createGain();
        muteNode.gain.value = 0;
        worklet.port.onmessage = onFrame;
        micSource.connect(worklet);
        worklet.connect(muteNode);
        muteNode.connect(c.destination);
      });
    }).catch(function (error) {
      micError = error && error.name === "NotAllowedError"
        ? (embeddedWithoutMic()
          ? "This page address blocks the microphone. Open the game in its own tab to use voice chat."
          : "Microphone is blocked. Allow it from the lock icon in your browser's address bar, reload the page, then try again.")
        : error && error.name === "NotFoundError" ? "No microphone was found." : "The microphone could not be started.";
      closeMic();
      throw error;
    }).then(function () { micBusy = null; }, function (error) { micBusy = null; render(); throw error; });
    return micBusy;
  }
  function closeMic() {
    clearTimeout(micTimer);
    try { if (micSource) micSource.disconnect(); } catch (e) { /* ignore */ }
    try { if (worklet) { worklet.port.onmessage = null; worklet.disconnect(); } } catch (e) { /* ignore */ }
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = micSource = worklet = muteNode = null;
    micLevel = 0;
  }
  function onFrame(event) {
    var f = event.data, sum = 0;
    for (var i = 0; i < f.length; i++) sum += f[i] * f[i];
    micLevel = Math.max(Math.sqrt(sum / f.length), micLevel * 0.85);
    if (!talking || !ws || ws.readyState !== 1) return;
    // noise gate: skip silence so speaker echo and room hiss are not sent back out
    var level = Math.sqrt(sum / f.length), t = now();
    if (level > gateLevel()) gateUntil = t + GATE_HOLD_MS;
    else if (t > gateUntil) return;
    var out = new Uint8Array(f.length);
    for (var j = 0; j < f.length; j++) out[j] = muEncode(f[j]);
    ws.send(out);
  }

  var seq = 0;
  function refreshTalking() {
    var want = latched || vHeld;
    if (want === talking && (!want || stream)) { render(); return; }
    var mine = ++seq;
    if (want) {
      openMic().then(function () {
        if (mine !== seq) return;
        talking = latched || vHeld;
        render();
      }, function () {
        if (mine !== seq) return;
        latched = false;
        vHeld = false;
        talking = false;
        render();
        showToast(micError, false);
      });
    } else {
      talking = false;
      render();
    }
    scheduleMicRelease();
  }
  function scheduleMicRelease() {
    clearTimeout(micTimer);
    if (wantMic()) return;
    micTimer = setTimeout(function () { if (!wantMic()) { closeMic(); render(); } }, MIC_IDLE_MS);
  }

  // ---------- party + extras ----------
  var party = null, invites = [], tabName = "people", filterText = "";
  var nameCache = ["", ""];
  function myName() {
    if (nameCache[0] !== token) {
      nameCache[0] = token;
      try { nameCache[1] = JSON.parse(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).n || ""; } catch (e) { nameCache[1] = ""; }
    }
    return nameCache[1];
  }
  function sendCtl(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
  function sendScope() { sendCtl({ t: "scope", party: !!(cfg.partyOnly && party) }); }
  function inParty(name) {
    if (!party) return false;
    var k = String(name).toLowerCase();
    return party.members.some(function (m) { return m.name.toLowerCase() === k; });
  }
  function amLeader() { return !!party && party.leader.toLowerCase() === myName().toLowerCase(); }
  function peerVolume(peer) {
    var v = cfg.pvol[peer.name.toLowerCase()];
    return typeof v === "number" ? v : 1;
  }
  function gateLevel() { var g = Math.max(0, Math.min(100, cfg.gate)) / 100; return 0.0015 + g * g * 0.04; }
  function setDeaf(v) {
    cfg.deaf = !!v;
    persist();
    if (cfg.deaf) { latched = false; vHeld = false; refreshTalking(); }
    cue(cfg.deaf ? "off" : "on");
    render();
  }
  function cue(kind) {
    if (!cfg.sounds) return;
    var c = audio();
    if (!c || c.state !== "running") return;
    var notes = { on: [660, 880], off: [660, 440], join: [523, 784], invite: [880, 1175], leave: [523, 392] }[kind];
    if (!notes) return;
    notes.forEach(function (f, i) {
      var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.09;
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + 0.18);
    });
  }
  function onPartyMessage(m) {
    if (m.t === "party") {
      var was = !!party;
      party = m.party || null;
      if (!was && party && party.members.length > 1) cue("join");
      if (was && !party) cue("leave");
      sendScope();
    } else if (m.t === "invite") {
      invites = invites.filter(function (i) { return i.from.toLowerCase() !== String(m.from).toLowerCase(); });
      invites.push({ from: String(m.from), size: m.size || 1, at: now() });
      cue("invite");
    } else if (m.t === "toast") {
      showToast(m.text, m.good);
    } else if (m.t === "open") {
      openMenu(m.tab || "");
    }
    render();
  }
  function answerInvite(from, accept) {
    invites = invites.filter(function (i) { return i.from !== from; });
    sendCtl({ t: accept ? "accept" : "decline", from: from });
    render();
  }

  // ---------- heads ----------
  var heads = {};
  function headUrl(name) {
    var key = String(name);
    if (heads[key]) return heads[key];
    heads[key] = new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement("canvas");
          c.width = c.height = 64;
          var g = c.getContext("2d");
          g.imageSmoothingEnabled = false;
          g.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
          g.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
          resolve(c.toDataURL());
        } catch (e) { resolve(""); }
      };
      img.onerror = function () { resolve(""); };
      img.src = "/mcskin-of/" + encodeURIComponent(key);
    });
    heads[key].then(function (url) { if (!url) setTimeout(function () { delete heads[key]; }, 60000); });
    return heads[key];
  }
  function head(name, cls) {
    var el = h("span", { class: "xv-head" + (cls ? " " + cls : ""), "aria-hidden": "true" });
    headUrl(name).then(function (url) { if (url) { el.style.backgroundImage = "url(" + url + ")"; el.classList.add("ok"); } });
    return el;
  }

  // ---------- keys ----------
  function inside(node) { return ui && (ui.root.contains(node) || ui.aside.contains(node)); }
  window.addEventListener("keydown", function (e) {
    if (!ui || e.isComposing) return;
    if (menuOpen) {
      if (e.code === "Escape" || (e.code === "KeyQ" && e.altKey)) { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); return; }
      if (e.code === "Tab") { trapTab(e); return; }
      if (!inside(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    if (!token) return;
    if (e.altKey && !e.shiftKey && (e.code === "KeyY" || e.code === "KeyN") && invites.length) {
      e.preventDefault(); e.stopImmediatePropagation();
      answerInvite(invites[invites.length - 1].from, e.code === "KeyY");
      return;
    }
    if (e.code === "KeyQ" && e.altKey && !e.shiftKey) {
      e.preventDefault(); e.stopImmediatePropagation(); openMenu(); return;
    }
    if (e.code === "KeyM" && e.altKey && !e.shiftKey) {
      e.preventDefault(); e.stopImmediatePropagation(); setDeaf(!cfg.deaf); return;
    }
    if (e.code === "KeyV" && !e.altKey && lockActive()) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (cfg.deaf) setDeaf(false);
      if (cfg.mode === "toggle") latched = !latched; else vHeld = true;
      if (cfg.mode === "toggle") cue(latched ? "on" : "off");
      refreshTalking();
    }
  }, true);
  window.addEventListener("keyup", function (e) {
    if (e.code === "KeyV" && vHeld) {
      e.preventDefault(); e.stopImmediatePropagation();
      vHeld = false;
      refreshTalking();
    }
  }, true);
  window.addEventListener("blur", function () { if (vHeld) { vHeld = false; refreshTalking(); } });

  // ---------- interface ----------
  var G = "#8fd4b0";
  var CSS =
    ".xv-root,.xv-aside{--g:" + G + ";--live:#5ef08f;--bad:#ff6b6b;font:14px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#eafff3}" +
    ".xv-root *,.xv-aside *{box-sizing:border-box}" +
    ".xv-root{position:fixed;right:calc(50% + var(--xv-hb,546px) / 2 + 8px);bottom:8px;z-index:2147482000}" +
    ".xv-bar{display:flex;align-items:center;gap:4px;padding:4px;border-radius:16px;background:linear-gradient(135deg,rgba(40,92,68,.55),rgba(10,28,19,.72));border:1px solid rgba(143,212,176,.35);box-shadow:0 10px 28px rgba(0,0,0,.45),inset 0 1px rgba(200,255,225,.14);backdrop-filter:blur(12px) saturate(1.3);-webkit-backdrop-filter:blur(12px) saturate(1.3)}" +
    ".xv-ib{position:relative;display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:12px;background:transparent;color:#d9f6e6;cursor:pointer;transition:background .18s,color .18s,transform .18s cubic-bezier(.2,1.4,.4,1),box-shadow .18s}" +
    ".xv-ib:hover{background:rgba(143,212,176,.18);color:#fff;transform:translateY(-1px)}" +
    ".xv-ib:active{transform:scale(.9)}" +
    ".xv-ib svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
    ".xv-ib .xv-slash{display:none;stroke:var(--bad);stroke-width:2.6}" +
    ".xv-ib[data-off=true] .xv-slash{display:block}.xv-ib[data-off=true]{color:#ffc2c2}" +
    ".xv-mic[data-state=live]{color:#062012;background:radial-gradient(circle at 35% 30%,#b8ffd2,#5ef08f 60%,#33b866);box-shadow:0 0 0 calc(var(--lvl,0) * 7px) rgba(94,240,143,.32),0 0 16px rgba(94,240,143,.55)}" +
    ".xv-mic[data-hearing=true]:not([data-state=live])::after{content:'';position:absolute;inset:3px;border-radius:10px;border:2px solid var(--live);animation:xv-blink 1s ease-in-out infinite}" +
    "@keyframes xv-blink{50%{opacity:.25}}" +
    ".xv-sep{width:1px;height:24px;background:rgba(143,212,176,.25);margin:0 2px}" +
    ".xv-badge{position:absolute;top:2px;right:2px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--g);color:#062012;font-size:10px;font-weight:800;display:grid;place-items:center}" +
    ".xv-badge[hidden]{display:none}" +
    ".xv-aside{position:fixed;left:calc(50% + var(--xv-hb,546px) / 2 + 8px);bottom:8px;z-index:2147482000;display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:calc(50% - var(--xv-hb,546px) / 2 - 16px)}" +
    ".xv-root[hidden],.xv-aside[hidden],.xv-aside [hidden],.xv-menu[hidden]{display:none!important}" +
    ".xv-glass{background:linear-gradient(135deg,rgba(40,92,68,.6),rgba(10,28,19,.78));border:1px solid rgba(143,212,176,.35);box-shadow:0 8px 22px rgba(0,0,0,.4),inset 0 1px rgba(200,255,225,.12);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}" +
    ".xv-head{display:inline-block;flex:none;width:28px;height:28px;border-radius:7px;background:rgba(143,212,176,.18) center/cover no-repeat;image-rendering:pixelated;box-shadow:0 0 0 2px rgba(0,0,0,.25);transition:box-shadow .2s,transform .2s}" +
    ".xv-head:not(.ok){background-image:linear-gradient(110deg,rgba(143,212,176,.12) 30%,rgba(143,212,176,.32) 50%,rgba(143,212,176,.12) 70%);background-size:250% 100%;animation:xv-shim 1.2s linear infinite}" +
    "@keyframes xv-shim{to{background-position:-150% 0}}" +
    ".xv-head.talk{box-shadow:0 0 0 2px var(--live),0 0 12px rgba(94,240,143,.7);transform:scale(1.06)}" +
    ".xv-head.off{filter:grayscale(1) brightness(.6)}" +
    ".xv-strip{display:flex;align-items:center;gap:8px;padding:6px 10px 6px 8px;border-radius:14px;animation:xv-in .3s ease-out both}" +
    ".xv-strip b{font-size:10px;letter-spacing:.12em;color:var(--g);text-transform:uppercase;writing-mode:vertical-rl;transform:rotate(180deg)}" +
    ".xv-strip .xv-heads{display:flex;gap:6px}" +
    ".xv-who{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}" +
    ".xv-chip{display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 4px;border-radius:999px;width:fit-content;animation:xv-in .25s ease-out both}" +
    ".xv-chip .xv-head{width:24px;height:24px;border-radius:50%}" +
    ".xv-chip.party{border-color:rgba(94,240,143,.6)}" +
    ".xv-chip small{color:var(--g);font-weight:700;font-size:10px;letter-spacing:.06em}" +
    ".xv-eq{display:inline-flex;align-items:flex-end;gap:2px;height:12px}.xv-eq i{width:3px;border-radius:2px;background:var(--live);animation:xv-eq .7s ease-in-out infinite alternate}" +
    ".xv-eq i:nth-child(2){animation-delay:-.25s}.xv-eq i:nth-child(3){animation-delay:-.5s}" +
    "@keyframes xv-eq{from{height:25%}to{height:100%}}" +
    "@keyframes xv-in{from{opacity:0;transform:translateY(8px) scale(.96)}to{opacity:1;transform:none}}" +
    ".xv-tip,.xv-toast{padding:9px 13px;border-radius:12px;max-width:100%;animation:xv-in .25s ease-out both}" +
    ".xv-toast.bad{background:linear-gradient(135deg,rgba(110,30,40,.75),rgba(40,10,16,.85));border-color:rgba(255,138,138,.6)}" +
    ".xv-toast .xv-btn{margin-top:6px}" +
    ".xv-inv{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:14px;animation:xv-in .3s ease-out both;border-color:rgba(94,240,143,.6)}" +
    ".xv-inv .xv-head{width:34px;height:34px}" +
    ".xv-inv div{display:flex;flex-direction:column}.xv-inv small{color:#b7dcc8}" +
    ".xv-inv kbd{font:inherit;font-size:11px;padding:0 4px;border-radius:4px;background:rgba(143,212,176,.2)}" +
    ".xv-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:1px solid rgba(143,212,176,.35);border-radius:10px;background:rgba(143,212,176,.12);color:#eafff3;font:inherit;font-weight:600;cursor:pointer;transition:background .18s,transform .18s,border-color .18s}" +
    ".xv-btn:hover{background:rgba(143,212,176,.24);border-color:rgba(143,212,176,.6)}" +
    ".xv-btn:active{transform:scale(.95)}" +
    ".xv-btn.pri{background:var(--g);border-color:var(--g);color:#062012}.xv-btn.pri:hover{background:#a7e3c3}" +
    ".xv-btn.red{background:rgba(255,107,107,.16);border-color:rgba(255,107,107,.55);color:#ffd0d0}.xv-btn.red:hover{background:rgba(255,107,107,.3)}" +
    ".xv-btn.sm{height:28px;padding:0 9px;font-size:12px}" +
    ".xv-btn svg,.xv-mini svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}" +
    ".xv-root :focus-visible,.xv-aside :focus-visible{outline:2px solid #fff;outline-offset:2px}" +
    ".xv-menu{position:fixed;inset:0;z-index:2147482001;background:rgba(2,12,7,.35);animation:xv-fade .2s ease-out both}" +
    "@keyframes xv-fade{from{opacity:0}}" +
    ".xv-panel{position:absolute;right:16px;top:50%;width:min(400px,calc(100vw - 32px));height:min(640px,calc(100vh - 32px));display:flex;flex-direction:column;transform:translateY(-50%);border-radius:22px;overflow:hidden;background:linear-gradient(160deg,rgba(30,70,50,.82),rgba(8,22,15,.92));border:1px solid rgba(143,212,176,.35);box-shadow:0 30px 80px rgba(0,0,0,.6),inset 0 1px rgba(200,255,225,.14);backdrop-filter:blur(18px) saturate(1.3);-webkit-backdrop-filter:blur(18px) saturate(1.3);animation:xv-slide .35s cubic-bezier(.2,1.2,.3,1) both}" +
    "@keyframes xv-slide{from{opacity:0;transform:translate(40px,-50%) scale(.97)}to{opacity:1;transform:translateY(-50%)}}" +
    ".xv-top{display:flex;align-items:center;gap:10px;padding:16px 16px 10px}" +
    ".xv-top h2{margin:0;font-size:19px;letter-spacing:-.02em;flex:1}" +
    ".xv-conn{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#b7dcc8}.xv-conn i{width:8px;height:8px;border-radius:50%;background:#e8b04a;box-shadow:0 0 8px #e8b04a}.xv-conn.on i{background:var(--live);box-shadow:0 0 8px var(--live)}" +
    ".xv-x{width:32px;height:32px;border-radius:10px}" +
    ".xv-me{display:flex;align-items:center;gap:12px;margin:0 16px 12px;padding:12px;border-radius:16px;background:rgba(0,0,0,.22);border:1px solid rgba(143,212,176,.18)}" +
    ".xv-me .xv-head{width:42px;height:42px;border-radius:10px}" +
    ".xv-me .who{flex:1;min-width:0}.xv-me .who strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.xv-me .who small{color:#b7dcc8}" +
    ".xv-lvl{position:relative;height:6px;margin-top:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}.xv-lvl i{position:absolute;inset:0 auto 0 0;width:0;border-radius:3px;background:linear-gradient(90deg,#5ef08f,#c6ff8a);transition:width .08s}.xv-lvl b{position:absolute;top:-2px;bottom:-2px;width:2px;background:#fff;opacity:.7}" +
    ".xv-me .xv-ib{width:38px;height:38px;background:rgba(143,212,176,.12)}" +
    ".xv-tabs{position:relative;display:flex;margin:0 16px;padding:4px;border-radius:12px;background:rgba(0,0,0,.25)}" +
    ".xv-tabs button{position:relative;z-index:1;flex:1;height:32px;border:0;background:none;color:#b7dcc8;font:inherit;font-weight:600;cursor:pointer;transition:color .2s}.xv-tabs button.on{color:#062012}" +
    ".xv-tabs button span{display:inline-block;min-width:18px;margin-left:4px;padding:0 5px;border-radius:9px;background:rgba(143,212,176,.25);font-size:11px}.xv-tabs button.on span{background:rgba(6,32,18,.2)}" +
    ".xv-ind{position:absolute;top:4px;bottom:4px;left:4px;border-radius:9px;background:var(--g);box-shadow:0 2px 10px rgba(143,212,176,.4);transition:transform .3s cubic-bezier(.2,1.2,.3,1),width .3s}" +
    ".xv-body{flex:1;overflow:auto;padding:12px 16px 16px;scrollbar-width:thin;scrollbar-color:rgba(143,212,176,.4) transparent}" +
    ".xv-view{display:none;animation:xv-in .25s ease-out both}.xv-view.on{display:block}" +
    ".xv-search{width:100%;height:36px;margin-bottom:10px;padding:0 12px;border-radius:10px;border:1px solid rgba(143,212,176,.3);background:rgba(0,0,0,.25);color:#fff;font:inherit;outline:0}.xv-search:focus{border-color:var(--g)}" +
    ".xv-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}" +
    ".xv-p{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid transparent;transition:background .2s,border-color .2s}" +
    ".xv-p:hover{background:rgba(143,212,176,.1);border-color:rgba(143,212,176,.2)}" +
    ".xv-p .xv-head{width:34px;height:34px}" +
    ".xv-p .info{flex:1;min-width:0}.xv-p .info strong{display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.xv-p .info small{color:#9cc4af;font-size:12px}" +
    ".xv-p.talk .info small{color:var(--live)}" +
    ".xv-p .vol{display:flex;align-items:center;gap:6px;margin-top:4px}.xv-p .vol output{width:34px;font-size:11px;color:#b7dcc8;text-align:right}" +
    ".xv-mini{display:grid;place-items:center;width:30px;height:30px;flex:none;padding:0;border:1px solid rgba(143,212,176,.25);border-radius:9px;background:rgba(143,212,176,.08);color:#d9f6e6;cursor:pointer;transition:background .18s,transform .18s}" +
    ".xv-mini:hover{background:rgba(143,212,176,.25)}.xv-mini:active{transform:scale(.9)}" +
    ".xv-mini.on{background:rgba(255,107,107,.2);border-color:rgba(255,107,107,.5);color:#ffb3b3}" +
    ".xv-crown{color:#ffd35c;font-size:12px}" +
    ".xv-panel input[type=range]{-webkit-appearance:none;appearance:none;flex:1;width:100%;height:4px;border-radius:2px;background:linear-gradient(90deg,var(--g) 0 var(--p,50%),rgba(255,255,255,.15) var(--p,50%));outline:0;cursor:pointer}" +
    ".xv-panel input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 0 0 3px rgba(143,212,176,.4)}" +
    ".xv-panel input[type=range]::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:#fff}" +
    ".xv-sec{margin:4px 0 16px}.xv-sec h3{margin:0 0 8px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--g)}" +
    ".xv-set{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);margin-bottom:6px}" +
    ".xv-set.col{flex-direction:column;align-items:stretch}.xv-set.col input[type=range]{flex:none;margin:6px 0 4px}.xv-set .lbl{display:flex;justify-content:space-between;color:#d9f6e6}.xv-set .lbl small{color:#9cc4af}" +
    ".xv-set select{height:32px;max-width:200px;border-radius:9px;border:1px solid rgba(143,212,176,.3);background:#0d2219;color:#fff;font:inherit;padding:0 8px}" +
    ".xv-sw{position:relative;width:40px;height:22px;flex:none;-webkit-appearance:none;appearance:none;border-radius:11px;background:rgba(255,255,255,.18);cursor:pointer;transition:background .2s;margin:0}" +
    ".xv-sw::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .25s cubic-bezier(.2,1.4,.4,1)}" +
    ".xv-sw:checked{background:var(--g)}.xv-sw:checked::after{transform:translateX(18px)}" +
    ".xv-empty{padding:22px 12px;text-align:center;color:#9cc4af}.xv-empty svg{display:block;width:34px;height:34px;margin:0 auto 8px;fill:none;stroke:var(--g);stroke-width:1.6;opacity:.7}" +
    ".xv-hero{padding:14px;border-radius:16px;margin-bottom:12px;background:linear-gradient(135deg,rgba(94,240,143,.16),rgba(143,212,176,.05));border:1px solid rgba(143,212,176,.3)}" +
    ".xv-hero h4{margin:0 0 2px;font-size:16px}.xv-hero p{margin:0 0 10px;color:#b7dcc8;font-size:13px}" +
    ".xv-hero .xv-heads{display:flex;margin-bottom:10px}.xv-hero .xv-heads .xv-head{width:30px;height:30px;margin-right:-6px;border:2px solid #10281c}" +
    ".xv-row2{display:flex;gap:8px;flex-wrap:wrap}" +
    ".xv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
    "@media (prefers-reduced-motion:reduce){.xv-root *,.xv-aside *,.xv-panel,.xv-menu{animation:none!important;transition:none!important}}";

  var ICON_MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/><path class="xv-slash" d="M3 3l18 18"/></svg>';
  var ICON_HEAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="7" rx="1.5"/><rect x="17" y="14" width="4" height="7" rx="1.5"/><path class="xv-slash" d="M3 3l18 18"/></svg>';
  var ICON_PEOPLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/></svg>';
  var I_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var I_PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
  var I_MUTE = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l4 6M21 9l-4 6"/></svg>';
  var I_SPK = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>';
  var I_CROWN = '<svg viewBox="0 0 24 24"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>';
  var I_LEAVE = '<svg viewBox="0 0 24 24"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg>';

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    for (var key in attrs || {}) {
      if (key === "text") node.textContent = attrs[key];
      else if (key === "html") node.innerHTML = attrs[key];
      else node.setAttribute(key, attrs[key]);
    }
    (children || []).forEach(function (child) { if (child) node.appendChild(typeof child === "string" ? document.createTextNode(child) : child); });
    return node;
  }
  function range(min, max, step, value, onInput) {
    var r = h("input", { type: "range", min: String(min), max: String(max), step: String(step) });
    r.value = String(value);
    var paint = function () { r.style.setProperty("--p", (100 * (r.value - min) / (max - min)) + "%"); };
    r.__onInput = function () { paint(); onInput(Number(r.value)); };
    r.addEventListener("input", r.__onInput);
    paint();
    return r;
  }
  function toggle(value, onChange) {
    var input = h("input", { type: "checkbox", class: "xv-sw" });
    input.checked = !!value;
    input.addEventListener("change", function () { onChange(input.checked); });
    return input;
  }
  function setting(label, hint, control) {
    var lbl = h("label", { class: "lbl" }, [h("span", { text: label })]);
    var box = h("div", { class: "xv-set" }, [h("div", {}, [lbl, hint ? h("small", { style: "color:#9cc4af;display:block;font-size:12px", text: hint }) : null]), control]);
    return box;
  }
  function slider(label, control, out) {
    return h("div", { class: "xv-set col" }, [h("div", { class: "lbl" }, [h("span", { text: label }), out]), control]);
  }

  function build() {
    if (ui || !document.body) return;
    var style = h("style", { text: CSS });
    var root = h("div", { class: "xv-root", role: "region", "aria-label": "Voice chat" });
    var mic = h("button", { class: "xv-ib xv-mic", type: "button", html: ICON_MIC });
    var deaf = h("button", { class: "xv-ib xv-deaf", type: "button", html: ICON_HEAD, title: "Deafen (Alt+M)" });
    var badge = h("span", { class: "xv-badge", hidden: "" });
    var menuBtn = h("button", { class: "xv-ib", type: "button", html: ICON_PEOPLE + '<span class="xv-sr">Voice chat menu</span>', title: "Voice chat (Alt+Q or /vc)" }, [badge]);
    var bar = h("div", { class: "xv-bar" }, [mic, deaf, h("span", { class: "xv-sep" }), menuBtn]);
    var live = h("div", { class: "xv-sr", role: "status", "aria-live": "polite" });
    root.appendChild(style);
    root.appendChild(bar);
    root.appendChild(live);
    var aside = h("div", { class: "xv-aside" });
    var invBox = h("div", { style: "display:flex;flex-direction:column;gap:6px" });
    var toast = h("div", { class: "xv-toast xv-glass", role: "alert", hidden: "" });
    var tip = h("div", { class: "xv-tip xv-glass", hidden: "" });
    var strip = h("div", { class: "xv-strip xv-glass", hidden: "" }, [h("b", { text: "Party" }), h("div", { class: "xv-heads" })]);
    var who = h("ul", { class: "xv-who", "aria-label": "Players talking", hidden: "" });
    [invBox, toast, tip, strip, who].forEach(function (n) { aside.appendChild(n); });
    var menu = buildMenu();
    root.appendChild(menu.node);
    ["mousedown", "mouseup", "click", "wheel", "contextmenu", "pointerdown", "pointerup"].forEach(function (type) {
      root.addEventListener(type, function (e) { e.stopPropagation(); });
      aside.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    mic.addEventListener("click", function () { if (cfg.deaf) setDeaf(false); latched = !latched; cue(latched ? "on" : "off"); refreshTalking(); });
    deaf.addEventListener("click", function () { setDeaf(!cfg.deaf); });
    menuBtn.addEventListener("click", function () { openMenu(); });
    document.body.appendChild(root);
    document.body.appendChild(aside);
    // g26-auth.js swallows key/input events for registered shields so the game never sees typing
    root.__xyloraShouldShield = function () { return menuOpen; };
    root.__xyloraKeyHandler = function (e) {
      var target = e.composedPath ? e.composedPath()[0] : e.target;
      if (e.type === "keydown" && (e.key === "Escape" || (e.code === "KeyQ" && e.altKey))) { e.preventDefault(); closeMenu(); return; }
      if (e.type === "keydown" && e.key === "Tab") { trapTab(e); return; }
      if (e.type === "input" && target && target.__onInput) target.__onInput(e);
    };
    (window.__xyloraKeyShields = window.__xyloraKeyShields || []).push(root);
    ui = { aside: aside, root: root, mic: mic, deaf: deaf, badge: badge, tip: tip, who: who, live: live, toast: toast, strip: strip, invBox: invBox, menu: menu };
    render();
  }

  function buildMenu() {
    var conn = h("span", { class: "xv-conn" }, [h("i"), h("span", { text: "Connecting" })]);
    var x = h("button", { class: "xv-ib xv-x", type: "button", html: I_X.replace("<svg", '<svg aria-hidden="true"'), "aria-label": "Close" });
    x.addEventListener("click", closeMenu);
    var top = h("div", { class: "xv-top" }, [h("h2", { id: "xv-title", text: "Voice chat" }), conn, x]);
    var meHead = h("span", { class: "xv-head" });
    var meName = h("strong", { text: "You" });
    var meState = h("small");
    var lvlBar = h("i"), gateMark = h("b");
    var meMic = h("button", { class: "xv-ib xv-mic", type: "button", html: ICON_MIC, "aria-label": "Microphone" });
    var meDeaf = h("button", { class: "xv-ib xv-deaf", type: "button", html: ICON_HEAD, "aria-label": "Deafen" });
    meMic.addEventListener("click", function () { if (cfg.deaf) setDeaf(false); latched = !latched; cue(latched ? "on" : "off"); refreshTalking(); });
    meDeaf.addEventListener("click", function () { setDeaf(!cfg.deaf); });
    var me = h("div", { class: "xv-me" }, [meHead, h("div", { class: "who" }, [meName, meState, h("div", { class: "xv-lvl" }, [lvlBar, gateMark])]), meMic, meDeaf]);

    var ind = h("i", { class: "xv-ind" });
    var tabs = h("div", { class: "xv-tabs", role: "tablist" }, [ind]);
    var tabBtns = {};
    [["people", "People"], ["party", "Party"], ["settings", "Settings"]].forEach(function (t) {
      var b = h("button", { type: "button", role: "tab", "data-tab": t[0] }, [t[1], t[0] !== "settings" ? h("span", { text: "0" }) : null]);
      b.addEventListener("click", function () { setTab(t[0]); });
      tabBtns[t[0]] = b;
      tabs.appendChild(b);
    });

    // people
    var search = h("input", { class: "xv-search", type: "text", placeholder: "Search players in voice…", autocomplete: "off", spellcheck: "false" });
    search.__onInput = function () { filterText = search.value.trim().toLowerCase(); renderPeople(true); };
    search.addEventListener("input", search.__onInput);
    var peopleList = h("ul", { class: "xv-list", "aria-label": "Players in voice chat" });
    var people = h("div", { class: "xv-view" }, [search, peopleList]);

    // party
    var partyView = h("div", { class: "xv-view" });

    // settings
    var volOut = h("small", { text: Math.round(cfg.volume * 100) + "%" });
    var vol = range(0, 150, 5, Math.round(cfg.volume * 100), function (v) {
      cfg.volume = v / 100; volOut.textContent = v + "%";
      if (master) master.gain.value = cfg.volume * BOOST;
      persist();
    });
    var gateOut = h("small", { text: String(cfg.gate) });
    var gate = range(0, 100, 1, cfg.gate, function (v) { cfg.gate = v; gateOut.textContent = String(v); persist(); });
    var mode = h("select", {}, [h("option", { value: "hold", text: "Hold V" }), h("option", { value: "toggle", text: "Press V to toggle" })]);
    mode.value = cfg.mode;
    mode.addEventListener("change", function () { cfg.mode = mode.value; latched = false; vHeld = false; refreshTalking(); persist(); });
    var device = h("select", {}, [h("option", { value: "", text: "Default microphone" })]);
    device.addEventListener("change", function () {
      cfg.device = device.value;
      persist();
      if (stream) { closeMic(); if (wantMic() || testing) openMic().catch(function () {}).then(render); }
    });
    var testBtn = h("button", { class: "xv-btn", type: "button", text: "Test microphone" });
    testBtn.addEventListener("click", function () {
      testing = !testing;
      if (testing) openMic().then(function () { refreshDevices(device); render(); }, function () { testing = false; render(); });
      else scheduleMicRelease();
      render();
    });
    var ns = toggle(cfg.ns, function (v) { cfg.ns = v; persist(); if (stream) { closeMic(); if (wantMic()) openMic().catch(function () {}).then(render); } });
    var settings = h("div", { class: "xv-view" }, [
      h("div", { class: "xv-sec" }, [h("h3", { text: "Sound" }),
        setting("Hear other players", "", toggle(cfg.listen, function (v) { cfg.listen = v; persist(); })),
        slider("Voice volume", vol, volOut),
        setting("Sound effects", "Beeps for mic, invites and party", toggle(cfg.sounds, function (v) { cfg.sounds = v; persist(); })),
      ]),
      h("div", { class: "xv-sec" }, [h("h3", { text: "Microphone" }),
        setting("Talk key", "", mode),
        setting("Device", "", device),
        slider("Mic sensitivity", gate, gateOut),
        h("small", { style: "display:block;margin:-2px 4px 8px;color:#9cc4af;font-size:12px", text: "Higher means background noise is cut more. Watch the level bar at the top: the white line is the cutoff." }),
        setting("Noise suppression", "Cleans up fans, keyboards and echo", ns),
        h("div", { class: "xv-row2" }, [testBtn]),
      ]),
      h("div", { class: "xv-sec" }, [h("h3", { text: "On screen" }),
        setting("Show who is talking", "", toggle(cfg.speakers, function (v) { cfg.speakers = v; persist(); lastSpeakerKey = "~"; render(); })),
        setting("Voice tips", "Hint when someone talks and you're muted", toggle(cfg.hints, function (v) { cfg.hints = v; persist(); })),
      ]),
      h("small", { style: "display:block;color:#9cc4af;font-size:12px;line-height:1.6", text: "Shortcuts: V talk · Alt+M deafen · Alt+Q this menu · Alt+Y / Alt+N answer invites · /vc [player] invite" }),
    ]);

    var views = { people: people, party: partyView, settings: settings };
    var body = h("div", { class: "xv-body" }, [people, partyView, settings]);
    var panel = h("div", { class: "xv-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "xv-title" }, [top, me, tabs, body]);
    var node = h("div", { class: "xv-menu", hidden: "" }, [panel]);
    node.addEventListener("mousedown", function (e) { if (e.target === node) closeMenu(); });
    return { node: node, panel: panel, conn: conn, meHead: meHead, meName: meName, meState: meState, lvlBar: lvlBar, gateMark: gateMark, meMic: meMic, meDeaf: meDeaf,
      tabs: tabs, ind: ind, tabBtns: tabBtns, views: views, body: body, search: search, peopleList: peopleList, partyView: partyView, testBtn: testBtn, device: device };
  }

  function setTab(name) {
    tabName = name;
    var m = ui.menu;
    Object.keys(m.tabBtns).forEach(function (k) {
      var b = m.tabBtns[k], on = k === name;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      if (on) { m.ind.style.width = b.offsetWidth + "px"; m.ind.style.transform = "translateX(" + (b.offsetLeft - 4) + "px)"; }
      m.views[k].classList.toggle("on", on);
    });
    m.body.scrollTop = 0;
    renderPeople(true);
    renderParty(true);
  }

  function refreshDevices(select) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (devices) {
      var inputs = devices.filter(function (d) { return d.kind === "audioinput"; });
      select.textContent = "";
      select.appendChild(h("option", { value: "", text: "Default microphone" }));
      inputs.forEach(function (d, i) { select.appendChild(h("option", { value: d.deviceId, text: d.label || "Microphone " + (i + 1) })); });
      select.value = cfg.device;
    }).catch(function () {});
  }

  var lastFocus = null;
  function openMenu(tab) {
    if (!ui) return;
    if (menuOpen) { if (tab) setTab(tab); return; }
    menuOpen = true;
    lastFocus = document.activeElement;
    if (document.exitPointerLock) document.exitPointerLock();
    ui.menu.node.hidden = false;
    refreshDevices(ui.menu.device);
    var name = myName();
    if (name && ui.menu.meName.textContent !== name) {
      ui.menu.meName.textContent = name;
      var fresh = head(name);
      ui.menu.meHead.replaceWith(fresh);
      ui.menu.meHead = fresh;
    }
    render();
    requestAnimationFrame(function () { setTab(tab || (invites.length ? "party" : tabName)); });
  }
  function closeMenu() {
    if (!ui || !menuOpen) return;
    menuOpen = false;
    testing = false;
    ui.menu.node.hidden = true;
    scheduleMicRelease();
    render();
    try { if (document.activeElement && inside(document.activeElement)) document.activeElement.blur(); } catch (e) { /* ignore */ }
    try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (e) { /* ignore */ }
  }
  function trapTab(e) {
    var items = Array.prototype.filter.call(ui.menu.panel.querySelectorAll("input,select,button"), function (n) { return !n.disabled && n.offsetParent; });
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (!inside(active)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  var toastTimer = 0;
  function showToast(text, good) {
    if (!ui || !text) return;
    ui.toast.textContent = text;
    ui.toast.classList.toggle("bad", !good);
    if (!good && embeddedWithoutMic() && /microphone/i.test(text)) {
      var open = h("button", { type: "button", class: "xv-btn pri sm", text: "Open in new tab" });
      open.addEventListener("click", openOwnTab);
      ui.toast.appendChild(document.createElement("br"));
      ui.toast.appendChild(open);
    }
    ui.toast.hidden = false;
    ui.toast.style.animation = "none"; void ui.toast.offsetWidth; ui.toast.style.animation = "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast.hidden = true; }, good ? 4000 : 7000);
  }

  var lastSpeakerKey = "", announced = {};
  function speakingNow() {
    var t = now(), out = [];
    for (var id in peers) if (t - peers[id].last < 500) out.push(peers[id]);
    return out;
  }
  function isTalking(name) {
    var k = String(name).toLowerCase(), t = now();
    if (k === myName().toLowerCase()) return talking && micLevel > gateLevel();
    for (var id in peers) if (peers[id].name.toLowerCase() === k) return t - peers[id].last < 500;
    return false;
  }

  // People rows are kept between renders so sliders keep working while you drag them
  var rows = {};
  function personRow(name) {
    var key = name.toLowerCase();
    var hd = head(name);
    var nm = h("strong", { text: name });
    var sub = h("small");
    var out = h("output", { text: Math.round(peerVolume({ name: name }) * 100) + "%" });
    var vol = range(0, 200, 5, Math.round(peerVolume({ name: name }) * 100), function (v) {
      if (v === 100) delete cfg.pvol[key]; else cfg.pvol[key] = v / 100;
      out.textContent = v + "%";
      persist();
    });
    var muteBtn = h("button", { class: "xv-mini", type: "button" });
    muteBtn.addEventListener("click", function () {
      if (cfg.muted[key]) delete cfg.muted[key]; else cfg.muted[key] = true;
      persist(); renderPeople(true);
    });
    var inv = h("button", { class: "xv-mini", type: "button", html: I_PLUS, title: "Invite to voice party", "aria-label": "Invite " + name + " to voice party" });
    inv.addEventListener("click", function () { sendCtl({ t: "invite", to: name }); });
    var li = h("li", { class: "xv-p" }, [hd, h("div", { class: "info" }, [nm, sub, h("div", { class: "vol" }, [vol, out])]), inv, muteBtn]);
    return { li: li, hd: hd, nm: nm, sub: sub, mute: muteBtn, inv: inv, name: name };
  }
  function renderPeople(force) {
    if (!ui || !menuOpen) return;
    var m = ui.menu, list = Object.keys(peers).map(function (id) { return peers[id]; });
    list.sort(function (a, b) { return (inParty(b.name) - inParty(a.name)) || a.name.localeCompare(b.name); });
    m.tabBtns.people.querySelector("span").textContent = String(list.length);
    if (tabName !== "people" && !force) return;
    var seen = {};
    var shown = list.filter(function (p) { return !filterText || p.name.toLowerCase().indexOf(filterText) !== -1; });
    shown.forEach(function (p, i) {
      var key = p.name.toLowerCase();
      seen[key] = true;
      var r = rows[key] || (rows[key] = personRow(p.name));
      var talk = isTalking(p.name), muted = !!cfg.muted[key], mate = inParty(p.name);
      r.li.classList.toggle("talk", talk);
      r.hd.classList.toggle("talk", talk);
      r.sub.textContent = muted ? "Muted by you" : talk ? "Talking…" : mate ? "In your voice party" : "In voice chat";
      if (r.mute.dataset.m !== String(muted)) { r.mute.dataset.m = String(muted); r.mute.innerHTML = muted ? I_MUTE : I_SPK; }
      r.mute.classList.toggle("on", muted);
      r.mute.title = muted ? "Unmute " + p.name : "Mute " + p.name;
      r.mute.setAttribute("aria-label", r.mute.title);
      r.inv.hidden = mate;
      if (m.peopleList.children[i] !== r.li) m.peopleList.insertBefore(r.li, m.peopleList.children[i] || null);
    });
    Object.keys(rows).forEach(function (k) { if (!seen[k] && rows[k].li.parentNode) rows[k].li.remove(); });
    var empty = m.peopleList.querySelector(".xv-empty");
    if (!shown.length && !empty) {
      m.peopleList.appendChild(h("li", { class: "xv-empty", html: ICON_PEOPLE }, [filterText ? "No players match that search." : "Nobody else is in voice chat right now."]));
    } else if (shown.length && empty) empty.remove();
    else if (empty) empty.lastChild.textContent = filterText ? "No players match that search." : "Nobody else is in voice chat right now.";
  }

  var partySig = "";
  function renderParty(force) {
    if (!ui || !menuOpen) return;
    var m = ui.menu, v = m.partyView;
    m.tabBtns.party.querySelector("span").textContent = party ? String(party.members.length) : invites.length ? "!" : "0";
    if (tabName !== "party") return;
    var others = Object.keys(peers).map(function (id) { return peers[id].name; }).filter(function (n) { return !inParty(n); }).sort();
    var sig = JSON.stringify([party, invites.map(function (i) { return i.from; }), others, cfg.partyOnly]);
    if (sig === partySig && !force) {
      v.querySelectorAll("[data-talk]").forEach(function (el) { el.classList.toggle("talk", isTalking(el.dataset.talk)); });
      return;
    }
    partySig = sig;
    v.textContent = "";
    invites.forEach(function (inv) {
      var yes = h("button", { class: "xv-btn pri sm", type: "button", text: "Join" });
      var no = h("button", { class: "xv-btn sm", type: "button", text: "Decline" });
      yes.addEventListener("click", function () { answerInvite(inv.from, true); });
      no.addEventListener("click", function () { answerInvite(inv.from, false); });
      v.appendChild(h("div", { class: "xv-hero" }, [
        h("div", { style: "display:flex;align-items:center;gap:10px;margin-bottom:10px" }, [head(inv.from), h("div", {}, [h("h4", { text: inv.from + " invited you" }), h("p", { style: "margin:0", text: "Voice party · " + inv.size + (inv.size === 1 ? " player" : " players") })])]),
        h("div", { class: "xv-row2" }, [yes, no]),
      ]));
    });
    if (party) {
      var leader = amLeader();
      var heroHeads = h("div", { class: "xv-heads" });
      party.members.forEach(function (mm) { var hd = head(mm.name, mm.online ? "" : "off"); hd.dataset.talk = mm.name; heroHeads.appendChild(hd); });
      var leave = h("button", { class: "xv-btn red", type: "button", html: I_LEAVE + "<span>Leave party</span>" });
      leave.addEventListener("click", function () { sendCtl({ t: "leave" }); });
      v.appendChild(h("div", { class: "xv-hero" }, [heroHeads,
        h("h4", { text: "Your voice party" }),
        h("p", { text: "Party members hear each other at full volume anywhere on the server, even in other worlds." }),
        h("div", { class: "xv-row2" }, [leave])]));
      v.appendChild(setting("Party only", "Only your party hears you", toggle(cfg.partyOnly, function (on) { cfg.partyOnly = on; persist(); sendScope(); })));
      var list = h("ul", { class: "xv-list", style: "margin:12px 0 16px" });
      party.members.forEach(function (mm) {
        var isMe = mm.name.toLowerCase() === myName().toLowerCase();
        var isLead = mm.name.toLowerCase() === party.leader.toLowerCase();
        var hd = head(mm.name, mm.online ? "" : "off");
        hd.dataset.talk = mm.name;
        var nm = h("strong", {}, [mm.name + (isMe ? " (you)" : "")]);
        if (isLead) nm.appendChild(h("span", { class: "xv-crown", title: "Party leader", text: "\u265B" }));
        var acts = [];
        if (leader && !isMe) {
          var crown = h("button", { class: "xv-mini", type: "button", html: I_CROWN, title: "Make leader", "aria-label": "Make " + mm.name + " party leader" });
          crown.addEventListener("click", function () { sendCtl({ t: "lead", name: mm.name }); });
          var kick = h("button", { class: "xv-mini on", type: "button", html: I_X, title: "Remove from party", "aria-label": "Remove " + mm.name + " from party" });
          kick.addEventListener("click", function () { sendCtl({ t: "kick", name: mm.name }); });
          acts.push(crown, kick);
        }
        list.appendChild(h("li", { class: "xv-p" }, [hd, h("div", { class: "info" }, [nm, h("small", { text: mm.online ? (isLead ? "Leader" : "Member") : "Reconnecting…" })])].concat(acts)));
      });
      v.appendChild(h("div", { class: "xv-sec" }, [h("h3", { text: "Members · " + party.members.length + " / 8" }), list]));
    } else if (!invites.length) {
      v.appendChild(h("div", { class: "xv-hero" }, [h("h4", { text: "Start a voice party" }),
        h("p", { style: "margin:0", text: "Invite friends below. Everyone in your party can hear each other no matter how far apart you are. You can also type /vc <player> in chat." })]));
    }
    var invList = h("ul", { class: "xv-list" });
    others.forEach(function (n) {
      var b = h("button", { class: "xv-btn sm", type: "button", html: I_PLUS + "<span>Invite</span>" });
      b.addEventListener("click", function () { sendCtl({ t: "invite", to: n }); b.disabled = true; b.lastChild.textContent = "Sent"; });
      var hd = head(n);
      hd.dataset.talk = n;
      invList.appendChild(h("li", { class: "xv-p" }, [hd, h("div", { class: "info" }, [h("strong", { text: n }), h("small", { text: "In voice chat" })]), b]));
    });
    if (!others.length) invList.appendChild(h("li", { class: "xv-empty", text: "Nobody else in voice chat to invite right now." }));
    v.appendChild(h("div", { class: "xv-sec" }, [h("h3", { text: "Invite players" }), invList]));
  }

  var invSig = "", stripSig = "";
  function renderHud() {
    var inv = invites.slice(-2), sig = inv.map(function (i) { return i.from; }).join(",");
    if (sig !== invSig) {
      invSig = sig;
      ui.invBox.textContent = "";
      inv.forEach(function (i) {
        var yes = h("button", { class: "xv-btn pri sm", type: "button", text: "Join" });
        var no = h("button", { class: "xv-btn sm", type: "button", text: "\u2715", "aria-label": "Decline" });
        yes.addEventListener("click", function () { answerInvite(i.from, true); });
        no.addEventListener("click", function () { answerInvite(i.from, false); });
        ui.invBox.appendChild(h("div", { class: "xv-inv xv-glass" }, [head(i.from),
          h("div", {}, [h("strong", { text: i.from + " invited you to a voice party" }), h("small", { html: "<kbd>Alt+Y</kbd> join · <kbd>Alt+N</kbd> decline" })]), yes, no]));
      });
    }
    var showStrip = !!party && party.members.length > 1;
    var ss = showStrip ? JSON.stringify(party.members) : "";
    if (ss !== stripSig) {
      stripSig = ss;
      var row = ui.strip.lastChild;
      row.textContent = "";
      if (showStrip) party.members.forEach(function (mm) {
        var hd = head(mm.name, mm.online ? "" : "off");
        hd.dataset.talk = mm.name;
        hd.title = mm.name;
        row.appendChild(hd);
      });
    }
    ui.strip.hidden = !showStrip;
    if (showStrip) ui.strip.querySelectorAll("[data-talk]").forEach(function (el) { el.classList.toggle("talk", isTalking(el.dataset.talk)); });
  }

  function render() {
    if (!ui) return;
    var hearing = speakingNow().length > 0;
    [ui.mic, ui.menu.meMic].forEach(function (b) {
      b.dataset.state = talking ? "live" : "muted";
      b.dataset.off = String(!talking);
      b.dataset.hearing = String(hearing && b === ui.mic);
      b.setAttribute("aria-pressed", String(talking));
      b.setAttribute("aria-label", talking ? "Microphone on. Activate to mute." : "Microphone muted. Activate to talk.");
      b.title = talking ? "Microphone on" : (cfg.mode === "toggle" ? "Muted · press V to talk" : "Muted · hold V to talk");
    });
    [ui.deaf, ui.menu.meDeaf].forEach(function (b) {
      b.dataset.off = String(!!cfg.deaf);
      b.setAttribute("aria-pressed", String(!!cfg.deaf));
      b.setAttribute("aria-label", cfg.deaf ? "Deafened. Activate to hear players again." : "Deafen");
    });
    ui.badge.hidden = !invites.length;
    ui.badge.textContent = String(invites.length);
    ui.root.hidden = !token;
    ui.aside.hidden = !token || menuOpen;
    renderHud();
    var m = ui.menu;
    if (menuOpen) {
      var count = Object.keys(peers).length;
      m.conn.classList.toggle("on", connected);
      m.conn.lastChild.textContent = connected ? count + " online" : "Connecting…";
      m.testBtn.textContent = testing ? "Stop testing" : "Test microphone";
      m.testBtn.classList.toggle("pri", testing);
      m.meState.textContent = micError || (cfg.deaf ? "Deafened" : talking ? (party && cfg.partyOnly ? "Live · party only" : party ? "Live · nearby + party" : "Live · nearby players") : testing ? "Testing · nobody can hear you" : "Muted");
      m.gateMark.style.left = Math.min(100, gateLevel() * 600) + "%";
      renderPeople();
      renderParty();
    }
  }

  setInterval(function () {
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(function () {});
    if (!ui) return;
    var t = now(), talkers = speakingNow();
    var lvl = stream ? Math.min(1, micLevel * 6) : 0;
    ui.mic.style.setProperty("--lvl", talking ? lvl.toFixed(2) : 0);
    if (menuOpen) {
      ui.menu.lvlBar.style.width = (lvl * 100) + "%";
      ui.menu.meHead.classList.toggle("talk", isTalking(myName()));
    }
    micLevel *= 0.8;
    invites = invites.filter(function (i) { return t - i.at < 60000; });
    var key = talkers.map(function (p) { return p.id; }).join(",");
    if (key !== lastSpeakerKey) {
      lastSpeakerKey = key;
      ui.who.textContent = "";
      talkers.slice(0, 5).forEach(function (p) {
        var mate = inParty(p.name);
        ui.who.appendChild(h("li", { class: "xv-chip xv-glass" + (mate ? " party" : "") }, [head(p.name, "talk"), h("span", { text: p.name }), mate ? h("small", { text: "PARTY" }) : null,
          h("span", { class: "xv-eq", "aria-hidden": "true" }, [h("i"), h("i"), h("i")])]));
      });
      ui.who.hidden = !talkers.length || !cfg.speakers || cfg.deaf;
    }
    render();
    talkers.forEach(function (p) {
      if (t - (announced[p.id] || 0) > 6000) ui.live.textContent = p.name + " is talking";
      announced[p.id] = t;
      if (cfg.hints && !talking && !menuOpen && t - lastHint > HINT_COOLDOWN_MS && t - p.started < 800) {
        lastHint = t;
        hintUntil = t + HINT_MS;
      }
    });
    var show = t < hintUntil && !menuOpen && !talking && !cfg.deaf;
    if (show) ui.tip.textContent = "Someone is talking · " + (cfg.mode === "toggle" ? "press" : "hold") + " V to answer · Alt+Q for voice menu";
    ui.tip.hidden = !show;
  }, 150);

  // Keep the controls beside the hotbar (182 GUI pixels wide at the automatic GUI scale)
  function layout() {
    var scale = Math.max(1, Math.min(Math.floor(innerWidth / 320), Math.floor(innerHeight / 240)));
    document.documentElement.style.setProperty("--xv-hb", 182 * scale + "px");
  }
  window.addEventListener("resize", layout);
  layout();

  // ---------- start ----------
  function start() {
    token = window.__xyloraVoiceToken || "";
    if (!token) return;
    closedForGood = false;
    build();
    if (ws) { try { ws.close(); } catch (e) { /* ignore */ } ws = null; }
    connect();
    render();
  }
  // Leaving the game server hides voice chat completely and frees the microphone.
  function stop() {
    token = "";
    closedForGood = true;
    clearTimeout(retryTimer);
    if (ws) { var old = ws; ws = null; try { old.close(); } catch (e) { /* ignore */ } }
    connected = false; peers = {}; party = null; invites = [];
    latched = false; vHeld = false; testing = false; talking = false; ++seq;
    closeMic();
    if (ui && menuOpen) closeMenu();
    render();
  }
  window.addEventListener("xylora-voice-off", stop);
  window.addEventListener("xylora-voice-token", start);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
