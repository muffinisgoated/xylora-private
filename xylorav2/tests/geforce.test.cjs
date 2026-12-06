const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../public/apps/geforce.html'), 'utf8');
const startup = html.match(/<script>\s*(const TARGET_URL[\s\S]*?)<\/script>/)[1];

function setup({ transportError, workerState = 'activated', registrationPending = false, existingWorker = false } = {}) {
  const calls = [];
  const elements = Object.fromEntries(['frame', 'status', 'message', 'retry'].map(id => [id, { hidden: id === 'retry' }]));
  let stateChange;
  const worker = {
    scriptURL: 'https://app.test/sw.js?v=2',
    state: workerState,
    addEventListener(event, callback) { stateChange = callback; },
    removeEventListener() {}
  };
  class ScramjetController {
    async init() {}
    createFrame(frame) {
      assert.equal(frame, elements.frame);
      return { go(url) { calls.push(['go', url]); } };
    }
  }
  class BareMuxConnection {
    constructor(url) { calls.push(['connection', url]); }
    async setTransport(...args) {
      calls.push(['transport', ...args]);
      if (transportError) throw new Error(transportError);
    }
  }
  const context = {
    $scramjetLoadController: () => ({ ScramjetController }),
    window: { BareMux: { BareMuxConnection } },
    document: { getElementById: id => elements[id] },
    navigator: {
      serviceWorker: {
        async getRegistration() {
          return existingWorker ? {
            active: worker,
            update() { calls.push(['update']); return new Promise(() => {}); }
          } : undefined;
        },
        async register(...args) {
          calls.push(['register', ...args]);
          if (registrationPending) return new Promise(() => {});
          return { active: worker };
        }
      }
    },
    location: { protocol: 'https:', host: 'app.test', href: 'https://app.test/apps/geforce.html' },
    localStorage: { getItem: () => null },
    console: { error(...args) { calls.push(['error', ...args]); } },
    URL,
    setTimeout: registrationPending ? callback => { queueMicrotask(callback); return 1; } : setTimeout,
    clearTimeout: registrationPending ? () => {} : clearTimeout
  };
  vm.runInNewContext(startup, context);
  return {
    calls, elements,
    activate() { worker.state = 'activated'; stateChange(); }
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

function legacyRewriters(origin) {
  const bundle = fs.readFileSync(path.join(__dirname, '../public/storage/browser/scramjet.all.js'), 'utf8');
  const modules = new Map([
    [37, { $W: { prefix: '/scramjet/' }, hD: encodeURIComponent, P_: decodeURIComponent }],
    [1478, {}],
    [8228, {}]
  ]);
  function load(id) {
    if (modules.has(id)) return modules.get(id);
    const marker = `${id}:function(e,t,r){`;
    const start = bundle.indexOf(marker);
    assert.notEqual(start, -1, `legacy engine module ${id} is available`);
    const next = bundle.slice(start).search(/\},\d+:function/);
    assert.notEqual(next, -1);
    const exports = {};
    const factory = vm.runInNewContext(`(${bundle.slice(start + `${id}:`.length, start + next + 1)})`, {
      URL, location: { origin }
    });
    factory({}, exports, load);
    modules.set(id, exports);
    return exports;
  }
  load.d = (exports, getters) => {
    for (const [key, get] of Object.entries(getters)) Object.defineProperty(exports, key, { get });
  };
  return { urls: load(1472), headers: load(4435) };
}

test('GeForce navigation does not encode already-proxied URLs again', () => {
  for (const origin of ['https://xylora.org', 'https://security.hellohealthiness.co.uk']) {
    const { urls } = legacyRewriters(origin);
    const remote = new URL('https://play.geforcenow.com/mall/#/layout/games');
    const meta = { base: remote, origin: remote };
    const initial = urls.Oy(remote.href, meta);
    let current = initial;
    for (let i = 0; i < 4; i++) current = urls.Oy(current, meta);
    assert.equal(current, initial);
    assert.equal(urls.v2(current), remote.href);

    const hashRedirect = new URL(initial);
    hashRedirect.hash = '/layout/games';
    assert.equal(urls.Oy(hashRedirect.href, meta), hashRedirect.href);
    assert.equal(urls.v2(hashRedirect.href), remote.href);
    assert.equal(urls.Oy(hashRedirect.pathname + hashRedirect.hash, { ...meta, base: hashRedirect }), hashRedirect.href);
  }
});

test('GeForce HTTP Location chains preserve the remote destination and fragment', async () => {
  const origin = 'https://security.hellohealthiness.co.uk';
  const { urls, headers } = legacyRewriters(origin);
  const remote = new URL('https://play.geforcenow.com/');
  const meta = { base: remote, origin: remote };
  let response = await headers.l({ Location: '/mall/#/layout/games' }, meta);
  assert.equal(urls.v2(response.location), 'https://play.geforcenow.com/mall/#/layout/games');
  for (let i = 0; i < 4; i++) {
    response = await headers.l({ Location: response.location }, meta);
    assert.equal(urls.v2(response.location), 'https://play.geforcenow.com/mall/#/layout/games');
  }
});

test('only same-origin proxy paths are treated as already rewritten', () => {
  const origin = 'https://xylora.org';
  const { urls } = legacyRewriters(origin);
  const remote = new URL('https://play.geforcenow.com/mall/');
  for (const target of [
    `${origin}/apps/geforce.html`,
    `${origin}/scramjet-other/example`,
    'https://other.example/scramjet/https%3A%2F%2Fexample.com%2F'
  ]) {
    const rewritten = urls.Oy(target, { base: remote, origin: remote });
    assert.equal(rewritten, `${origin}/scramjet/${encodeURIComponent(target)}`);
    assert.equal(urls.v2(rewritten), target);
  }
});

test('GeForce uses the working browser transport before navigation', async () => {
  const { calls } = setup();
  await settle();
  const transport = calls.find(call => call[0] === 'transport');
  assert.equal(transport[1], '/storage/browser/libcurl-transport.mjs?v=2');
  assert.equal(transport[2][0].wisp, 'wss://app.test/wisp/');
  assert.equal(calls.find(call => call[0] === 'register')[2].updateViaCache, 'none');
  assert.deepEqual(calls.at(-1), ['go', 'https://play.geforcenow.com']);
});

test('GeForce waits for the expected worker to activate', async () => {
  const app = setup({ workerState: 'installing' });
  await settle();
  assert.equal(app.calls.some(call => call[0] === 'go'), false);
  app.activate();
  await settle();
  assert.equal(app.calls.at(-1)[0], 'go');
});

test('startup failure exposes an error and retry instead of a black screen', async () => {
  const { calls, elements } = setup({ transportError: 'Transport unavailable' });
  await settle();
  assert.equal(calls.some(call => call[0] === 'go'), false);
  assert.equal(elements.status.hidden, false);
  assert.equal(elements.retry.hidden, false);
  assert.match(elements.message.textContent, /Transport unavailable/);
});

test('a stalled GeForce worker registration reports a retryable error', async () => {
  const { calls, elements } = setup({ registrationPending: true });
  await settle();
  assert.equal(calls.some(call => call[0] === 'go'), false);
  assert.equal(elements.status.hidden, false);
  assert.equal(elements.retry.hidden, false);
  assert.match(elements.message.textContent, /Timed out registering the browser service worker/);
});

test('GeForce uses its active worker without blocking on an update check', async () => {
  const { calls } = setup({ existingWorker: true, registrationPending: true });
  await settle();
  assert.equal(calls.some(call => call[0] === 'register'), false);
  assert.equal(calls.some(call => call[0] === 'update'), true);
  assert.deepEqual(calls.at(-1), ['go', 'https://play.geforcenow.com']);
});

const escapeControls = html.match(/<script>\s*(\(\(\) => \{\s*const lockButton[\s\S]*?)<\/script>/)[1];

function setupEscapeControls({ nested = false, supported = true, lock = async () => {} } = {}) {
  const calls = [];
  function target(properties = {}) {
    const listeners = new Map();
    return Object.assign(properties, {
      addEventListener(type, callback) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(callback);
      },
      removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
      async emit(type, event = {}) {
        await Promise.all(Array.from(listeners.get(type) || [], callback => callback(event)));
      }
    });
  }
  const elements = Object.fromEntries(['lock-escape', 'exit-fullscreen', 'escape-status', 'frame'].map(id => [id, target()]));
  elements.frame.focus = () => calls.push(['focus']);
  const document = target({
    fullscreenElement: null,
    getElementById: id => elements[id]
  });
  const container = {};
  const hostDocument = nested ? target({ fullscreenElement: null }) : document;
  const keyboard = supported ? {
    lock(keys) { calls.push(['lock', Array.from(keys)]); return lock(); },
    unlock() { calls.push(['unlock']); }
  } : undefined;
  const window = target();
  const host = nested ? { document: hostDocument, navigator: { keyboard } } : window;
  Object.assign(window, { top: host, parent: host, frameElement: container });
  if (!nested) Object.assign(window, { document, navigator: { keyboard } });
  document.documentElement = {
    async requestFullscreen() {
      calls.push(['fullscreen']);
      document.fullscreenElement = this;
      hostDocument.fullscreenElement = nested ? { contains: node => node === container } : this;
      await document.emit('fullscreenchange');
      if (nested) await hostDocument.emit('fullscreenchange');
    }
  };
  hostDocument.exitFullscreen = async () => {
    document.fullscreenElement = hostDocument.fullscreenElement = null;
    await hostDocument.emit('fullscreenchange');
    if (nested) await document.emit('fullscreenchange');
  };
  vm.runInNewContext(escapeControls, {
    window, document,
    console: { warn(...args) { calls.push(['warning', ...args]); } }
  });
  return { calls, elements, document, hostDocument, window, container };
}

test('GeForce fullscreen locks only Escape once and releases it on exit', async () => {
  const app = setupEscapeControls();
  await app.elements['lock-escape'].emit('click');
  assert.deepEqual(app.calls.filter(call => call[0] === 'lock'), [['lock', ['Escape']]]);
  assert.equal(app.elements['lock-escape'].textContent, 'Esc locked');
  assert.match(app.elements['escape-status'].textContent, /Hold Esc for 2 seconds/);
  assert.equal(app.elements['exit-fullscreen'].hidden, false);
  await app.elements['exit-fullscreen'].emit('click');
  assert.equal(app.calls.filter(call => call[0] === 'unlock').length, 1);
  assert.equal(app.elements['exit-fullscreen'].hidden, true);
});

test('an embedded GeForce app uses the top-level keyboard only for its own fullscreen', async () => {
  const app = setupEscapeControls({ nested: true });
  app.hostDocument.fullscreenElement = { contains: () => false };
  await app.hostDocument.emit('fullscreenchange');
  assert.equal(app.calls.some(call => call[0] === 'lock'), false);
  app.hostDocument.fullscreenElement = { contains: node => node === app.container };
  await app.hostDocument.emit('fullscreenchange');
  await settle();
  assert.deepEqual(app.calls.filter(call => call[0] === 'lock'), [['lock', ['Escape']]]);
  await app.window.emit('pagehide');
  assert.equal(app.calls.at(-1)[0], 'unlock');
  await app.window.emit('pageshow', { persisted: true });
  await settle();
  assert.equal(app.calls.filter(call => call[0] === 'lock').length, 2);
});

test('late keyboard lock completion is released after leaving GeForce', async () => {
  let resolveLock;
  const app = setupEscapeControls({ lock: () => new Promise(resolve => { resolveLock = resolve; }) });
  const click = app.elements['lock-escape'].emit('click');
  await settle();
  await app.window.emit('pagehide');
  resolveLock();
  await click;
  assert.equal(app.calls.filter(call => call[0] === 'unlock').length, 2);
  assert.notEqual(app.elements['lock-escape'].textContent, 'Esc locked');
});

test('keyboard lock denial is reported and can be retried', async () => {
  let denied = true;
  const app = setupEscapeControls({
    lock: async () => { if (denied) throw new Error('Permission denied'); }
  });
  await app.elements['lock-escape'].emit('click');
  assert.match(app.elements['escape-status'].textContent, /Permission denied/);
  assert.equal(app.elements['lock-escape'].disabled, false);
  assert.equal(app.calls.some(call => call[0] === 'warning'), true);
  denied = false;
  await app.elements['lock-escape'].emit('click');
  assert.equal(app.elements['lock-escape'].textContent, 'Esc locked');
});

test('unsupported browsers keep fullscreen available without claiming Esc is locked', async () => {
  const app = setupEscapeControls({ supported: false });
  await app.elements['lock-escape'].emit('click');
  assert.equal(app.calls.some(call => call[0] === 'fullscreen'), true);
  assert.match(app.elements['escape-status'].textContent, /not supported/);
  assert.notEqual(app.elements['lock-escape'].textContent, 'Esc locked');
});
