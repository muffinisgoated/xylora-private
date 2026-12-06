const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../public/apps/g263-core.html'), 'utf8');
const start = html.indexOf('  function serverAssetBootstrap(assetURL) {');
const end = html.indexOf('\n  window.__eaglerWasmServerWorkerBootstrapURL', start);
assert.ok(start >= 0 && end > start, 'worker asset bootstrap must exist');
const bootstrap = html.slice(start, end);

function setup() {
  class NativeXHR {
    static DONE = 4;
    constructor() {
      this.listeners = {};
      this.status = 0;
      this.response = null;
    }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    open(method, url, async) { this.method = method; this.url = url; this.async = async; }
    send() {
      this.status = this.url.includes('/fail') ? 503 : 200;
      this.response = this.status === 200 ? 'asset data' : null;
      this.listeners.load.call(this);
    }
  }
  const calls = [];
  const self = {
    XMLHttpRequest: NativeXHR,
    fetch: (...args) => { calls.push(args); return Promise.resolve('response'); }
  };
  vm.runInNewContext(`${bootstrap}\nserverAssetBootstrap("https://example.test/asset.bin");`, { self });
  return { self, NativeXHR, calls };
}

test('worker XHR exposes the native response for real asset URLs and failures', () => {
  const { self, NativeXHR } = setup();
  for (const [url, status, response] of [
    ['https://example.test/asset.bin?eaglerCacheFix=1', 200, 'asset data'],
    ['https://example.test/fail', 503, null]
  ]) {
    const xhr = new self.XMLHttpRequest();
    assert.ok(xhr instanceof NativeXHR);
    assert.ok(xhr instanceof self.XMLHttpRequest);
    xhr.responseType = 'arraybuffer';
    xhr.addEventListener('load', () => {
      assert.equal(xhr.status, status);
      assert.equal(xhr.response, response);
    });
    xhr.open('GET', url, true);
    xhr.send();
    assert.equal(xhr.url, url);
    assert.equal(xhr.responseType, 'arraybuffer');
  }
  assert.equal(self.XMLHttpRequest.DONE, NativeXHR.DONE);
});

test('legacy inline asset URLs are rewritten without changing native XHR or fetch options', async () => {
  const { self, calls } = setup();
  const xhr = new self.XMLHttpRequest();
  xhr.addEventListener('load', () => assert.equal(xhr.response, 'asset data'));
  xhr.open('GET', 'eagler-inline-payload://assets.epk', true);
  xhr.send();
  assert.equal(xhr.url, 'https://example.test/asset.bin');
  const options = { cache: 'no-store' };
  await self.fetch('eagler-inline-payload://assets.epk', options);
  await self.fetch('https://example.test/other', options);
  assert.equal(calls[0][0], 'https://example.test/asset.bin');
  assert.equal(calls[0][1], options);
  assert.equal(calls[1][0], 'https://example.test/other');
});
