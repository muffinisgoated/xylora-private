(function () {
  "use strict";

  function lockEscape() {
    if (document.fullscreenElement && navigator.keyboard && navigator.keyboard.lock) {
      navigator.keyboard.lock().catch(function (error) {
        console.warn("Unable to keep Escape in the game:", error);
      });
    }
  }
  document.addEventListener("fullscreenchange", lockEscape);
  lockEscape();

  var lockedCanvas = null;
  var lastEscape = 0;
  var programmaticUnlock = false;
  var exitPointerLock = document.exitPointerLock;

  if (exitPointerLock) {
    document.exitPointerLock = function () {
      if (document.pointerLockElement) programmaticUnlock = true;
      return exitPointerLock.apply(document, arguments);
    };
  }
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && event.isTrusted) lastEscape = Date.now();
  }, true);
  document.addEventListener("pointerlockchange", function () {
    if (document.pointerLockElement) {
      lockedCanvas = document.pointerLockElement;
      programmaticUnlock = false;
      return;
    }
    var canvas = lockedCanvas;
    lockedCanvas = null;
    var releasedByGame = programmaticUnlock;
    programmaticUnlock = false;
    if (!canvas || releasedByGame || !document.hasFocus() || document.hidden
        || Date.now() - lastEscape < 500) return;
    window.setTimeout(function () {
      if (document.pointerLockElement || !document.hasFocus() || Date.now() - lastEscape < 500) return;
      ["keydown", "keyup"].forEach(function (type) {
        canvas.dispatchEvent(new KeyboardEvent(type, {
          key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true
        }));
      });
    }, 0);
  });
})();
