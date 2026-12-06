const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const serviceWorker = fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8');
const browsePage = fs.readFileSync(path.join(__dirname, '../public/browse.html'), 'utf8');
const sjv2Page = fs.readFileSync(path.join(__dirname, '../public/sjv2/browse.html'), 'utf8');
const adBlockPatterns = serviceWorker.match(/const ADBLOCK_PATTERNS = (\[[\s\S]*?\]);/)?.[1];
const adBlockHostPattern = serviceWorker.match(/const ADBLOCK_HOST_PATTERN = new RegExp\([\s\S]*?\n\);/)?.[0];
const adBlockFunction = serviceWorker.match(/function isAdBlocked\(url\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(adBlockPatterns, 'ADBLOCK_PATTERNS must remain available for service-worker fetch handling');
assert.ok(adBlockHostPattern, 'the ad-host prefilter must remain available');
assert.ok(adBlockFunction, 'isAdBlocked must remain available for service-worker fetch handling');

let decodeCalls = 0;
const context = vm.createContext({
  ADBLOCK_PATTERNS: vm.runInNewContext(adBlockPatterns),
  decodeURIComponent: value => {
    decodeCalls++;
    return decodeURIComponent(value);
  }
});
vm.runInContext(`${adBlockHostPattern}\n${adBlockFunction}\nthis.isAdBlocked = isAdBlocked;`, context);

test('browser worker initializes from same-origin assets and leaves music requests alone', async () => {
  const listeners = {};
  const imported = [];
  const workerContext = vm.createContext({
    URL,
    self: {
      location: { pathname: '/sw.js', origin: 'https://example.test' },
      addEventListener: (type, handler) => { (listeners[type] ||= []).push(handler); }
    },
    importScripts: url => {
      assert.match(url, /^\/storage\/browser\//);
      assert.ok(fs.statSync(path.join(__dirname, '../public', new URL(url, 'https://example.test').pathname)).isFile());
      imported.push(url);
    },
    $scramjetLoadWorker: () => ({
      ScramjetServiceWorker: class {
        async loadConfig() {}
        route() { return true; }
        fetch() { return 'proxied'; }
      }
    })
  });
  vm.runInContext(serviceWorker, workerContext);
  assert.equal(imported.length, 2);
  for (const asset of Object.values(workerContext.self.$scramjet.files)) {
    assert.match(asset, /^\/storage\/browser\//);
    assert.ok(fs.statSync(path.join(__dirname, '../public', asset)).isFile());
  }
  let response;
  const fetchHandler = listeners.fetch[0];
  fetchHandler({ request: { url: 'https://example.test/spotify.html' }, respondWith: value => { response = value; } });
  assert.equal(response, undefined);
  fetchHandler({ request: { url: 'https://example.test/scramjet/https%3A%2F%2Fexample.com' }, respondWith: value => { response = value; } });
  assert.equal(await response, 'proxied');
});

test('malformed escaped URLs do not interrupt service-worker fetch handling', () => {
  assert.equal(context.isAdBlocked('https://doubleclick.net/%E0%A4%A'), true);
});

test('ad URLs remain blocked after decoding', () => {
  assert.equal(context.isAdBlocked('https://doubleclick.net/%2Fad'), true);
});

test('ordinary video CDN URLs skip ad-pattern decoding', () => {
  decodeCalls = 0;
  assert.equal(context.isAdBlocked('https://v16-webapp-prime.tiktokcdn.com/video/123'), false);
  assert.equal(decodeCalls, 0);
});

test('the browser resets its transport after the Wisp process restarts', async () => {
  const start = browsePage.indexOf('async function readWispBootId()');
  const end = browsePage.indexOf('async function waitForBrowserServiceWorker', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  let bootId = 'boot1';
  let transportSetups = 0;
  let currentTransport;
  const transports = [];
  const browserContext = vm.createContext({
    URL,
    AbortSignal: { timeout: () => undefined },
    WISP_URL: 'wss://example.test/wisp/',
    location: { protocol: 'https:' },
    fetch: async () => ({ ok: true, text: async () => `we love tai ${bootId}` }),
    getBasePath: () => '/',
    getBareMux: () => ({
      BareMuxConnection: class {
        async setTransport(url, options) {
          transportSetups++;
          currentTransport = url;
          transports.push({ url, options });
        }
        async getTransport() {
          return currentTransport;
        }
      }
    })
  });
  vm.runInContext(`
    let sharedConnection = null;
    let sharedConnectionReady = false;
    let sharedConnectionSetup = null;
    let sharedWispBootId = null;
    let wispBootCheck = null;
    let lastWispBootCheckAt = 0;
    ${browsePage.slice(start, end)}
    this.getSharedConnection = getSharedConnection;
    this.checkWispBootId = checkWispBootId;
  `, browserContext);

  await browserContext.getSharedConnection();
  await browserContext.getSharedConnection();
  assert.equal(transportSetups, 1);
  currentTransport = '/storage/browser/index1.mjs';
  await browserContext.getSharedConnection();
  assert.equal(transportSetups, 2);
  await browserContext.checkWispBootId();

  bootId = 'boot2';
  await browserContext.checkWispBootId();
  assert.equal(transportSetups, 3);
  assert.equal(transports[0].url, '/storage/browser/libcurl-transport.mjs?v=2');
  assert.equal(transports[0].options[0].wisp, 'wss://example.test/wisp/');
});

test('libcurl initialization is shared by concurrent requests and can retry a failure', async () => {
  const wrapper = fs.readFileSync(path.join(__dirname, '../public/storage/browser/libcurl-transport.mjs'), 'utf8');
  let attempts = 0;
  let resolveInit;
  const browserContext = vm.createContext({
    LibcurlTransport: class {
      init() {
        attempts++;
        if (attempts === 1) return Promise.reject(new Error('initialization failed'));
        return new Promise(resolve => { resolveInit = resolve; });
      }
    }
  });
  vm.runInContext(wrapper.replace(/^import .*;\n/, '').replace('export default class', 'this.Transport = class'), browserContext);

  const transport = new browserContext.Transport();
  await assert.rejects(transport.init(), /initialization failed/);
  const first = transport.init();
  const second = transport.init();
  assert.equal(first, second);
  assert.equal(attempts, 2);
  resolveInit();
  await Promise.all([first, second]);
});

test('HTTPS handshake recovery retries once without replaying unsafe requests', async () => {
  const wrapper = fs.readFileSync(path.join(__dirname, '../public/storage/browser/libcurl-transport.mjs'), 'utf8');
  const handshakeError = new TypeError('Request failed with error code 35: SSL connect error');
  let calls;
  let failure;
  let warnings = 0;
  const response = { status: 200 };
  const browserContext = vm.createContext({
    console: { warn() { warnings++; } },
    LibcurlTransport: class {
      async request() {
        calls++;
        if (calls === 1 || failure) throw failure ?? handshakeError;
        return response;
      }
    }
  });
  vm.runInContext(wrapper.replace(/^import .*;\n/, '').replace('export default class', 'this.Transport = class'), browserContext);
  const transport = new browserContext.Transport();
  const remote = new URL('https://example.test/');
  for (const method of ['GET', 'HEAD']) {
    calls = 0;
    assert.equal(await transport.request(remote, method, null, {}, null), response);
    assert.equal(calls, 2);
  }
  assert.equal(warnings, 2);
  for (const [url, method, body, signal, error, expectedCalls] of [
    [remote, 'POST', null, null, handshakeError, 1],
    [remote, 'GET', 'upload', null, handshakeError, 1],
    [remote, 'GET', null, { aborted: true }, handshakeError, 1],
    [new URL('http://example.test/'), 'GET', null, null, handshakeError, 1],
    [remote, 'GET', null, null, new TypeError('Request failed with error code 60: SSL peer certificate error'), 1],
    [remote, 'GET', null, null, new TypeError('Request failed with error code 35: SSL connect error'), 2]
  ]) {
    calls = 0;
    failure = error;
    await assert.rejects(transport.request(url, method, body, {}, signal), error);
    assert.equal(calls, expectedCalls);
  }
});

test('SJv2 uses an active worker instead of waiting for an update', async () => {
  const start = sjv2Page.indexOf('async function waitForActiveServiceWorker');
  const end = sjv2Page.indexOf('async function initv2()', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const browserContext = vm.createContext({ setTimeout, clearTimeout });
  vm.runInContext(`${sjv2Page.slice(start, end)}\nthis.waitForActiveServiceWorker = waitForActiveServiceWorker;`, browserContext);

  const url = 'https://example.test/sjv2/sw.js';
  const active = { scriptURL: url, state: 'activated' };
  const waiting = { scriptURL: url, state: 'installed' };
  assert.equal(await browserContext.waitForActiveServiceWorker({ active, waiting }, url), active);
});

test('SJv2 reports a stalled worker registration instead of loading forever', async () => {
  const start = sjv2Page.indexOf('async function registerV2ServiceWorker');
  const end = sjv2Page.indexOf('async function waitForActiveServiceWorker', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  let scope;
  const browserContext = vm.createContext({
    engineScope: '/nest/',
    navigator: {
      serviceWorker: {
        register: (_url, options) => {
          scope = options.scope;
          return new Promise(() => {});
        }
      }
    },
    setTimeout: callback => { callback(); return 1; },
    clearTimeout: () => {}
  });
  vm.runInContext(`${sjv2Page.slice(start, end)}\nthis.registerV2ServiceWorker = registerV2ServiceWorker;`, browserContext);

  await assert.rejects(browserContext.registerV2ServiceWorker('/nest/relay.js'), /Timed out registering/);
  assert.equal(scope, '/nest/');
});

test('initial transport setup does not wait for the background Wisp health check', async () => {
  const start = browsePage.indexOf('async function readWispBootId()');
  const end = browsePage.indexOf('async function waitForBrowserServiceWorker', start);
  let transportSetups = 0;
  const browserContext = vm.createContext({
    URL,
    AbortSignal: { timeout: () => undefined },
    WISP_URL: 'wss://example.test/wisp/',
    location: { protocol: 'https:' },
    fetch: () => new Promise(() => {}),
    getBasePath: () => '/',
    getBareMux: () => ({
      BareMuxConnection: class {
        async setTransport() {
          transportSetups++;
        }
      }
    })
  });
  vm.runInContext(`
    let sharedConnection = null;
    let sharedConnectionReady = false;
    let sharedConnectionSetup = null;
    let sharedWispBootId = null;
    let wispBootCheck = null;
    let lastWispBootCheckAt = 0;
    ${browsePage.slice(start, end)}
    this.getSharedConnection = getSharedConnection;
  `, browserContext);

  const connection = await browserContext.getSharedConnection();
  assert.ok(connection);
  assert.equal(transportSetups, 1);
});
