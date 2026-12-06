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
  var GATE = 0.006;
  var GATE_HOLD_MS = 450;
  var gateUntil = 0;

  var cfg = { volume: 0.8, listen: true, mode: "hold", device: "", muted: {}, hints: true, speakers: true };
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
    peer.gain.gain.value = gain;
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
      if (from === myId || !peer || !cfg.listen || cfg.muted[peer.name.toLowerCase()]) return;
      var t = now();
      if (t - peer.last > 1500) peer.started = t;
      peer.last = t;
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
    var constraints = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } };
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
    if (level > GATE) gateUntil = t + GATE_HOLD_MS;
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
        showToast(micError);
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

  // ---------- keys ----------
  function inside(node) { return ui && ui.root.contains(node); }
  window.addEventListener("keydown", function (e) {
    if (!ui || e.isComposing) return;
    if (menuOpen) {
      if (e.code === "Escape" || e.code === "KeyQ") {
        if (e.code === "KeyQ" && e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type === "text") return;
        e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); return;
      }
      if (e.code === "Tab") { trapTab(e); return; }
      if (!inside(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    if (!token) return;
    if (e.code === "KeyQ" && e.altKey && !e.shiftKey) {
      e.preventDefault(); e.stopImmediatePropagation(); openMenu(); return;
    }
    if (e.code === "KeyV" && !e.altKey && lockActive()) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (cfg.mode === "toggle") latched = !latched; else vHeld = true;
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
  var CSS =
    ".xv-root{position:fixed;right:calc(50% + var(--xv-hb,546px) / 2 + 8px);bottom:8px;z-index:2147482000;display:flex;align-items:flex-end;gap:8px;font:16px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#fff}" +
    ".xv-root *{box-sizing:border-box}" +
    ".xv-btn{display:inline-flex;align-items:center;justify-content:center;min-width:48px;height:48px;padding:0 12px;gap:8px;cursor:pointer;color:#fff;background:#1d1d1dd9;border:2px solid #ffffff80;border-radius:10px;font:inherit}" +
    ".xv-btn:hover{background:#2b2b2bf2;border-color:#fff}" +
    ".xv-btn:focus-visible,.xv-menu :focus-visible{outline:3px solid #ffdd57;outline-offset:2px}" +
    ".xv-btn svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
    ".xv-mic[data-state=muted] .xv-slash{display:block}.xv-slash{display:none}" +
    ".xv-mic[data-state=muted]{color:#ffb3b3}" +
    ".xv-mic[data-state=live]{background:#2f7d14;border-color:#9cf55a;box-shadow:0 0 12px #8bf04a}" +
    ".xv-mic[data-hearing=true]:not([data-state=live]){border-color:#8bf04a}" +
    ".xv-tip{padding:8px 12px;background:#1d1d1df2;border:2px solid #8bf04a;border-radius:10px;max-width:100%;text-shadow:none}" +
    ".xv-root[hidden],.xv-aside[hidden],.xv-tip[hidden],.xv-menu[hidden],.xv-who[hidden]{display:none}" +
    ".xv-aside{position:fixed;left:calc(50% + var(--xv-hb,546px) / 2 + 8px);bottom:8px;z-index:2147482000;display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:calc(50% - var(--xv-hb,546px) / 2 - 16px);font:16px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#fff}.xv-who{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}" +
    ".xv-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;background:#1d1d1de6;border:2px solid #8bf04a;border-radius:999px;width:fit-content}" +
    ".xv-dot{width:10px;height:10px;border-radius:50%;background:#8bf04a;animation:xv-pulse 1s ease-in-out infinite}" +
    "@keyframes xv-pulse{50%{transform:scale(1.5);opacity:.6}}" +
    ".xv-toast{max-width:100%;padding:10px 14px;background:#4a1010f2;border:2px solid #ff8a8a;border-radius:10px}" +
    ".xv-menu{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000a;z-index:2147482001}" +
    ".xv-panel{width:min(560px,94vw);max-height:92vh;overflow:auto;padding:20px;background:#1a1a1a;border:3px solid #8bf04a;border-radius:12px;color:#fff}" +
    ".xv-panel h2{margin:0 0 4px;font-size:22px}.xv-panel p{margin:0 0 12px;color:#d8d8d8}" +
    ".xv-row{display:flex;flex-direction:column;gap:6px;margin:14px 0}" +
    ".xv-check{flex-direction:row;align-items:center;gap:10px;min-height:44px}" +
    ".xv-check input{width:24px;height:24px;accent-color:#8bf04a;flex:none}" +
    ".xv-panel select,.xv-panel input[type=range]{width:100%;min-height:44px;font:inherit;color:#fff;background:#000;border:2px solid #a0a0a0;border-radius:8px;padding:6px 10px}" +
    ".xv-panel input[type=range]{accent-color:#8bf04a;padding:0}" +
    ".xv-panel meter{width:100%;height:20px}" +
    ".xv-actions{display:flex;gap:10px;flex-wrap:wrap}" +
    ".xv-panel .xv-btn{min-height:44px}" +
    ".xv-panel ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}" +
    ".xv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}" +
    "@media (prefers-reduced-motion:reduce){.xv-dot{animation:none}}" +
    "@media (forced-colors:active){.xv-btn,.xv-tip,.xv-panel,.xv-chip{border-color:CanvasText;background:Canvas;color:CanvasText}}";

  var ICON_MIC = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/><path class="xv-slash" d="M3 3l18 18" stroke="#ff6b6b" stroke-width="2.6"/></svg>';
  var ICON_MENU = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    for (var key in attrs || {}) {
      if (key === "text") node.textContent = attrs[key];
      else if (key === "html") node.innerHTML = attrs[key];
      else node.setAttribute(key, attrs[key]);
    }
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  function build() {
    if (ui || !document.body) return;
    var style = h("style", { text: CSS });
    var root = h("div", { class: "xv-root", role: "region", "aria-label": "Voice chat" });
    var mic = h("button", { class: "xv-btn xv-mic", type: "button", html: ICON_MIC });
    var menuBtn = h("button", { class: "xv-btn xv-open", type: "button", html: ICON_MENU + '<span class="xv-sr">Voice chat menu</span>', title: "Voice chat menu (Alt+Q)" });
    var tip = h("div", { class: "xv-tip", hidden: "" });
    var who = h("ul", { class: "xv-who", "aria-label": "Players talking", hidden: "" });
    var live = h("div", { class: "xv-sr", role: "status", "aria-live": "polite" });
    var toast = h("div", { class: "xv-toast", role: "alert", hidden: "" });
    var aside = h("div", { class: "xv-aside" });
    root.appendChild(style);
    [mic, menuBtn, live].forEach(function (n) { root.appendChild(n); });
    [toast, tip, who].forEach(function (n) { aside.appendChild(n); });
    var menu = buildMenu();
    root.appendChild(menu.node);
    ["keydown", "keyup", "keypress"].forEach(function (type) {
      menu.node.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    ["mousedown", "mouseup", "click", "wheel", "contextmenu"].forEach(function (type) {
      root.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    mic.addEventListener("click", function () { latched = !latched; refreshTalking(); });
    menuBtn.addEventListener("click", openMenu);
    document.body.appendChild(root);
    document.body.appendChild(aside);
    ui = { aside: aside, root: root, mic: mic, tip: tip, who: who, live: live, toast: toast, menu: menu };
    render();
  }

  function row(label, control, hint) {
    var id = "xv-" + Math.random().toString(36).slice(2, 8);
    control.id = id;
    var node = h("div", { class: "xv-row" }, [h("label", { for: id, text: label }), control]);
    if (hint) node.appendChild(h("small", { text: hint }));
    return node;
  }
  function check(label, value, onChange) {
    var input = h("input", { type: "checkbox" });
    input.checked = !!value;
    input.addEventListener("change", function () { onChange(input.checked); });
    var id = "xv-" + Math.random().toString(36).slice(2, 8);
    input.id = id;
    return { node: h("div", { class: "xv-row xv-check" }, [input, h("label", { for: id, text: label })]), input: input };
  }

  function buildMenu() {
    var title = h("h2", { id: "xv-title", text: "Voice chat" });
    var status = h("p", { id: "xv-status" });
    var listen = check("Hear other players", cfg.listen, function (v) { cfg.listen = v; persist(); });
    var volume = h("input", { type: "range", min: "0", max: "100", step: "5" });
    volume.value = String(Math.round(cfg.volume * 100));
    var volumeOut = h("span", { "aria-hidden": "true", text: volume.value + "%" });
    volume.addEventListener("input", function () {
      cfg.volume = volume.value / 100;
      volumeOut.textContent = volume.value + "%";
      volume.setAttribute("aria-valuetext", volume.value + " percent");
      if (master) master.gain.value = cfg.volume * BOOST;
      persist();
    });
    var volumeRow = row("Voice volume", volume);
    volumeRow.firstChild.appendChild(document.createTextNode(" "));
    volumeRow.firstChild.appendChild(volumeOut);
    var mode = h("select", {}, [
      h("option", { value: "hold", text: "Hold V to talk" }),
      h("option", { value: "toggle", text: "Press V to turn the microphone on or off" }),
    ]);
    mode.value = cfg.mode;
    mode.addEventListener("change", function () { cfg.mode = mode.value; latched = false; vHeld = false; refreshTalking(); persist(); });
    var device = h("select", {}, [h("option", { value: "", text: "Default microphone" })]);
    device.addEventListener("change", function () {
      cfg.device = device.value;
      persist();
      if (stream) { closeMic(); if (wantMic() || testing) openMic().catch(function () {}).then(render); }
    });
    var meter = h("meter", { min: "0", max: "1", value: "0", "aria-label": "Microphone level" });
    var testBtn = h("button", { class: "xv-btn", type: "button", text: "Test microphone" });
    var micState = h("p", { id: "xv-micstate", role: "status" });
    testBtn.addEventListener("click", function () {
      testing = !testing;
      if (testing) {
        openMic().then(function () { refreshDevices(device); render(); }, function () { testing = false; render(); });
      } else {
        scheduleMicRelease();
      }
      render();
    });
    var tips = check("Show voice tips when someone talks", cfg.hints, function (v) { cfg.hints = v; persist(); });
    var speakers = check("Show who is talking", cfg.speakers, function (v) { cfg.speakers = v; persist(); render(); });
    var list = h("ul", { "aria-label": "Players in voice chat" });
    var close = h("button", { class: "xv-btn", type: "button", text: "Close (Esc)" });
    close.addEventListener("click", closeMenu);
    var panel = h("div", { class: "xv-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "xv-title" }, [
      title, status, listen.node, volumeRow, row("Talk key (V)", mode),
      row("Microphone", device), h("div", { class: "xv-row" }, [meter, micState, h("div", { class: "xv-actions" }, [testBtn])]),
      tips.node, speakers.node,
      h("div", { class: "xv-row" }, [h("strong", { text: "Players in voice chat" }), list]),
      h("div", { class: "xv-actions" }, [close]),
    ]);
    var node = h("div", { class: "xv-menu", hidden: "" }, [panel]);
    node.addEventListener("mousedown", function (e) { if (e.target === node) closeMenu(); });
    return { node: node, panel: panel, status: status, meter: meter, micState: micState, testBtn: testBtn, list: list, device: device, listen: listen };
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
  function openMenu() {
    if (!ui || menuOpen) return;
    menuOpen = true;
    lastFocus = document.activeElement;
    if (document.exitPointerLock) document.exitPointerLock();
    ui.menu.node.hidden = false;
    refreshDevices(ui.menu.device);
    render();
    setTimeout(function () { var first = ui.menu.panel.querySelector("input,select,button"); if (first) first.focus(); }, 30);
  }
  function closeMenu() {
    if (!ui || !menuOpen) return;
    menuOpen = false;
    testing = false;
    ui.menu.node.hidden = true;
    scheduleMicRelease();
    render();
    try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (e) { /* ignore */ }
  }
  function trapTab(e) {
    var items = Array.prototype.filter.call(ui.menu.panel.querySelectorAll("input,select,button"), function (n) { return !n.disabled; });
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (!inside(active)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  var toastTimer = 0;
  function showToast(text) {
    if (!ui || !text) return;
    ui.toast.textContent = text;
    if (embeddedWithoutMic()) {
      var open = h("button", { type: "button", class: "xv-btn", text: "Open in new tab" });
      open.addEventListener("click", openOwnTab);
      ui.toast.appendChild(document.createElement("br"));
      ui.toast.appendChild(open);
    }
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast.hidden = true; }, embeddedWithoutMic() ? 20000 : 7000);
  }

  var lastSpeakerKey = "", announced = {};
  function speakingNow() {
    var t = now(), out = [];
    for (var id in peers) if (t - peers[id].last < 500) out.push(peers[id]);
    return out;
  }

  function render() {
    if (!ui) return;
    var state = talking ? "live" : "muted";
    var hearing = speakingNow().length > 0;
    ui.mic.dataset.state = state;
    ui.mic.dataset.hearing = String(hearing);
    ui.mic.setAttribute("aria-pressed", String(talking));
    ui.mic.setAttribute("aria-label", talking ? "Microphone on. Activate to mute." : "Microphone muted. Activate to talk.");
    ui.mic.title = talking ? "Microphone on" : (cfg.mode === "toggle" ? "Microphone muted. Press V to talk" : "Microphone muted. Hold V to talk");
    ui.root.hidden = !token;
    ui.aside.hidden = !token;
    var m = ui.menu;
    if (menuOpen) {
      var count = Object.keys(peers).length;
      m.status.textContent = connected
        ? "Connected. Players within about 48 blocks can hear each other. " + count + (count === 1 ? " other player" : " other players") + " in voice chat."
        : "Connecting to voice chat…";
      m.testBtn.textContent = testing ? "Stop testing" : "Test microphone";
      m.testBtn.setAttribute("aria-pressed", String(testing));
      m.micState.textContent = micError || (stream ? (talking ? "Microphone is on and others can hear you." : "Microphone test is on. Others cannot hear you.") : "Microphone is off.");
      m.list.textContent = "";
      Object.keys(peers).forEach(function (id) {
        var peer = peers[id], key = peer.name.toLowerCase();
        var box = check("Mute " + peer.name, !!cfg.muted[key], function (v) {
          if (v) cfg.muted[key] = true; else delete cfg.muted[key];
          persist();
        });
        m.list.appendChild(h("li", {}, [box.node]));
      });
      if (!count) m.list.appendChild(h("li", { text: "Nobody else is in voice chat right now." }));
    }
  }

  setInterval(function () {
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(function () {});
    if (!ui) return;
    var t = now(), talkers = speakingNow();
    if (menuOpen) ui.menu.meter.value = stream ? Math.min(1, micLevel * 6) : 0;
    micLevel *= 0.8;
    var key = talkers.map(function (p) { return p.id; }).join(",");
    if (key !== lastSpeakerKey) {
      lastSpeakerKey = key;
      ui.who.textContent = "";
      talkers.forEach(function (p) {
        ui.who.appendChild(h("li", { class: "xv-chip" }, [h("span", { class: "xv-dot", "aria-hidden": "true" }), h("span", { "aria-hidden": "true", text: "\uD83C\uDFA4" }), h("span", { text: p.name + " is talking" })]));
      });
      ui.who.hidden = !talkers.length || !cfg.speakers;
      render();
    }
    talkers.forEach(function (p) {
      if (t - (announced[p.id] || 0) > 6000) ui.live.textContent = p.name + " is talking";
      announced[p.id] = t;
      if (cfg.hints && !talking && !menuOpen && t - lastHint > HINT_COOLDOWN_MS && t - p.started < 800) {
        lastHint = t;
        hintUntil = t + HINT_MS;
      }
    });
    var show = t < hintUntil && !menuOpen && !talking;
    if (show) {
      ui.tip.textContent = "Someone is talking. Press Alt+Q for menu or " + (cfg.mode === "toggle" ? "press" : "hold") + " V to unmute.";
    }
    ui.tip.hidden = !show;
  }, 150);

  // Keep the buttons beside the hotbar (182 GUI pixels wide at the automatic GUI scale)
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
    connected = false; peers = {};
    latched = false; vHeld = false; testing = false; talking = false; ++seq;
    closeMic();
    if (ui && menuOpen) closeMenu();
    render();
  }
  window.addEventListener("xylora-voice-off", stop);
  window.addEventListener("xylora-voice-token", start);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
