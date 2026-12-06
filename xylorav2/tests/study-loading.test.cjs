const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/storage/js/new.js'), 'utf8');
const loader = source.slice(0, source.indexOf('\n\n(function () {', 1));

function createdIframes(page) {
  const frames = [];
  const context = {
    localStorage: { getItem: () => null },
    window: { location: { pathname: page }, addEventListener() {} },
    document: {
      createElement: () => ({ style: {} }),
      documentElement: { appendChild(frame) { frames.push(frame); } }
    }
  };
  vm.runInNewContext(loader, context);
  return frames;
}

test('game catalog is not blocked by the loading-screen iframe', () => {
  assert.equal(createdIframes('/study.html').length, 0);
  assert.equal(createdIframes('/home.html').length, 1);
});

test('Bottle Jump can load progress from a regular iframe without a platform host', async () => {
  const host = fs.readFileSync(path.join(__dirname, '../static/study2/bottle-jump-host.js'), 'utf8');
  const storage = new Map();
  const window = {
    navigator: { language: 'en-US' },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    },
    parent: {}
  };
  vm.runInNewContext(host, { window });

  assert.equal(await window.ytgame.game.loadData(), '');
  await window.ytgame.game.saveData('{"level":2}');
  vm.runInNewContext(host, { window });
  assert.equal(await window.ytgame.game.loadData(), '{"level":2}');
});

test('Fruit Ninja starts its optional analytics only after window load', () => {
  const html = fs.readFileSync(path.join(__dirname, '../static/study2/261.html'), 'utf8');
  const analytics = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const requests = [];
  let onLoad;
  const context = {
    window: { addEventListener(event, callback) { if (event === 'load') onLoad = callback; } },
    get dataLayer() { return this.window.dataLayer; },
    document: {
      createElement: () => ({}),
      head: { appendChild(script) { requests.push(script.src); } }
    }
  };

  assert.doesNotMatch(html, /<script[^>]+src="[^"]+G-L7856P3VNT"/);
  vm.runInNewContext(analytics, context);
  assert.equal(requests.length, 0);
  onLoad();
  assert.match(requests[0], /googletagmanager\.com/);
});

