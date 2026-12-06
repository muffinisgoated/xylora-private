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
  function parse(bytes) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), pos = 0, dec = new TextDecoder();
    function str() { var n = view.getUint16(pos); pos += 2; var t = dec.decode(bytes.subarray(pos, pos + n)); pos += n; return t; }
    function val(type) {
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
        case 9: var t = view.getInt8(pos++); n = view.getInt32(pos); pos += 4; v = []; for (i = 0; i < n; i++) v.push(val(t)); return v;
        case 10: v = {}; for (;;) { var tt = view.getInt8(pos++); if (tt === 0) return v; var name = str(); v[name] = val(tt); }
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
      var name = profileName(), x = new XMLHttpRequest();
      x.open("GET", "/mcskins/profile-head.bin?v=1", false);
      x.overrideMimeType("text/plain; charset=x-user-defined");
      x.send();
      if (x.status === 200) {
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
  } catch (e) { /* storage unavailable: the game keeps its own list */ }

  var lastSkinSync = "";
  window.xyloraSyncSkin = function (force) {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var prof = parse(unb64(raw)), name = prof.username;
      if (!name) return;
      var body = { name: name };
      var skin = prof.customSkin >= 0 && prof.skins ? prof.skins[prof.customSkin] : null;
      var preset = typeof prof.presetSkin === "number" ? prof.presetSkin : -1;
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
  function map(u) {
    var m = RE.exec(String(u && u.url ? u.url : u));
    return m ? location.origin + "/mcskins/" + m[1].toLowerCase() + ".png" : null;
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

  function blockGameKeys(event) {
    if (!overlayActive) return;
    if (overlay && overlay.contains(event.target)) event.stopImmediatePropagation();
  }
  ["keydown", "keyup", "keypress", "input"].forEach(function (type) {
    window.addEventListener(type, blockGameKeys, true);
  });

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

  function attach(socket) {
    socket.addEventListener("message", function (event) {
      if (typeof event.data !== "string") return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      if (!message || message.type !== "xylora-auth") return;
      event.stopImmediatePropagation();
      handleAuth(socket, message);
      if (message.mode === "ok") {
        [1000, 3000, 6000, 10000, 15000].forEach(function (delay) {
          setTimeout(function () { window.xyloraSyncSkin(true); }, delay);
        });
      }
    });
    socket.addEventListener("close", function () {
      if (overlayActive && !(overlay && overlay.dataset.final)) hideOverlay();
    });
  }

  function el(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const FONT = "'Minecraft','Press Start 2P','VT323','Courier New',monospace";
  const SHADOW = "text-shadow:2px 2px 0 #3f3f3f;";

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
    if (overlay) overlay.remove();
    overlay = null;
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = el("div",
      "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;" +
      "color:#fff;font-family:" + FONT + ";font-size:18px;overflow:auto;" +
      "background:#000 url('/apps/xyloracraft-auth-bg.jpg') center/cover no-repeat;");
    const scene = el("div", "position:fixed;inset:0;pointer-events:none;z-index:0;background:rgba(0,0,0,.45);");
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
    const wrap = el("div", "width:min(756px,86vw);margin-top:14px;position:relative;z-index:1;");
    wrap.appendChild(el("div", "margin-bottom:6px;" + SHADOW, labelText));
    const row = el("div", "display:flex;align-items:stretch;");
    const input = el("input",
      "flex:1;min-width:0;box-sizing:border-box;height:50px;background:#000;color:#fff;border:2px solid #a0a0a0;" +
      "border-right:0;outline:none;padding:0 12px;font:inherit;font-size:20px;letter-spacing:2px;");
    input.type = "text";
    input.autocomplete = "off";
    input.maxLength = 64;
    input.setAttribute("data-lpignore", "true");
    input.spellcheck = false;
    const eye = el("button",
      "width:56px;height:50px;box-sizing:border-box;cursor:pointer;background:#707070;border:2px solid;" +
      "border-color:#bdbdbd #383838 #383838 #bdbdbd;display:flex;align-items:center;justify-content:center;padding:0;");
    eye.type = "button";
    eye.title = "Hide password";
    eye.innerHTML = EYE_OPEN;
    eye.onclick = function () {
      const hide = input.type === "text";
      input.type = hide ? "password" : "text";
      eye.innerHTML = hide ? EYE_SHUT : EYE_OPEN;
      eye.title = hide ? "Show password" : "Hide password";
      input.focus();
    };
    row.appendChild(input);
    row.appendChild(eye);
    wrap.appendChild(row);
    return { wrap: wrap, input: input };
  }

  function button(text) {
    const btn = el("button",
      "width:min(500px,70vw);height:46px;margin-top:14px;cursor:pointer;position:relative;z-index:1;font:inherit;font-size:20px;color:#e0e0e0;" +
      "background:#707070;border:2px solid;border-color:#bdbdbd #383838 #383838 #bdbdbd;" + SHADOW, text);
    btn.onmouseenter = function () { btn.style.background = "#7f8fb0"; };
    btn.onmouseleave = function () { btn.style.background = "#707070"; };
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
      root.appendChild(el("div", "position:relative;z-index:1;margin-top:30vh;color:#ff5555;font-size:22px;text-align:center;" + SHADOW,
        message.mode === "timeout"
          ? "You ran out of time. Close this and join the server again to retry."
          : (message.error || "Too many wrong tries. Retry in 5 minutes. This is not a ban.")));
      return;
    }

    const register = message.mode === "register";
    const change = !register && changeView;
    if (register) changeView = false;
    const titleRow = el("div", "position:relative;z-index:1;display:flex;align-items:center;gap:20px;margin-top:20px;" + SHADOW);
    titleRow.appendChild(el("span", "color:#ffcc33;font-size:22px;",
      register ? "Create Your Password" : change ? "Change Password" : "Log In"));
    const warn = el("span",
      "display:inline-block;width:44px;height:44px;line-height:44px;text-align:center;background:#707070;" +
      "border:2px solid;border-color:#bdbdbd #383838 #383838 #bdbdbd;color:#ffcc33;font-size:26px;", "\u26A0");
    titleRow.appendChild(warn);
    root.appendChild(titleRow);

    const intro = el("div", "margin-top:56px;position:relative;z-index:1;");
    intro.appendChild(line([["Welcome, ", "#ffcc33"], [message.name + "!", "#ffffff"]]));
    if (register) {
      intro.appendChild(line([["This is your first time here.", "#ffcc33"]]));
      intro.appendChild(line([["Pick a ", "#ffcc33"], ["password", "#55ffff"],
        [" so nobody else can use your name.", "#ffcc33"]]));
      intro.appendChild(line([["Remember it! You will need it every time you join.", "#ffcc33"]]));
    } else if (change) {
      intro.appendChild(line([["Type your ", "#ffcc33"], ["old password", "#55ffff"],
        [" and then pick a new one.", "#ffcc33"]]));
      intro.appendChild(line([["You will be logged in after it is changed.", "#ffcc33"]]));
    } else {
      intro.appendChild(line([["This name already has a password.", "#ffcc33"]]));
      intro.appendChild(line([["Type your ", "#ffcc33"], ["password", "#55ffff"],
        [" below to join.", "#ffcc33"]]));
    }
    root.appendChild(intro);

    const first = field(register ? "Choose a password (at least 6 characters)" : change ? "Your old password" : "Your password",
      register ? "new-password" : "current-password");
    root.appendChild(first.wrap);
    let second = null;
    let third = null;
    if (register) {
      second = field("Type the same password again", "new-password");
      root.appendChild(second.wrap);
    } else if (change) {
      second = field("Your new password (at least 6 characters)", "new-password");
      third = field("Type the new password again", "new-password");
      root.appendChild(second.wrap);
      root.appendChild(third.wrap);
    }

    const timer = el("div", "position:relative;z-index:1;margin-top:12px;color:#ff5555;text-align:center;min-height:26px;" + SHADOW);
    root.appendChild(timer);
    const errorLine = el("div", "position:relative;z-index:1;color:#ff5555;text-align:center;min-height:24px;" + SHADOW,
      message.error || "");
    root.appendChild(errorLine);

    const submit = button(register ? "Create Account and Join" : change ? "Change Password and Join" : "Join Server");
    root.appendChild(submit);

    let deadline = Date.now() + (Number(message.seconds) || 80) * 1000;
    if (!register) {
      const toggle = button(change ? "Back to Log In" : "Change Password");
      toggle.onclick = function () {
        changeView = !change;
        handleAuth(socket, { mode: "login", name: message.name,
          seconds: Math.max(1, Math.ceil((deadline - Date.now()) / 1000)) });
      };
      root.appendChild(toggle);
    }
    function tick() {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      timer.textContent = "Hurry! " + left + " seconds left to " + (register ? "create your password" : "log in") + ".";
      const flash = left % 10 === 0 || left <= 10;
      timer.style.color = flash && left % 2 === 0 ? "#ffffff" : "#ff5555";
      timer.style.fontSize = left <= 10 ? "22px" : "18px";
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
