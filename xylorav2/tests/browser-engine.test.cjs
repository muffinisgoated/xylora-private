const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../public/sjv2/browse.html'), 'utf8');
const start = html.indexOf('const modernEngine =');
const end = html.indexOf('function getSharedScramjet()', start);

for (const [engine, transport, customWisp] of [[null, null], ['3', null], ['2', null], ['3', 'epoxy'], ['2', 'epoxy'], ['3', 'warp'], ['2', 'warp'], ['3', 'libcurl'], ['3', null, 'wss://custom.test/wisp/']]) {
  test(`browser engine ${engine ?? 'default'} with ${transport ?? 'default'} transport${customWisp ? ' and custom relay' : ''} initializes matching components`, async () => {
    const modern = engine !== '2';
    const config = { codec: {} };
    const calls = [];
    const worker = { state: 'activated' };
    class Controller {
      constructor(options) { calls.push(options); }
      async wait() {}
    }
    const context = {
      location: { protocol: 'https:', host: 'example.test', search: '?' + new URLSearchParams({
        ...(engine ? {engine} : {}), ...(transport ? {transport} : {})
      }).toString() },
      localStorage: { getItem: key => key === 'customWisp' ? customWisp : null },
      URLSearchParams,
      document: {
        createElement: tag => ({ tagName: tag.toUpperCase() }),
        head: { appendChild(script) { if (script.tagName === 'SCRIPT') { calls.push(script.src); script.onload(); } } }
      },
      $scramjetController: { Controller, config },
      $starlingController: { Controller, config },
      self: { __nestCodec: { encode: encodeURIComponent, decode: decodeURIComponent } },
      setTimeout, clearTimeout,
    };
    vm.createContext(context);
    const initialization = html.slice(start, end)
      .replace('let v2ServiceWorker = null;', 'let v2ServiceWorker = worker;')
      .replace('const { default: LibcurlTransport } = await import("/sjv2/libcurl-transport-2.0.6.mjs");',
        'const LibcurlTransport = class { constructor(options) { this.kind = "libcurl"; this.options = options; } async init() {} };')
      .replace('const { default: EpoxyTransport } = await import("/sj3/transport-3.0.1/index.mjs");',
        'const EpoxyTransport = class { constructor(options) { this.kind = "epoxy"; this.options = options; } async init() {} };')
      .replace('const { cachePublicAssets, recoverWispConnection } = await import("/sjv2/public-asset-cache.mjs?v=5");',
        'const cachePublicAssets = transport => transport; const recoverWispConnection = transport => transport;');
    context.worker = worker;
    vm.runInContext(`${initialization}\nthis.init = initv2;`, context);
    await context.init();
    assert.deepEqual(calls.slice(0, 2), modern
      ? ['/sj3/5910487/core/scramjet.js', '/sj3/5910487/controller/controller.api.js']
      : ['/nest/st.js', '/nest/st.api.js']);
    assert.equal(config.prefix, modern ? '/sj3/proxy/' : '/nest/');
    assert.equal(calls[2].serviceworker, worker);
    const epoxy = modern && transport !== 'libcurl';
    assert.equal(calls[2].transport.kind, epoxy ? 'epoxy' : 'libcurl');
    assert.equal(calls[2].transport.options[epoxy ? 'wisp' : 'websocket'],
      customWisp || (epoxy && transport !== 'epoxy' ? 'wss://example.test/browser-wisp/' : 'wss://example.test/wisp/'));
    if (modern) assert.ok(!config.wasmPath.startsWith(config.prefix), 'engine assets must not be routed as proxied pages');
    assert.equal(config.codec.encode('https://example.com/'), encodeURIComponent('https://example.com/'));
  });
}

  test('a stalled engine asset reports an error and removes its script', async () => {
    const start = html.indexOf('async function loadEngineScript(src)');
    const end = html.indexOf('let v2scramjet', start);
    let timeout;
    let removed = false;
    const context = {
      document: {
        createElement: () => ({ remove() { removed = true; } }),
        head: { appendChild() {} }
      },
      setTimeout: callback => { timeout = callback; },
      clearTimeout() {}
    };
    vm.createContext(context);
    vm.runInContext(`${html.slice(start, end)}\nthis.load = loadEngineScript;`, context);
    const pending = context.load('/engine.js');
    timeout();
    await assert.rejects(pending, /Timed out loading browser engine/);
    assert.equal(removed, true);
  });

  test('hash navigation preserves the selected browser engine on reload', async () => {
    const start = html.indexOf('async function checkHashParameters()');
    const end = html.indexOf('async function browseInit()', start);
    let replacement;
    let target;
    const location = { hash: '#https%3A%2F%2Fexample.com%2F', pathname: '/sjv2/browse.html', search: '?engine=3' };
    const context = {
      location, window: { location },
      handleSubmit: value => { target = value; },
      history: { replaceState: (_state, _title, url) => { replacement = url; } },
      decodeURIComponent,
    };
    vm.createContext(context);
    vm.runInContext(`${html.slice(start, end)}\nthis.check = checkHashParameters;`, context);
    await context.check();
    assert.equal(target, 'https://example.com/');
    assert.equal(replacement, '/sjv2/browse.html?engine=3');
  });

test('v3 worker delegates proxy requests but never intercepts its own engine assets', () => {
  const worker = fs.readFileSync(path.join(__dirname, '../public/sj3/proxy/relay.js'), 'utf8');
  const listeners = {};
  const context = {
    importScripts: url => assert.equal(url, '/sj3/5910487/controller/controller.sw.js'),
    self: { addEventListener: (name, handler) => { listeners[name] = handler; } },
    $scramjetController: {
      shouldRoute: event => new URL(event.request.url).pathname.startsWith('/sj3/proxy/'),
      route: () => 'proxied'
    }
  };
  vm.runInNewContext(worker, context);
  let response;
  listeners.fetch({
    request: { url: 'https://example.test/sj3/5910487/core/scramjet.js' },
    respondWith: value => { response = value; }
  });
  assert.equal(response, undefined);
  listeners.fetch({
    request: { url: 'https://example.test/sj3/proxy/controller/frame/url' },
    respondWith: value => { response = value; }
  });
  assert.equal(response, 'proxied');
});

test('tab switching and closing use the shell iframe, independent of engine frame APIs', () => {
  const start = html.indexOf('function switchTab(tabId)');
  const end = html.indexOf('let _dragSrcTabId', start);
  const removed = [];
  const visibility = [];
  const tabs = [1, 2].map(id => ({
    id, frame: { element: {} }, loading: false,
    iframe: {
      classList: { toggle: (name, hidden) => visibility.push([id, hidden]) },
      remove: () => removed.push(id)
    }
  }));
  const context = {
    tabs, activeTabId: 1,
    getActiveTab: () => tabs.find(t => t.id === context.activeTabId),
    showIframeLoading() {}, updateTabsUI() {}, updateAddressBar() {},
    document: { getElementById: () => ({}) },
    clearTimeout,
  };
  vm.createContext(context);
  vm.runInContext(`${html.slice(start, end)}\nthis.switchTab = switchTab; this.closeTab = closeTab;`, context);
  context.switchTab(2);
  assert.deepEqual(visibility, [[1, true], [2, false]]);
  context.closeTab(1);
  assert.deepEqual(removed, [1]);
  assert.equal(tabs.length, 1);
});

test('Reload recovers an inaccessible error document without hiding other errors', () => {
  const start = html.indexOf('function reloadActiveTab()');
  const end = html.indexOf('function installFrameErrorHandler', start);
  const securityError = new DOMException('Error document is inaccessible', 'SecurityError');
  let failure = securityError;
  const navigations = [];
  const context = {
    getYouTubeAppUrl: () => null,
    getActiveTab: () => ({
      url: 'https://miruro.cx/',
      frame: { reload() { throw failure; }, go(url) { navigations.push(url); } }
    }),
    console: { warn() {} }
  };
  vm.createContext(context);
  vm.runInContext(`${html.slice(start, end)}\nthis.reload = reloadActiveTab;`, context);
  context.reload();
  assert.deepEqual(navigations, ['https://miruro.cx/']);
  failure = new Error('Unexpected controller failure');
  assert.throws(() => context.reload(), /Unexpected controller failure/);
});

test('failed documents return an escaped non-cacheable 502 without replacing subresource failures', () => {
  const start = html.indexOf('function installFrameErrorHandler(frame)');
  const end = html.indexOf('function createTab(', start);
  let handler;
  const context = {
    modernEngine: true, TextEncoder,
    decodeScramjetUrl: () => 'https://example.test/?q=<script>',
    $scramjet: { Tap: { tap(_hook, callback) { handler = callback; } } }
  };
  vm.createContext(context);
  vm.runInContext(`${html.slice(start, end)}\nthis.install = installFrameErrorHandler;`, context);
  context.install({ hooks: { error: { request: {} } } });
  const props = {};
  handler({ rawrequest: { destination: 'image' }, error: new Error('Failed image') }, props);
  assert.equal(props.setResponse, undefined);
  for (const destination of ['iframe', 'document', 'frame']) {
    handler({ rawrequest: { destination }, error: new Error('<script>alert(1)</script>') }, props);
    const response = props.setResponse;
    assert.equal(response.status, 502);
    assert.ok(response.headers.some(([name, value]) => name === 'cache-control' && value === 'no-store'));
    const body = new TextDecoder().decode(response.body);
    assert.match(body, /Use Reload above to retry/);
    assert.match(body, /&lt;script&gt;/);
    assert.ok(!body.includes('<script>'));
  }
});

test('an opaque failed iframe still finishes its load handler and updates the controls', () => {
  const start = html.indexOf('function createTab(makeActive = true)');
  const end = html.indexOf('function decodeScramjetUrl', start);
  const events = {};
  let updates = 0;
  const iframe = {
    style: {}, setAttribute() {},
    addEventListener(name, callback) { events[name] = callback; },
    contentWindow: new Proxy({}, {
      get() { throw new DOMException('Error document is inaccessible', 'SecurityError'); }
    })
  };
  const context = {
    canAddTab: () => true, nextTabId: 1, activeTabId: 1, tabs: [],
    document: {
      createElement: () => iframe,
      getElementById: () => ({ appendChild() {} })
    },
    v2scramjet: { createFrame: () => ({}) }, installFrameErrorHandler() {},
    window: { __ntBlobURL: 'blob:https://example.test/new-tab' },
    setInterval() {}, clearTimeout() {}, showIframeLoading() {},
    updateTabsUI() { updates++; }, updateAddressBar() { updates++; },
    updateLoadingBar() { updates++; }, console: { warn() {} }
  };
  vm.createContext(context);
  vm.runInContext(`${html.slice(start, end)}\nthis.create = createTab;`, context);
  context.create(false);
  assert.doesNotThrow(() => events.load());
  assert.equal(updates, 3);
});

test('frame loads preserve engine popup handling and its WindowProxy return value', () => {
  const start = html.indexOf('function createTab(makeActive = true)');
  const end = html.indexOf('function decodeScramjetUrl', start);
  const events = {};
  const popup = { opener: 'engine-managed', closed: false };
  const calls = [];
  const contentWindow = {
    location: { href: 'blob:https://example.test/new-tab' },
    document: { title: 'New Tab' },
    open(...args) { calls.push(args); return popup; }
  };
  const engineOpen = contentWindow.open;
  const iframe = {
    style: {}, setAttribute() {},
    addEventListener(name, callback) { events[name] = callback; },
    contentWindow
  };
  const context = {
    canAddTab: () => true, nextTabId: 1, activeTabId: 1, tabs: [],
    document: { createElement: () => iframe, getElementById: () => ({ appendChild() {} }) },
    v2scramjet: { createFrame: () => ({}) }, installFrameErrorHandler() {},
    window: { __ntBlobURL: contentWindow.location.href, postMessage() {} },
    setInterval() {}, clearTimeout() {}, showIframeLoading() {},
    updateTabsUI() {}, updateAddressBar() {}, updateLoadingBar() {}
  };
  vm.createContext(context);
  vm.runInContext(`${html.slice(start, end)}\nthis.create = createTab;`, context);
  context.create(false);
  events.load();
  events.load();
  assert.equal(contentWindow.open, engineOpen);
  const url = 'https://accounts.google.com/gsi/transform';
  assert.equal(contentWindow.open(url, 'google-signin', 'popup,width=500'), popup);
  assert.deepEqual(calls, [[url, 'google-signin', 'popup,width=500']]);
});
