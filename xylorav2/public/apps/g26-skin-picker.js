(function () {
  "use strict";
  var style = document.createElement("style");
  style.textContent = [
    "#xskin-open{position:fixed;z-index:10001;right:12px;top:12px;padding:8px 13px;border:1px solid #ffffff50;border-radius:8px;background:#172b3de8;color:#fff;font:600 13px system-ui;cursor:pointer}",
    "#xskin-open:hover{background:#28516b} #xskin-open[hidden],#xskin-dialog[hidden]{display:none}",
    "#xskin-dialog{position:fixed;z-index:10002;inset:0;display:grid;place-items:center;background:#000b;font:14px system-ui;color:#fff}",
    "#xskin-panel{width:min(380px,calc(100vw - 32px));padding:20px;border:1px solid #ffffff40;border-radius:12px;background:#172534;box-shadow:0 12px 50px #000b}",
    "#xskin-panel h2{margin:0 0 10px;font-size:20px} #xskin-panel p{line-height:1.5;color:#d0dbe5} #xskin-panel select{width:100%;padding:10px;color:#fff;background:#263a4b;border:1px solid #ffffff60;border-radius:6px}",
    "#xskin-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px} #xskin-actions button{padding:9px 14px;border:0;border-radius:6px;cursor:pointer;font:600 14px system-ui} #xskin-apply{background:#9cd77e;color:#10200c} #xskin-cancel{background:#41576a;color:#fff} #xskin-error{color:#ffb7b7!important}"
  ].join("\n");
  document.head.appendChild(style);
  var button = document.createElement("button");
  button.id = "xskin-open";
  button.type = "button";
  button.textContent = "Skins";
  button.setAttribute("aria-label", "Choose your skin");
  var dialog = document.createElement("div");
  dialog.id = "xskin-dialog";
  dialog.hidden = true;
  dialog.innerHTML = '<div id="xskin-panel" role="dialog" aria-modal="true" aria-labelledby="xskin-title"><h2 id="xskin-title">Choose your skin</h2><p>Select a saved skin. Applying it reloads the game and disconnects you from the server.</p><label for="xskin-list">Skin</label><select id="xskin-list"></select><p>Imported skins in your profile appear here too.</p><p id="xskin-error" role="alert" hidden></p><div id="xskin-actions"><button type="button" id="xskin-cancel">Cancel</button><button type="button" id="xskin-apply">Apply and reload</button></div></div>';
  document.body.append(button, dialog);
  var list = dialog.querySelector("#xskin-list"), error = dialog.querySelector("#xskin-error");
  function showError(err) { console.error("Skin picker:", err); error.textContent = err.message || "Could not load your skins."; error.hidden = false; }
  function close() { dialog.hidden = true; button.focus(); }
  if (window.xyloraSkinError) {
    dialog.hidden = false;
    showError(new Error(window.xyloraSkinError));
  }
  button.addEventListener("click", function () {
    error.hidden = true;
    try {
      var choices = window.xyloraSkinChoices();
      if (!choices.length) throw new Error("No saved skins found. Use the game's import option to add a skin.");
      list.replaceChildren();
      choices.forEach(function (choice) {
        var option = document.createElement("option");
        option.value = choice.index;
        option.textContent = choice.label;
        option.selected = choice.selected;
        list.appendChild(option);
      });
      dialog.hidden = false;
      list.focus();
    } catch (err) {
      dialog.hidden = false;
      showError(err);
    }
  });
  dialog.querySelector("#xskin-cancel").addEventListener("click", close);
  dialog.querySelector("#xskin-apply").addEventListener("click", function () {
    try {
      if (!list.options.length) throw new Error("No skin is selected.");
      window.xyloraChooseSkin(Number(list.value));
    } catch (err) { showError(err); }
  });
  dialog.addEventListener("keydown", function (event) {
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); close(); }
  }, true);
  document.addEventListener("pointerlockchange", function () { button.hidden = !!document.pointerLockElement; });
})();
