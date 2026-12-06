(function () {
  "use strict";

  const shell = document.documentElement.hasAttribute("data-xylora-ad-shell");
  if (!shell) {
    try {
      for (let parent = window.parent; parent !== window; parent = parent.parent) {
        if (parent.document.documentElement.hasAttribute("data-xylora-ad-shell")) return;
        if (parent === parent.parent) break;
      }
    } catch (error) {
      console.warn("Unable to check the parent advertising context:", error);
    }
  }

  const listingPages = new Set(["/home.html", "/study.html", "/apps.html", "/settings.html", "/cloud.html"]);
  const adsterraSessionCookie = "xylora_adsterra_loaded";
  let allowed = false;
  let page = shell ? "/home.html" : location.pathname;
  let protectedContent = false;
  let adScript = null;
  let adScriptDocument = null;
  let widgetFrame = null;
  let widgetOverlay = null;
  let validationVersion = 0;
  const canShowAds = () => allowed && !protectedContent && listingPages.has(page);

  function removeWidget() {
    if (widgetFrame) widgetFrame.remove();
    if (widgetOverlay) widgetOverlay.remove();
    widgetFrame = null;
    widgetOverlay = null;
  }

  function updateWidget() {
    if (!canShowAds()) {
      removeWidget();
      return;
    }
    if (widgetFrame) return;
    const frame = document.createElement("iframe");
    frame.title = "Spotify Stats";
    frame.style.cssText = "position:fixed;z-index:999999;left:0;bottom:0;width:min(330px,100vw);height:200px;border:0;background:transparent;pointer-events:none;visibility:hidden";
    frame.srcdoc = '<!doctype html><html><head><style>html,body{margin:0;background:transparent}html body .pp-banner-iframe.show,html body .pp-banner-partner.show{transform:none!important;transition:none!important}</style></head><body><script src="https://cdn.jsdelivr.net/gh/docklib/v2@master/partner-9e801bab.js" data-w-bottom="10px" data-w-left="10px" async onerror="console.error(\'Spotify Stats widget could not load.\')"><\/script></body></html>';
    frame.addEventListener("load", () => {
      if (frame !== widgetFrame) return;
      const doc = frame.contentDocument;
      if (!doc) {
        console.error("Spotify Stats widget frame is inaccessible.");
        return;
      }
      let videoClosed = false;
      doc.addEventListener("click", event => {
        if (event.target instanceof frame.contentWindow.Element && event.target.closest(".pp-banner-close-button")) {
          videoClosed = true;
          frame.style.visibility = "hidden";
          frame.style.pointerEvents = "none";
        }
      }, true);
      const resize = () => {
        const popup = doc.querySelector(".pp-popup-backdrop");
        const banner = videoClosed ? null : doc.querySelector(".pp-banner-iframe.show, .pp-banner-partner.show");
        const overlay = doc.querySelector("#pp-ol, #pp-ol2");
        if (overlay && !widgetOverlay) {
          widgetOverlay = document.createElement("div");
          widgetOverlay.style.cssText = "position:fixed;inset:5%;z-index:1000000;cursor:pointer;background:rgba(0,0,0,.01)";
          widgetOverlay.addEventListener("mousedown", event => {
            event.preventDefault();
            event.stopImmediatePropagation();
            const target = doc.querySelector("#pp-ol, #pp-ol2");
            if (target) target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
          }, true);
          document.body.appendChild(widgetOverlay);
        } else if (!overlay && widgetOverlay) {
          widgetOverlay.remove();
          widgetOverlay = null;
        }
        frame.style.width = popup ? "100vw" : "min(330px,100vw)";
        frame.style.height = popup ? "100dvh" : "200px";
        frame.style.pointerEvents = popup || banner ? "auto" : "none";
        frame.style.visibility = popup || banner ? "visible" : "hidden";
        if (popup || !banner) {
          frame.style.clipPath = "none";
          return;
        }
        const rounded = (rect, radius) => {
          const x = rect.left, y = rect.top, w = rect.width, h = rect.height;
          const r = Math.min(radius, w / 2, h / 2);
          return `M ${x+r} ${y} H ${x+w-r} Q ${x+w} ${y} ${x+w} ${y+r} V ${y+h-r} Q ${x+w} ${y+h} ${x+w-r} ${y+h} H ${x+r} Q ${x} ${y+h} ${x} ${y+h-r} V ${y+r} Q ${x} ${y} ${x+r} ${y} Z`;
        };
        const close = banner.querySelector(".pp-banner-close-button");
        const shapes = [rounded(banner.getBoundingClientRect(), 8)];
        if (close) shapes.push(rounded(close.getBoundingClientRect(), 20));
        frame.style.clipPath = `path("${shapes.join(" ")}")`;
      };
      let animationFrame = 0;
      const refresh = () => {
        cancelAnimationFrame(animationFrame);
        const until = performance.now() + 500;
        const tick = () => {
          if (!frame.isConnected) return;
          resize();
          if (performance.now() < until) animationFrame = requestAnimationFrame(tick);
        };
        tick();
      };
      new MutationObserver(refresh).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
      frame.contentWindow.addEventListener("resize", refresh);
      refresh();
    }, { once: true });
    widgetFrame = frame;
    document.body.appendChild(frame);
  }

  function updateAdsterra() {
    if (!canShowAds()) return;
    if (document.cookie.split("; ").some(cookie => cookie === adsterraSessionCookie + "=1")) return;

    let targetDocument = document;
    if (shell) {
      const browserFrame = document.getElementById("browser");
      targetDocument = browserFrame?.contentDocument;
      if (!targetDocument || targetDocument.location.pathname !== page) return;
    }
    if (adScriptDocument === targetDocument && adScript?.isConnected) return;

    adScript = targetDocument.createElement("script");
    adScript.setAttribute("data-cfasync", "false");
    adScript.src = "https://abscloud.org/1/d72636e4a5a9ceffade2057369bbeac6";
    adScript.addEventListener("error", () => {
      document.cookie = adsterraSessionCookie + "=; Max-Age=0; path=/; SameSite=Lax";
      console.error("Adsterra popunder script could not load.");
    }, { once: true });
    adScriptDocument = targetDocument;
    document.cookie = adsterraSessionCookie + "=1; path=/; SameSite=Lax";
    targetDocument.body.appendChild(adScript);
  }

  window.xyloraAds = {
    refreshAdFree() { start(); },
    setPage(path, protectedMode, refresh = false) {
      if (page !== path || refresh) {
        removeWidget();
      }
      page = path;
      protectedContent = Boolean(protectedMode);
      updateAdsterra();
      updateWidget();
    },
    setProtected(protectedMode) {
      protectedContent = Boolean(protectedMode);
      updateAdsterra();
      updateWidget();
    }
  };

  async function start() {
    const version = ++validationVersion;
    allowed = false;
    removeWidget();
    let key;
    let validatedKey;
    try {
      key = localStorage.getItem("adFreeKey");
      validatedKey = localStorage.getItem("adFreeKeyValidated");
    }
    catch (error) { console.warn("Unable to read ad-free status:", error); }
    if (key) {
      if (validatedKey === key) return;
      try {
        const response = await fetch("/validate-key", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key })
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const result = await response.json();
        if (version !== validationVersion) return;
        if (result.success) {
          localStorage.setItem("adFreeKeyValidated", key);
          return;
        }
        localStorage.removeItem("adFreeKey");
        localStorage.removeItem("adFreeKeyValidated");
      } catch (error) {
        if (version !== validationVersion) return;
        console.warn("Unable to validate ad-free status; showing ads until validation succeeds:", error);
      }
    }
    if (version !== validationVersion) return;
    allowed = true;
    updateAdsterra();
    updateWidget();
  }

  window.addEventListener("storage", event => {
    if (event.key === "adFreeKey" || event.key === "adFreeKeyValidated" || event.key === null) start();
  });
  window.addEventListener("xylora:ad-free-changed", start);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
