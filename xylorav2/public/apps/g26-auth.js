// keep the tab title neutral so network filters do not match on game names
try { Object.defineProperty(document, "title", { get: function () { return "Xylora"; }, set: function () {}, configurable: true }); } catch (e) { /* ignore */ }
(function () {
  "use strict";

  // Put the Xylora skin list into the game's profile once, and tell the server which skin is selected.
  var KEY = "_eaglercraftX.p", MARK = "xylora.skins.v1";
  function b64(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(out);
  }
  function unb64(text) {
    var bin = atob(text), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var skinSpan = null, firstSkinSpan = null, profileFields = {};
  function parse(bytes) {
    skinSpan = null;
    firstSkinSpan = null;
    profileFields = {};
    var depth = 0;
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), pos = 0, dec = new TextDecoder();
    function str() { var n = view.getUint16(pos); pos += 2; var t = dec.decode(bytes.subarray(pos, pos + n)); pos += n; return t; }
    function val(type, fieldName) {
      var v, n, i;
      switch (type) {
        case 1: return view.getInt8(pos++);
        case 2: v = view.getInt16(pos); pos += 2; return v;
        case 3: v = view.getInt32(pos); pos += 4; return v;
        case 4: pos += 8; return 0;
        case 5: pos += 4; return 0;
        case 6: pos += 8; return 0;
        case 7: n = view.getInt32(pos); pos += 4; v = bytes.subarray(pos, pos + n); pos += n; return v;
        case 8: return str();
        case 9: var t = view.getInt8(pos++); n = view.getInt32(pos); pos += 4; v = []; for (i = 0; i < n; i++) { var entryStart = pos; v.push(val(t)); if (depth === 1 && fieldName === "skins" && i === 0) firstSkinSpan = { start: entryStart, end: pos }; } return v;
        case 10: v = {}; depth++; for (;;) { var tt = view.getInt8(pos++); if (tt === 0) { depth--; return v; } var name = str(), st = pos; v[name] = val(tt, name); if (depth === 1 && name === "skins" && tt === 9) skinSpan = { start: st, end: pos }; if (depth === 1 && tt === 3 && (name === "presetSkin" || name === "customSkin")) profileFields[name] = st; }
        case 11: n = view.getInt32(pos); pos += 4 + n * 4; return null;
        case 12: n = view.getInt32(pos); pos += 4 + n * 8; return null;
      }
      throw new Error("nbt");
    }
    pos = 1; str();
    return val(10);
  }
  function profileName() {
    try {
      var old = localStorage.getItem(KEY);
      if (old) {
        var n = parse(unb64(old)).username;
        if (n) return n;
      }
      var u = localStorage.getItem("_eaglercraftX.username");
      if (u) return atob(u);
    } catch (e) { /* ignore */ }
    return "Player" + Math.floor(Math.random() * 90000 + 10000);
  }
  try {
    if (!localStorage.getItem(MARK)) {
      var existingProfile = localStorage.getItem(KEY);
      if (existingProfile) {
        var parsedProfile = parse(unb64(existingProfile));
        if (!skinSpan || !Array.isArray(parsedProfile.skins)) throw new Error("Invalid existing skin profile");
        localStorage.setItem(MARK, "1");
      } else {
        var name = profileName(), x = new XMLHttpRequest();
        x.open("GET", "/mcskins/profile-head.bin?v=1", false);
        x.overrideMimeType("text/plain; charset=x-user-defined");
        x.send();
        if (x.status !== 200) throw new Error("Could not load default skins");
        var head = new Uint8Array(x.responseText.length);
        for (var i = 0; i < head.length; i++) head[i] = x.responseText.charCodeAt(i) & 255;
        var nb = new TextEncoder().encode(name), flag = new TextEncoder().encode("hideDefaultUsernameWarning26");
        var tag = new TextEncoder().encode("username"), ps = new TextEncoder().encode("presetSkin"), cs = new TextEncoder().encode("customSkin");
        var parts = [head, [8, 0, tag.length], tag, [0, nb.length], nb, [1, 0, flag.length], flag, [0, 3, 0, ps.length], ps,
          [255, 255, 255, 255, 3, 0, cs.length], cs, [0, 0, 0, 0, 0]];
        var total = 0; parts.forEach(function (p) { total += p.length; });
        var all = new Uint8Array(total), at = 0;
        parts.forEach(function (p) { all.set(p, at); at += p.length; });
        localStorage.setItem(KEY, b64(all));
        localStorage.setItem(MARK, "1");
      }
    }
  } catch (e) { console.error("Could not initialize the skin profile:", e); }

  // Append the newer skins to a profile that was created before they existed, keeping the user's own skins.
  try {
    var MARK2 = "xylora.skins.v2", cur = localStorage.getItem(KEY);
    if (cur && localStorage.getItem(MARK) && !localStorage.getItem(MARK2)) {
      var xr = new XMLHttpRequest();
      xr.open("GET", "/mcskins/new-skins.bin?v=1", false);
      xr.overrideMimeType("text/plain; charset=x-user-defined");
      xr.send();
      if (xr.status === 200) {
        var add = new Uint8Array(xr.responseText.length);
        for (var j = 0; j < add.length; j++) add[j] = xr.responseText.charCodeAt(j) & 255;
        var addCount = add[0], addBody = add.subarray(1);
        var pb = unb64(cur), pr = parse(pb), span = skinSpan;
        var have = (pr.skins || []).length;
        var names = (pr.skins || []).map(function (s) { return s && s.name; });
        var already = names.indexOf("Golden Armor") >= 0 && names.indexOf("Pink Bunny") >= 0;
        if (span && !already && have + addCount < 1000) {
          var res = new Uint8Array(pb.length + addBody.length);
          res.set(pb.subarray(0, span.end), 0);
          res.set(addBody, span.end);
          res.set(pb.subarray(span.end), span.end + addBody.length);
          var rv = new DataView(res.buffer);
          res[span.start] = 10;
          rv.setInt32(span.start + 1, have + addCount);
          localStorage.setItem(KEY, b64(res));
        }
        localStorage.setItem(MARK2, "1");
      }
    }
  } catch (e) { /* keep the existing list */ }

  // Add server presets without replacing the player's custom skins or selected skin.
  try {
    var MARK3 = "xylora.skins.v3", current = localStorage.getItem(KEY);
    if (current && !localStorage.getItem(MARK3)) {
      var request = new XMLHttpRequest();
      request.open("GET", "/mcskins/player-skins-v3.json?v=1", false);
      request.send();
      if (request.status !== 200) throw new Error("Could not load skin catalog");
      var additions = JSON.parse(request.responseText);
      if (!Array.isArray(additions) || additions.length !== 6) throw new Error("Invalid skin catalog");
      var profileBytes = unb64(current), profile = parse(profileBytes), skinList = skinSpan;
      if (!skinList || !Array.isArray(profile.skins)) throw new Error("Invalid skin profile");
      var existing = profile.skins.map(function (skin) { return skin && skin.name; });
      var chunks = [], extra = 0, encoder = new TextEncoder();
      additions.forEach(function (skin) {
        if (typeof skin.name !== "string" || (skin.model !== 0 && skin.model !== 1) || typeof skin.data !== "string") {
          throw new Error("Invalid skin entry");
        }
        var pixels = unb64(skin.data), skinName = encoder.encode(skin.name);
        if (pixels.length !== 16384 || skinName.length > 65535) throw new Error("Invalid skin data");
        if (existing.indexOf(skin.name) !== -1) return;
        var entry = new Uint8Array(1 + 2 + 5 + 1 + 1 + 2 + 4 + 4 + pixels.length + 1 + 2 + 4 + 2 + skinName.length + 1);
        var offset = 0;
        function put(bytes) { entry.set(bytes, offset); offset += bytes.length; }
        put([1, 0, 5]); put(encoder.encode("model")); put([skin.model]);
        put([7, 0, 4]); put(encoder.encode("data")); put([0, 0, 64, 0]); put(pixels);
        put([8, 0, 4]); put(encoder.encode("name"));
        put([skinName.length >> 8, skinName.length & 255]); put(skinName); put([0]);
        chunks.push(entry);
        existing.push(skin.name);
        extra += entry.length;
      });
      if (profile.skins.length + chunks.length >= 1000) throw new Error("Too many skins");
      if (chunks.length) {
        var updated = new Uint8Array(profileBytes.length + extra), next = skinList.end;
        updated.set(profileBytes.subarray(0, next));
        chunks.forEach(function (entry) { updated.set(entry, next); next += entry.length; });
        updated.set(profileBytes.subarray(skinList.end), next);
        new DataView(updated.buffer).setInt32(skinList.start + 1, profile.skins.length + chunks.length);
        localStorage.setItem(KEY, b64(updated));
      }
      localStorage.setItem(MARK3, "1");
    }
  } catch (e) { console.error("Could not add server skins to the client profile:", e); }

  try {
    var existingRaw = localStorage.getItem(KEY);
    if (existingRaw) {
      var existingBytes = unb64(existingRaw), existingProfileData = parse(existingBytes), existingSkinSpan = skinSpan;
      if (!existingSkinSpan || !Array.isArray(existingProfileData.skins)) throw new Error("Invalid skin profile");
      if (!existingProfileData.skins.some(function (skin) { return skin && skin.name === "Knight"; })) {
        if (existingProfileData.skins.length >= 999) throw new Error("Skin list is full");
        var knightRequest = new XMLHttpRequest();
        knightRequest.open("GET", "/mcskins/profile-head.bin?v=1", false);
        knightRequest.overrideMimeType("text/plain; charset=x-user-defined");
        knightRequest.send();
        if (knightRequest.status !== 200) throw new Error("Could not load Knight skin");
        var template = new Uint8Array(knightRequest.responseText.length + 1);
        for (var k = 0; k < template.length - 1; k++) template[k] = knightRequest.responseText.charCodeAt(k) & 255;
        var templateProfile = parse(template);
        if (!firstSkinSpan || !templateProfile.skins[0] || templateProfile.skins[0].name !== "Knight") throw new Error("Invalid Knight skin");
        var knightEntry = template.subarray(firstSkinSpan.start, firstSkinSpan.end);
        var withKnight = new Uint8Array(existingBytes.length + knightEntry.length);
        withKnight.set(existingBytes.subarray(0, existingSkinSpan.end));
        withKnight.set(knightEntry, existingSkinSpan.end);
        withKnight.set(existingBytes.subarray(existingSkinSpan.end), existingSkinSpan.end + knightEntry.length);
        new DataView(withKnight.buffer).setInt32(existingSkinSpan.start + 1, existingProfileData.skins.length + 1);
        localStorage.setItem(KEY, b64(withKnight));
      }
    }
  } catch (e) {
    console.error("Could not add the default Knight skin:", e);
    window.xyloraSkinError = "The default Knight skin could not be loaded. Your existing skins were kept.";
  }

  var PENDING = "xylora.skins.pending";
  try {
    var pending = localStorage.getItem(PENDING);
    if (pending) {
      var choice = JSON.parse(pending), bytes = unb64(localStorage.getItem(KEY)), saved = parse(bytes);
      if (!Number.isInteger(choice.index) || choice.index < 0 || !saved.skins ||
          !saved.skins[choice.index] || (saved.skins[choice.index].name || "") !== choice.name ||
          profileFields.presetSkin === undefined || profileFields.customSkin === undefined) {
        throw new Error("The selected skin is no longer in the saved profile");
      }
      var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      view.setInt32(profileFields.presetSkin, -1);
      view.setInt32(profileFields.customSkin, choice.index);
      localStorage.setItem(KEY, b64(bytes));
      localStorage.removeItem(PENDING);
    }
  } catch (e) {
    console.error("Could not apply selected skin:", e);
    window.xyloraSkinError = "Your selected skin could not be applied. Please choose it again.";
  }

  try {
    var defaultRaw = localStorage.getItem(KEY);
    if (defaultRaw) {
      var defaultBytes = unb64(defaultRaw), defaultProfile = parse(defaultBytes);
      if (defaultProfile.presetSkin === 0 && Array.isArray(defaultProfile.skins)) {
        var knight = defaultProfile.skins.findIndex(function (skin) { return skin && skin.name === "Knight"; });
        if (knight >= 0 && profileFields.presetSkin !== undefined && profileFields.customSkin !== undefined) {
          var defaultView = new DataView(defaultBytes.buffer, defaultBytes.byteOffset, defaultBytes.byteLength);
          defaultView.setInt32(profileFields.presetSkin, -1);
          defaultView.setInt32(profileFields.customSkin, knight);
          localStorage.setItem(KEY, b64(defaultBytes));
        }
      }
    }
  } catch (e) { console.error("Could not set the default Knight skin:", e); }

  window.xyloraSkinChoices = function () {
    var raw = localStorage.getItem(KEY);
    if (!raw) throw new Error("Skin profile is not ready");
    var profile = parse(unb64(raw));
    if (!Array.isArray(profile.skins)) throw new Error("Skin list is unavailable");
    return profile.skins.map(function (skin, index) {
      return { index: index, name: skin.name || "", label: skin.name || "Imported skin " + (index + 1), selected: profile.customSkin === index && profile.presetSkin < 0 };
    });
  };
  window.xyloraChooseSkin = function (index) {
    var choices = window.xyloraSkinChoices(), choice = choices.find(function (item) { return item.index === index; });
    if (!choice) throw new Error("Skin is no longer available");
    localStorage.setItem(PENDING, JSON.stringify({ index: choice.index, name: choice.name }));
    location.reload();
  };

  var lastSkinSync = "";
  window.xyloraSyncSkin = function (force) {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var prof = parse(unb64(raw)), name = prof.username;
      if (!name) return;
      var body = { name: name };
      var preset = typeof prof.presetSkin === "number" ? prof.presetSkin : -1;
      var skin = preset < 0 && prof.customSkin >= 0 && prof.skins ? prof.skins[prof.customSkin] : null;
      if (skin && skin.data && skin.data.length === 16384) {
        body.model = skin.model ? 1 : 0;
        body.data = b64(skin.data);
        post(body, force);
      } else if (preset >= 0 && preset < 24) {
        // built-in skins live in the game files, so send their pixels from our copy
        var key = "preset" + preset;
        if (!force && key === lastSkinSync) return;
        fetch("/mcskins/presets/" + preset + ".bin?v=1").then(function (r) {
          if (!r.ok) throw new Error("preset");
          return r.arrayBuffer();
        }).then(function (buf) {
          body.model = preset <= 17 && preset % 2 === 1 ? 1 : 0;
          body.data = b64(new Uint8Array(buf));
          post(body, force, key);
        }).catch(function () { lastSkinSync = ""; });
      } else {
        body.reset = true;
        post(body, force);
      }
    } catch (e) { /* ignore */ }
  };
  function post(body, force, key) {
    var signature = JSON.stringify(body);
    if (!force && (key || signature) === lastSkinSync) return;
    lastSkinSync = key || signature;
    fetch("/api/mcskin", { method: "POST", headers: { "Content-Type": "application/json" }, body: signature, keepalive: true })
      .then(function (response) { if (!response.ok) lastSkinSync = ""; })
      .catch(function () { lastSkinSync = ""; });
  }
  var originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    var result = originalSetItem.call(this, key, value);
    if (this === localStorage && key === KEY) setTimeout(function () { window.xyloraSyncSkin(true); }, 0);
    return result;
  };
  window.addEventListener("storage", function (event) {
    if (event.key === KEY) window.xyloraSyncSkin(true);
  });
})();

(function () {
  "use strict";

  // Server skins use textures.minecraft.net/<sha1>; serve them from our own host.
  var RE = /^https?:\/\/textures\.minecraft\.net\/texture\/([0-9a-f]{40})/i;
  // Lobby NPC skins are preloaded as data: URLs so the game never waits on the network for them.
  var PRE = {};
  [
    "4fd654c5305cc11de2874b9622b94e7f82293121", "da1fe236b2a4d9dd7e5274e5fd78d19a431d3159",
    "58ae6df8a2030b08135d128e0972ca9ada688d17", "0c0596341a7eb57828c067610023c63735504eab",
    "3ce69808e3da7a6694c0e4a350213e8553f9b7d1"
  ].forEach(function (hash) {
    window.fetch("/mcskins/" + hash + ".png", { cache: "force-cache" }).then(function (r) { return r.blob(); }).then(function (b) {
      var reader = new FileReader();
      reader.onload = function () { PRE[hash] = reader.result; };
      reader.readAsDataURL(b);
    }).catch(function () {});
  });
  function map(u) {
    var m = RE.exec(String(u && u.url ? u.url : u));
    if (!m) return null;
    var hash = m[1].toLowerCase();
    var repaired = hash === "244c8609d1c39c15b752757b1c4f58c96db3c0cd"
      || hash === "4e56b38e068d59dfcc6a629db101a13a869ee7ea";
    return PRE[hash] || location.origin + "/mcskins/" + hash + ".png"
      + (repaired ? "?repair=20261206" : "");
  }
  var of = window.fetch;
  if (of) window.fetch = function (input, init) {
    var m = map(input);
    return of.call(this, m || input, m ? Object.assign({}, init, { mode: "cors", credentials: "omit" }) : init);
  };
  var oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var m = map(url), a = Array.prototype.slice.call(arguments);
    if (m) a[1] = m;
    return oo.apply(this, a);
  };
  var d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (d && d.set) Object.defineProperty(HTMLImageElement.prototype, "src", {
    configurable: true, enumerable: d.enumerable, get: d.get,
    set: function (v) { d.set.call(this, map(v) || v); }
  });
})();

(function () {
  "use strict";

  // Stop browser shortcuts (Ctrl+S save, Ctrl+P, Ctrl+D...) from stealing gameplay keys such as sprint + back.
  window.addEventListener("keydown", function (event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = String(event.key || "").toLowerCase();
    if ("sdpgfhjklorubey".indexOf(key) !== -1 && key.length === 1) event.preventDefault();
  }, true);

  window.addEventListener("beforeunload", function (event) {
    event.preventDefault();
    event.returnValue = "";
  });

  const NativeWebSocket = window.WebSocket;
  let overlay = null;
  let overlayActive = false;

  window.__xyloraKeyShields = window.__xyloraKeyShields || [];
  function blockGameKeys(event) {
    const target = event.target;
    const shield = target && target.nodeType && window.__xyloraKeyShields.find(function (node) { return node && node.contains(target); });
    if (shield && !(typeof shield.__xyloraShouldShield === "function" && !shield.__xyloraShouldShield())) {
      event.stopImmediatePropagation();
      if (typeof shield.__xyloraKeyHandler === "function") {
        try { shield.__xyloraKeyHandler(event); } catch (error) { console.error(error); }
      }
      return;
    }
    if (!overlayActive) return;
    if (overlay && overlay.contains(event.target)) event.stopImmediatePropagation();
  }
  ["keydown", "keyup", "keypress", "input"].forEach(function (type) {
    window.addEventListener(type, blockGameKeys, true);
  });

  let muteToastTimer = null;
  let muteStatusPending = false;
  let muteStatusCheckedAt = 0;
  window.addEventListener("keydown", async function (event) {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || overlayActive
        || !document.pointerLockElement || !window.__xyloraVoiceToken
        || (event.code !== "KeyT" && event.code !== "Slash" && event.key !== "/")) return;
    if (event.target && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))) return;
    if (muteStatusPending || Date.now() - muteStatusCheckedAt < 1500) return;
    muteStatusPending = true;
    muteStatusCheckedAt = Date.now();
    const token = window.__xyloraVoiceToken;
    try {
      const response = await fetch("/mc-chat-status?token=" + encodeURIComponent(token),
        { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!response.ok) throw new Error("Chat status request failed: " + response.status);
      const status = await response.json();
      if (window.__xyloraVoiceToken !== token || !status.muted) return;
      let toast = document.getElementById("xylora-mute-notice");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "xylora-mute-notice";
        toast.setAttribute("role", "status");
        toast.style.cssText = "position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(520px,90vw);padding:12px 18px;border:1px solid #fb718566;border-radius:14px;background:rgba(40,12,19,.94);color:#ffe4e6;font:600 14px/1.5 system-ui;box-shadow:0 8px 30px #0008;pointer-events:none;text-align:center;white-space:pre-wrap";
        document.body.appendChild(toast);
      }
      const remaining = status.until === 0 ? "permanently"
        : "for another " + Math.max(1, Math.ceil((status.until - Date.now()) / 60000)) + " minute(s)";
      toast.textContent = "Chat muted " + remaining + "\nReason: " + status.reason + "\nGameplay commands and voice chat still work.";
      toast.hidden = false;
      clearTimeout(muteToastTimer);
      muteToastTimer = setTimeout(function () { toast.hidden = true; }, 7000);
    } catch (error) {
      console.error("Could not check Minecraft chat mute status", error);
    } finally {
      muteStatusPending = false;
    }
  }, true);

  function XyloraWebSocket(url, protocols) {
    const socket = protocols === undefined ? new NativeWebSocket(url) : new NativeWebSocket(url, protocols);
    if (/\/(minecraft|play)(\?|#|$)/.test(String(url))) { attach(socket); window.xyloraSyncSkin(); }
    return socket;
  }
  XyloraWebSocket.prototype = NativeWebSocket.prototype;
  ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (name) {
    XyloraWebSocket[name] = NativeWebSocket[name];
  });
  window.WebSocket = XyloraWebSocket;

  (function () {
  // F5 cycles back view -> front view -> first person; skip the mirrored front view
  var presses = 0;
  var synthetic = false;
  window.addEventListener("keydown", function (e) {
    if (synthetic || e.code !== "F5" || e.repeat) return;
    presses = (presses + 1) % 3;
    if (presses !== 2) return;
    presses = 0;
    var target = e.target || document;
    setTimeout(function () {
      synthetic = true;
      ["keyup", "keydown", "keyup"].forEach(function (type) {
        target.dispatchEvent(new KeyboardEvent(type, { key: "F5", code: "F5", keyCode: 116, which: 116, bubbles: true, cancelable: true }));
      });
      synthetic = false;
    }, 40);
  }, true);
})();

function xyloraDisconnectText(code, reason) {
    const map = {
      1001: "Your connection timed out. Your internet may have dropped, or the server is restarting.",
      1006: "The connection was lost. The server is probably updating or restarting - try again in a minute.",
      1011: "The server is updating or restarting. Please rejoin in about a minute.",
      1012: "The server is restarting. Please rejoin in about a minute.",
      1013: "Your connection was too slow to keep up with the server.",
      1009: "You sent too much data at once and were disconnected.",
      1003: "The server could not understand your client. Reload the page and try again."
    };
    if (code === 1000 || code === 1005 || code === 1008 || code === 1015) return null;
    return map[code] || (reason ? String(reason) : "You were disconnected from the server (code " + code + ").");
  }

  function showDisconnect(text) {
    return;
    if (document.getElementById("xylora-dc")) return;
    const box = document.createElement("div");
    box.id = "xylora-dc";
    box.style.cssText = "position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483000;max-width:min(520px,92vw);padding:14px 18px;border-radius:12px;background:rgba(14,22,18,.94);border:1px solid #3f7f63;color:#e8f2ee;font:14px/1.45 Arial,sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.5)";
    const title = document.createElement("div");
    title.textContent = "Disconnected";
    title.style.cssText = "font-weight:700;margin-bottom:4px;color:#5fae87";
    const body = document.createElement("div");
    body.textContent = text;
    const button = document.createElement("button");
    button.textContent = "Rejoin";
    button.style.cssText = "margin-top:10px;padding:7px 18px;border-radius:8px;border:1px solid #3f7f63;background:#1a2822;color:#fff;cursor:pointer";
    button.onclick = function () { location.reload(); };
    box.append(title, body, button);
    document.body.appendChild(box);
  }

  function attach(socket) {
    let opened = false;
    socket.addEventListener("open", function () { opened = true; });
    socket.addEventListener("close", function (event) {
      if (!opened) return;
      const text = xyloraDisconnectText(event.code, event.reason);
      if (text) showDisconnect(text);
    });
    socket.addEventListener("message", function (event) {
      if (typeof event.data !== "string") return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      if (message && message.type === "xylora-listen") {
        event.stopImmediatePropagation();
        window.__xyloraGameSocket = socket;
        window.dispatchEvent(new CustomEvent("xylora-listen", { detail: message }));
        return;
      }
      if (!message || message.type !== "xylora-auth") return;
      event.stopImmediatePropagation();
      if (message.mode === "ok") {
        window.__xyloraGameSocket = socket;
        window.dispatchEvent(new Event("xylora-listen-ready"));
      }
      handleAuth(socket, message);
      if (message.mode === "ok" && message.voice) {
        window.__xyloraVoiceToken = message.voice;
        window.dispatchEvent(new Event("xylora-voice-token"));
      }
      if (message.mode === "ok") {
        [1000, 3000, 6000, 10000, 15000].forEach(function (delay) {
          setTimeout(function () { window.xyloraSyncSkin(true); }, delay);
        });
      }
    });
    socket.addEventListener("close", function () {
      if (window.__xyloraGameSocket === socket) {
        window.__xyloraGameSocket = null;
        window.dispatchEvent(new Event("xylora-listen-off"));
      }
      if (window.__xyloraVoiceToken) {
        window.__xyloraVoiceToken = "";
        window.dispatchEvent(new Event("xylora-voice-off"));
      }
      if (overlayActive && !(overlay && overlay.dataset.final)) hideOverlay();
    });
  }

  function el(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const FONT = "system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
  const SHADOW = "text-shadow:0 2px 12px rgba(0,0,0,.4);";

  // The login page lives in document.body, which is hidden while the game canvas is fullscreen
  function leaveFullscreen() {
    const fs = document.fullscreenElement;
    if (fs && fs !== document.documentElement && fs !== document.body && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  }
  document.addEventListener("fullscreenchange", function () { if (overlayActive) leaveFullscreen(); });

  function hideOverlay() {
    overlayActive = false;
    if (ticker) clearInterval(ticker);
    ticker = null;
    if (overlay) overlay.remove();
    overlay = null;
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = el("div",
      "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;" +
      "justify-content:safe center;padding:24px;box-sizing:border-box;color:#fff;font-family:" + FONT +
      ";font-size:16px;overflow:auto;background:#08121b;");
    const scene = el("div", "position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:0;");
    scene.appendChild(el("div", "position:absolute;inset:-30px;background:url('/apps/g263-splash.png') center/cover no-repeat;filter:blur(9px) brightness(.72);animation:xyloraAuthScene 24s ease-in-out infinite alternate;"));
    scene.appendChild(el("div", "position:absolute;inset:0;background:radial-gradient(ellipse at 50% 35%,transparent,#030a13a8),linear-gradient(145deg,#07142655,#020912b8);"));
    const styles = document.createElement("style");
    styles.textContent = "@keyframes xyloraAuthScene{from{transform:scale(1)}to{transform:scale(1.06)}}" +
      "@keyframes xyloraAuthEnter{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:none}}" +
      "@keyframes xyloraAuthGlow{0%,100%{opacity:.55;transform:translateX(-20%)}50%{opacity:1;transform:translateX(20%)}}" +
      "[data-xylora-auth] .xylora-auth-panel{animation:xyloraAuthEnter .42s cubic-bezier(.2,.8,.2,1) both}" +
      "[data-xylora-auth] .xylora-auth-panel:before{content:'';position:absolute;top:0;left:15%;width:70%;height:2px;background:linear-gradient(90deg,transparent,#a9ddff,transparent);animation:xyloraAuthGlow 5s ease-in-out infinite}" +
      "[data-xylora-auth] input{transition:border-color .2s,box-shadow .2s,background .2s}" +
      "[data-xylora-auth] input:focus{border-color:#9bd9ff!important;box-shadow:0 0 0 3px #79c7ff30,0 8px 24px #0003!important;outline:none}" +
      "[data-xylora-auth] button{transition:filter .2s,transform .15s,box-shadow .2s,border-color .2s}" +
      "[data-xylora-auth] button:hover{transform:translateY(-1px)}" +
      "[data-xylora-auth] button:active{transform:scale(.98)}" +
      "[data-xylora-auth] button:focus-visible{outline:2px solid #c6e8ff;outline-offset:3px}" +
      "@media(prefers-reduced-motion:reduce){[data-xylora-auth] *,[data-xylora-auth] .xylora-auth-panel{animation:none!important;transition:none!important}}";
    scene.appendChild(styles);
    overlay.appendChild(scene);
    overlay.setAttribute("data-xylora-auth", "1");
    document.body.appendChild(overlay);
    overlayActive = true;
    if (document.exitPointerLock) document.exitPointerLock();
    leaveFullscreen();
    return overlay;
  }

  function forestSvg() {
    let trees = "";
    const layers = [
      { y: 100, color: "#0a2214", count: 14, min: 34, max: 52, seed: 3 },
      { y: 100, color: "#0f3019", count: 11, min: 40, max: 62, seed: 7 },
      { y: 100, color: "#164a24", count: 8, min: 46, max: 72, seed: 11 }
    ];
    layers.forEach(function (layer) {
      let seed = layer.seed;
      for (let i = 0; i < layer.count; i++) {
        seed = (seed * 9301 + 49297) % 233280;
        const x = (i + (seed / 233280) * 0.8) * (100 / layer.count);
        const h = layer.min + (seed % 1000) / 1000 * (layer.max - layer.min);
        const w = h * 0.34;
        const top = layer.y - h;
        trees += '<rect x="' + (x - 0.7) + '" y="' + (layer.y - h * 0.28) + '" width="1.4" height="' + (h * 0.3) +
          '" fill="#3b2a18"/>';
        if (i % 3 === 1) {
          trees += '<ellipse cx="' + x + '" cy="' + (top + h * 0.35) + '" rx="' + (w * 0.7) + '" ry="' + (h * 0.3) +
            '" fill="' + layer.color + '"/>';
        } else {
          for (let t = 0; t < 3; t++) {
            const ty = top + t * h * 0.22;
            const tw = w * (0.55 + t * 0.3);
            trees += '<polygon points="' + x + "," + ty + " " + (x - tw) + "," + (ty + h * 0.34) + " " +
              (x + tw) + "," + (ty + h * 0.34) + '" fill="' + layer.color + '"/>';
          }
        }
      }
    });
    let flies = "";
    for (let i = 0; i < 26; i++) {
      const left = (i * 37 + 11) % 100;
      const topPos = 18 + (i * 53) % 62;
      const delay = (i % 9) * 0.7;
      const size = 3 + (i % 3);
      flies += '<i style="position:absolute;left:' + left + '%;top:' + topPos + '%;width:' + size + "px;height:" + size +
        "px;border-radius:50%;background:#d8ff7a;box-shadow:0 0 8px 3px #b7f04a;animation:xyloraFly " +
        (5 + (i % 5)) + "s ease-in-out " + delay + 's infinite;"></i>';
    }
    let leaves = "";
    for (let i = 0; i < 14; i++) {
      leaves += '<b style="position:absolute;top:-6%;left:' + ((i * 71 + 5) % 100) +
        "%;width:10px;height:10px;background:" + (i % 2 ? "#4caf3a" : "#7bc043") +
        ";border-radius:0 80% 0 80%;animation:xyloraLeaf " + (9 + (i % 6) * 2) + "s linear " + (i % 7) * 1.3 +
        's infinite;opacity:.85;"></b>';
    }
    return '<style>@keyframes xyloraFly{0%,100%{transform:translate(0,0);opacity:.2}50%{transform:translate(18px,-22px);opacity:1}}' +
      "@keyframes xyloraLeaf{0%{transform:translate(0,0) rotate(0)}100%{transform:translate(60px,110vh) rotate(540deg)}}</style>" +
      '<div style="position:absolute;top:8%;right:12%;width:70px;height:70px;border-radius:50%;background:#f2f6d0;' +
      'box-shadow:0 0 60px 20px rgba(220,240,160,.25)"></div>' +
      '<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;left:0;bottom:0;width:100%;height:60%">' +
      trees + '<rect x="0" y="97" width="100" height="3" fill="#0a1d10"/></svg>' + flies + leaves;
  }

  function line(parts) {
    const row = el("div", "text-align:center;margin:10px 0;position:relative;z-index:1;" + SHADOW);
    parts.forEach(function (part) {
      row.appendChild(el("span", "color:" + part[1], part[0]));
    });
    return row;
  }

  const EYE_OPEN = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2">' +
    '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3.2"/></svg>';
  const EYE_SHUT = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2">' +
    '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3.2"/>' +
    '<path d="M3 21L21 3"/></svg>';

  function field(labelText, autocomplete) {
    const wrap = el("div", "width:100%;margin-top:16px;");
    const label = el("label", "display:block;margin-bottom:8px;color:#d4e6f4;font-size:13px;font-weight:650;", labelText);
    const row = el("div", "display:flex;align-items:stretch;border:1px solid #789eb75c;border-radius:12px;overflow:hidden;background:#071321b8;transition:border-color .2s,box-shadow .2s;");
    const input = el("input",
      "flex:1;min-width:0;box-sizing:border-box;height:48px;background:transparent;color:#fff;border:0;" +
      "outline:none;padding:0 14px;font:inherit;font-size:16px;");
    input.type = "password";
    input.autocomplete = autocomplete;
    input.maxLength = 64;
    input.setAttribute("data-lpignore", "true");
    input.spellcheck = false;
    input.id = "xylora-password-" + Math.random().toString(36).slice(2);
    label.htmlFor = input.id;
    input.onfocus = function () { row.style.borderColor = "#91cfff"; row.style.boxShadow = "0 0 0 3px #58aaff33"; };
    input.onblur = function () { row.style.borderColor = "#6f9cba80"; row.style.boxShadow = "none"; };
    const eye = el("button",
      "width:50px;height:48px;box-sizing:border-box;cursor:pointer;background:transparent;border:0;" +
      "display:flex;align-items:center;justify-content:center;padding:0;");
    eye.type = "button";
    eye.title = "Show password";
    eye.setAttribute("aria-label", eye.title);
    eye.innerHTML = EYE_SHUT;
    eye.onclick = function () {
      const hide = input.type === "text";
      input.type = hide ? "password" : "text";
      eye.innerHTML = hide ? EYE_SHUT : EYE_OPEN;
      eye.title = hide ? "Show password" : "Hide password";
      eye.setAttribute("aria-label", eye.title);
      input.focus();
    };
    row.appendChild(input);
    row.appendChild(eye);
    wrap.appendChild(label);
    wrap.appendChild(row);
    return { wrap: wrap, input: input };
  }

  function button(text) {
    const btn = el("button",
      "width:100%;min-height:48px;margin-top:14px;cursor:pointer;font:inherit;font-size:15px;font-weight:750;color:#071523;" +
      "background:linear-gradient(135deg,#c1e7ff,#82b9ea);border:0;border-radius:12px;box-shadow:0 8px 24px #378ac63d;", text);
    btn.onmouseenter = function () { btn.style.filter = "brightness(1.12)"; };
    btn.onmouseleave = function () { btn.style.filter = ""; };
    return btn;
  }

  let ticker = null;
  let changeView = false;

  function handleAuth(socket, message) {
    if (ticker) clearInterval(ticker);
    const root = ensureOverlay();
    const scene = root.firstChild;
    root.textContent = "";
    if (scene) root.appendChild(scene);

    if (message.mode === "ok") {
      changeView = false;
      hideOverlay();
      window.__xyloraAuthPassed = true;
      return;
    }
    if (["banned", "locked", "timeout", "unavailable"].includes(message.mode)) {
      root.dataset.final = "1";
      root.appendChild(el("div", "position:relative;z-index:1;max-width:440px;padding:28px;border:1px solid #d88a8a66;border-radius:16px;background:#101b28ed;color:#ffd2d2;font-size:17px;text-align:center;" + SHADOW,
        message.mode === "timeout"
          ? "You ran out of time. Close this and join the server again to retry."
          : (message.error || "Too many wrong tries. Retry in 5 minutes. This is not a ban.")));
      return;
    }

    const register = message.mode === "register";
    const change = !register && changeView;
    if (register) changeView = false;
    const panel = el("div", "position:relative;z-index:1;width:min(440px,100%);box-sizing:border-box;margin:auto;padding:clamp(24px,4vw,38px);border:1px solid #b9dfff38;border-radius:22px;background:linear-gradient(155deg,#152b3ee8,#07111df2);box-shadow:0 28px 80px #000b,inset 0 1px #ffffff18;backdrop-filter:blur(16px);");
    panel.className = "xylora-auth-panel";
    panel.appendChild(el("div", "color:#9ed7ff;font-size:12px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;", "XyloraCraft 26.3"));
    panel.appendChild(el("h1", "margin:12px 0 8px;font-size:clamp(24px,4vw,30px);line-height:1.15;letter-spacing:-.03em;",
      register ? "Create your account" : change ? "Change password" : "Welcome back"));
    panel.appendChild(el("p", "margin:0 0 20px;color:#b9cddd;font-size:14px;line-height:1.55;",
      register ? "Welcome, " + message.name + ". Choose a password to protect your name. You'll need it whenever you join." :
      change ? "Hi, " + message.name + ". Enter your current password and choose a new one." :
      "Hi, " + message.name + ". Enter your password to join the server."));
    root.appendChild(panel);

    const first = field(register ? "Choose a password (at least 6 characters)" : change ? "Your old password" : "Your password",
      register ? "new-password" : "current-password");
    panel.appendChild(first.wrap);
    let second = null;
    let third = null;
    if (register) {
      second = field("Type the same password again", "new-password");
      panel.appendChild(second.wrap);
    } else if (change) {
      second = field("Your new password (at least 6 characters)", "new-password");
      third = field("Type the new password again", "new-password");
      panel.appendChild(second.wrap);
      panel.appendChild(third.wrap);
    }

    const timer = el("div", "margin-top:16px;color:#adc7d9;text-align:center;min-height:20px;font-size:13px;");
    panel.appendChild(timer);
    const errorLine = el("div", "color:#ffb4b4;text-align:center;min-height:20px;font-size:13px;line-height:1.4;",
      message.error || "");
    errorLine.setAttribute("role", "alert");
    panel.appendChild(errorLine);

    const submit = button(register ? "Create Account and Join" : change ? "Change Password and Join" : "Join Server");
    panel.appendChild(submit);

    let deadline = Date.now() + (Number(message.seconds) || 80) * 1000;
    if (!register) {
      const toggle = button(change ? "Back to Log In" : "Change Password");
      toggle.style.background = "transparent";
      toggle.style.color = "#b8dcf5";
      toggle.style.border = "1px solid #80b8de66";
      toggle.style.boxShadow = "none";
      toggle.onclick = function () {
        changeView = !change;
        handleAuth(socket, { mode: "login", name: message.name,
          seconds: Math.max(1, Math.ceil((deadline - Date.now()) / 1000)) });
      };
      panel.appendChild(toggle);
    }
    function tick() {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      timer.textContent = left + " seconds left to " + (register ? "create your password" : "log in") + ".";
      timer.style.color = left <= 10 ? "#ffb4b4" : "#adc7d9";
    }
    tick();
    ticker = setInterval(tick, 1000);

    function send() {
      if (socket.readyState !== 1) return;
      errorLine.textContent = "";
      const payload = { type: "xylora-auth-submit", password: first.input.value };
      if (register) payload.confirm = second.input.value;
      if (change) {
        payload.change = true;
        payload.newPassword = second.input.value;
        payload.confirm = third.input.value;
        if (second.input.value !== third.input.value) {
          errorLine.textContent = "The two new passwords are different. Type the same one in both boxes.";
          return;
        }
        if (second.input.value.length < 6) {
          errorLine.textContent = "Your new password is too short. Use at least 6 characters.";
          return;
        }
      }
      if (register && first.input.value !== second.input.value) {
        errorLine.textContent = "The two passwords are different. Type the same one in both boxes.";
        return;
      }
      if (register && first.input.value.length < 6) {
        errorLine.textContent = "Your password is too short. Use at least 6 characters.";
        return;
      }
      socket.send(JSON.stringify(payload));
    }
    submit.onclick = send;
    const order = [first.input, second && second.input, third && third.input].filter(Boolean);
    order.forEach(function (input, i) {
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          if (order[i + 1]) order[i + 1].focus();
          else send();
        }
      });
    });
    setTimeout(function () { first.input.focus(); }, 50);
  }
})();
