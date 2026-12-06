const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

test("chat does not create ad overlays while other listing pages retain ads", async () => {
  const dom = new JSDOM("<!doctype html><html data-xylora-ad-shell><body></body></html>", {
    url: "https://example.test/", runScripts: "outside-only",
  });
  try {
    const { window } = dom;
    window.eval(fs.readFileSync(path.join(__dirname, "../public/js/site-ads.js"), "utf8"));
    window.xyloraAds.setPage("/chat.html", false);
    window.document.dispatchEvent(new window.Event("DOMContentLoaded"));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(window.document.querySelector('iframe[title="Spotify Stats"]'), null);
    window.xyloraAds.setPage("/home.html", false);
    assert.ok(window.document.querySelector('iframe[title="Spotify Stats"]'));
    window.xyloraAds.setPage("/chat.html", false);
    assert.equal(window.document.querySelector('iframe[title="Spotify Stats"]'), null);
  } finally {
    dom.window.close();
  }
});
