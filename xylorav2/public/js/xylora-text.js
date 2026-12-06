/* xylora text animations (gsap)
 * - per-letter reveal for logos / headings
 * - letter hover pop on the logo
 * - scramble-decode for loading text swaps
 * - typewriter search placeholder (home)
 * Requires gsap.min.js + ScrambleTextPlugin.min.js loaded first.
 */
(function () {
  if (!window.gsap) return;
  if (window.ScrambleTextPlugin) gsap.registerPlugin(ScrambleTextPlugin);

  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var SNAP = "expo.out";      // the snappy ease used everywhere
  var POP = "back.out(2.4)";
  var CHARS = "abcdefghijklmnopqrstuvwxyz";

  // wrap every character of an element's text in a span, keeping child elements (like <em>)
  function split(el) {
    if (el._xtChars) return el._xtChars;
    var chars = [];
    el.setAttribute("aria-label", el.textContent.trim());
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          Array.from(n.textContent).forEach(function (ch) {
            if (/\s/.test(ch)) { frag.appendChild(document.createTextNode(ch)); return; }
            var s = document.createElement("span");
            s.className = "xt-c";
            s.setAttribute("aria-hidden", "true");
            s.style.cssText = "display:inline-block;will-change:transform";
            s.textContent = ch;
            frag.appendChild(s);
            chars.push(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) walk(n);
      });
    })(el);
    el._xtChars = chars;
    return chars;
  }

  // letters spring up from below with a slight tilt, staggered from the left
  function reveal(el, opts) {
    opts = opts || {};
    var chars = split(el);
    if (reduce || !chars.length) return gsap.set(chars, { clearProps: "all" });
    return gsap.fromTo(chars,
      { yPercent: 110, rotationZ: 8, opacity: 0, filter: "blur(6px)" },
      {
        yPercent: 0, rotationZ: 0, opacity: 1, filter: "blur(0px)",
        duration: opts.duration || 0.9,
        ease: SNAP,
        stagger: { each: opts.stagger || 0.045, from: opts.from || "start" },
        delay: opts.delay || 0,
        clearProps: "filter,rotationZ"
      });
  }

  // letters jump when the pointer passes over them
  function hoverPop(el) {
    if (reduce || el._xtHover) return;
    el._xtHover = true;
    split(el).forEach(function (c) {
      c.addEventListener("pointerenter", function () {
        gsap.timeline({ overwrite: "auto" })
          .to(c, { yPercent: -28, scale: 1.18, duration: 0.14, ease: "power3.out" })
          .to(c, { yPercent: 0, scale: 1, duration: 0.55, ease: POP });
      });
    });
  }

  // decode text into place. returns the tween.
  function scramble(el, text, opts) {
    opts = opts || {};
    if (reduce || !window.ScrambleTextPlugin) { el.textContent = text; return null; }
    return gsap.to(el, {
      duration: opts.duration || 0.55,
      ease: "power2.out",
      overwrite: "auto",
      scrambleText: { text: text, chars: opts.chars || CHARS, speed: opts.speed || 0.9, revealDelay: 0.05, tweenLength: false }
    });
  }

  // swap a status label (loading... -> almost done...) with a decode + tiny slide
  function swap(el, text) {
    if (el.textContent === text && !el._xtBusy) return;
    if (reduce) { el.textContent = text; return; }
    gsap.fromTo(el, { y: 6, opacity: 0.4 }, { y: 0, opacity: 1, duration: 0.45, ease: SNAP, overwrite: "auto" });
    scramble(el, text, { duration: 0.5 });
  }

  // type a rotating set of hints into an input placeholder
  function typePlaceholder(input, hints) {
    if (reduce || !input || !hints.length) return;
    var i = 0, state = { n: 0 }, tl;
    function next() {
      var hint = hints[i++ % hints.length];
      state.n = 0;
      tl = gsap.timeline({ onComplete: function () { gsap.delayedCall(1.8, next); } });
      tl.to(state, {
        n: hint.length, duration: Math.max(0.5, hint.length * 0.035), ease: "power2.out",
        onUpdate: function () { input.placeholder = hint.slice(0, Math.round(state.n)) + (state.n < hint.length ? "|" : ""); }
      }).to(state, {
        n: 0, duration: 0.3, delay: 1.6, ease: "power3.in",
        onUpdate: function () { input.placeholder = hint.slice(0, Math.round(state.n)) + "|"; }
      });
    }
    input.addEventListener("focus", function () { if (tl) tl.kill(); gsap.killTweensOf(state); input.placeholder = hints[0]; }, { once: true });
    next();
  }

  // headings that appear later (settings cards, overlays) reveal when first seen
  function observeHeadings(root) {
    if (reduce || !("IntersectionObserver" in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        reveal(e.target, { duration: 0.7, stagger: 0.03 });
      });
    }, { threshold: 0.4 });
    (root || document).querySelectorAll("h2").forEach(function (h) {
      if (h.children.length || h._xtChars) return; // plain-text headings only
      split(h).forEach(function (c) { c.style.opacity = 0; });
      io.observe(h);
    });
  }

  function init() {
    document.querySelectorAll(".logo, h1").forEach(function (el, i) {
      reveal(el, { delay: 0.05 + i * 0.1 });
      hoverPop(el);
    });
    document.querySelectorAll(".sub").forEach(function (el, i) {
      if (el.children.length) return;
      reveal(el, { delay: 0.35, stagger: 0.03 });
    });
    observeHeadings();
  }

  window.XyloraText = {
    split: split, reveal: reveal, hoverPop: hoverPop, scramble: scramble, swap: swap,
    typePlaceholder: typePlaceholder, observeHeadings: observeHeadings, SNAP: SNAP
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
