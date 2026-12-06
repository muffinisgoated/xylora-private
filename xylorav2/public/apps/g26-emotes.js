function xyloraEmoteSelection(x, y, count) {
  if (!count || Math.hypot(x, y) < 38) return -1;
  const angle = (Math.atan2(y, x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
  return Math.round(angle / (Math.PI * 2 / count)) % count;
}

function xyloraEmotePages(catalog) {
  const pages = [];
  for (const category of ["Dances", "Gestures"]) {
    const group = catalog.filter(item => (item.category || "Gestures") === category);
    for (let start = 0; start < group.length; start += 7) {
      const items = group.slice(start, start + 7);
      while (items.length < 7) items.push(null);
      pages.push({ category, number: start / 7 + 1, total: Math.ceil(group.length / 7),
        items: [...items, { id: "stop", name: "Stop" }] });
    }
  }
  return pages;
}

(function () {
  "use strict";
  let host, root, wheel, cursor, caption, buttons = [];
  let items = [], open = false, selected = -1, x = 0, y = 0;
  let pages = [], pageIndex = 0;
  let request = null;
  let noticeTimer = null;

  function create() {
    if (host) return;
    host = document.createElement("div");
    host.id = "xylora-emotes";
    host.style.cssText = "position:fixed;inset:0;z-index:2147482400;pointer-events:none";
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      :host{font:13px system-ui,sans-serif;color:#fff}
      [hidden]{display:none!important}
      .wheel{position:absolute;left:50%;top:50%;width:340px;height:340px;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle,#10172af5 0 23%,#1b274be8 24% 100%);border:2px solid #8bbaff55;box-shadow:0 20px 80px #0009,0 0 45px #5297ff25;animation:appear .16s ease-out}
      @keyframes appear{from{opacity:0;transform:translate(-50%,-50%) scale(.9)}}
      button{position:absolute;left:50%;top:50%;width:94px;height:80px;margin:-40px -47px;border:1px solid transparent;border-radius:17px;background:#ffffff08;color:#e8edf5;font:600 12px system-ui;display:grid;place-content:center;gap:6px}
      button{transition:background .12s,border-color .12s,box-shadow .12s}
      button.selected{background:#72aaff45;border-color:#a5d4ff;color:#fff;box-shadow:0 0 24px #69a5ff55}
      button:disabled{opacity:.16}
      button.dance svg{transform-origin:50% 70%;animation:groove 1s ease-in-out infinite alternate}
      button.dance:nth-of-type(even) svg{animation-direction:alternate-reverse}
      @keyframes groove{from{transform:rotate(-12deg) translateY(1px)}to{transform:rotate(12deg) translateY(-3px)}}
      svg{width:30px;height:30px;margin:auto;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
      .caption{position:absolute;left:50%;top:50%;width:110px;transform:translate(-50%,-50%);text-align:center;color:#c7d1df;font-size:12px;line-height:1.6}
      .caption b{display:block;font-size:14px;color:#fff}
      .hint{position:absolute;left:50%;top:calc(50% + 184px);transform:translateX(-50%);white-space:nowrap;text-align:center;color:#d4dcea;text-shadow:0 1px 5px #000;font-size:12px;line-height:1.7}
      .pages{display:block;font-weight:700;color:#bad8ff}
      .cursor{position:absolute;left:50%;top:50%;width:9px;height:9px;margin:-4.5px;border:1px solid #fff;border-radius:50%;background:#a0efc7;box-shadow:0 0 10px #000}
      .notice{position:absolute;left:50%;bottom:18%;transform:translateX(-50%);max-width:min(500px,85vw);padding:12px 18px;border-radius:12px;background:#111923ed;border:1px solid #ffffff30;text-align:center;line-height:1.5}
      @media(max-height:430px){.wheel{scale:.82}.hint{top:calc(50% + 151px)}}
      @media(prefers-reduced-motion:reduce){.wheel,button.dance svg{animation:none}button{transition:none}}
    </style><div class="wheel" role="dialog" aria-label="Emote wheel" hidden>
      <div class="caption"><b>Emotes</b><span>Loading...</span></div>
      <div class="cursor"></div></div>
      <div class="hint" hidden><span class="pages"></span>Scroll / Q / E: change list &middot; release B: emote &middot; Esc: cancel</div>
      <div class="notice" role="status" hidden></div>`;
    wheel = root.querySelector(".wheel");
    caption = root.querySelector(".caption");
    cursor = root.querySelector(".cursor");
    document.body.appendChild(host);
  }

  function notice(text) {
    create();
    const node = root.querySelector(".notice");
    node.textContent = text;
    node.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { node.hidden = true; }, 7000);
  }

  async function action(op, id) {
    const token = window.__xyloraVoiceToken;
    if (!token) throw new Error("Join the Minecraft server first.");
    const response = await fetch("/api/mc-emotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, op, ...(id ? { id } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000)
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Emotes are unavailable.");
    if (window.__xyloraVoiceToken !== token) throw new Error("The Minecraft connection changed.");
    return body;
  }

  function render() {
    buttons.forEach(button => button.remove());
    buttons = [];
    items.forEach((item, i) => {
      const button = document.createElement("button");
      const angle = i * Math.PI * 2 / items.length - Math.PI / 2;
      button.style.transform = `translate(${Math.cos(angle) * 116}px,${Math.sin(angle) * 116}px)`;
      button.disabled = !item;
      if (item?.id.startsWith("dance_")) button.className = "dance";
      button.innerHTML = item?.id === "stop"
        ? '<svg viewBox="0 0 32 32"><rect x="8" y="8" width="16" height="16" rx="3"/></svg>'
        : '<svg viewBox="0 0 32 32"><circle cx="16" cy="6" r="3"/><path d="M16 10v10m0-7-7-5m7 5 8-8m-8 15-6 8m6-8 6 8"/></svg>';
      const label = document.createElement("span");
      label.textContent = item?.name || "";
      button.appendChild(label);
      button.setAttribute("aria-label", item?.name || "Empty slot");
      wheel.appendChild(button);
      buttons.push(button);
    });
    const page = pages[pageIndex];
    root.querySelector(".pages").textContent = `${page.category} ${page.number}/${page.total}  |  List ${pageIndex + 1}/${pages.length}`;
    updateSelection();
  }

  function changePage(direction) {
    if (pages.length < 2) return;
    pageIndex = (pageIndex + direction + pages.length) % pages.length;
    items = pages[pageIndex].items;
    x = y = 0;
    render();
  }

  function updateSelection() {
    selected = xyloraEmoteSelection(x, y, items.length);
    buttons.forEach((button, i) => {
      button.classList.toggle("selected", i === selected && !!items[i]);
      button.setAttribute("aria-pressed", String(i === selected && !!items[i]));
    });
    caption.querySelector("b").textContent = items[selected]?.name || pages[pageIndex]?.category || "Emotes";
    caption.querySelector("span").textContent = items[selected] ? "Release B" : "Aim to select";
    cursor.style.transform = `translate(${x}px,${y}px)`;
  }

  function close(play) {
    if (!open) return;
    const item = play && selected >= 0 ? items[selected] : null;
    open = false;
    request = null;
    wheel.hidden = true;
    root.querySelector(".hint").hidden = true;
    if (item) {
      action(item.id === "stop" ? "stop" : "play", item.id === "stop" ? undefined : item.id)
        .catch(error => notice(error.message));
    }
  }

  async function show() {
    create();
    items = [];
    pages = [];
    buttons.forEach(button => button.remove());
    buttons = [];
    open = true;
    selected = -1;
    x = y = 0;
    wheel.hidden = false;
    root.querySelector(".hint").hidden = false;
    cursor.style.transform = "none";
    caption.querySelector("b").textContent = "Emotes";
    caption.querySelector("span").textContent = "Loading...";
    const current = {};
    request = current;
    try {
      const body = await action("catalog");
      if (!open || request !== current) return;
      if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 32
          || body.items.some(item => !item || typeof item.name !== "string"
            || (item.category && !["Dances", "Gestures"].includes(item.category))
            || !/^[a-z][a-z0-9_]{0,31}$/.test(item.id))) {
        throw new Error("The server returned an invalid emote list.");
      }
      pages = xyloraEmotePages(body.items);
      pageIndex = 0;
      items = pages[pageIndex].items;
      render();
    } catch (error) {
      if (!open || request !== current) return;
      close(false);
      notice(error.message);
    }
  }

  window.addEventListener("keydown", event => {
    if (open) {
      if (event.code === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        close(false);
      } else if (event.code === "KeyB") {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (["KeyQ", "KeyE", "ArrowLeft", "ArrowRight", "Tab"].includes(event.code)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) changePage(["KeyQ", "ArrowLeft"].includes(event.code) || event.shiftKey ? -1 : 1);
      }
      return;
    }
    if (event.code !== "KeyB" || event.repeat || event.ctrlKey || event.altKey || event.metaKey
        || !document.pointerLockElement || !window.__xyloraVoiceToken) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    show();
  }, true);
  window.addEventListener("keyup", event => {
    if (!open || event.code !== "KeyB") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close(true);
  }, true);
  window.addEventListener("mousemove", event => {
    if (!open) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    x += event.movementX;
    y += event.movementY;
    const radius = Math.hypot(x, y);
    if (radius > 144) {
      x *= 144 / radius;
      y *= 144 / radius;
    }
    if (items.length) updateSelection();
  }, true);
  window.addEventListener("wheel", event => {
    if (!open) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.deltaY) changePage(event.deltaY > 0 ? 1 : -1);
  }, { capture: true, passive: false });
  window.addEventListener("blur", () => close(false));
  document.addEventListener("visibilitychange", () => { if (document.hidden) close(false); });
  document.addEventListener("pointerlockchange", () => { if (!document.pointerLockElement) close(false); });
  window.addEventListener("xylora-voice-off", () => { close(false); items = []; });
})();
