const test = require('node:test');
const assert = require('node:assert/strict');

const modulePromise = import('../public/sjv2/public-asset-cache.mjs');
const originalBytes = Uint8Array.from({ length: 1024 }, (_, i) => i % 256);
const requestHeaders = [['sec-fetch-dest', 'image'], ['accept', 'image/png']];

function fixture(responseHeaders = {}, bytes = originalBytes) {
  const entries = new Map();
  const writes = [];
  let requests = 0;
  const cache = {
    async match(request) {
      const entry = entries.get(request.url);
      if (!entry) return undefined;
      const vary = (entry.response.headers.get('vary') || '').split(',').map(s => s.trim()).filter(Boolean);
      if (vary.some(name => entry.request.headers.get(name) !== request.headers.get(name))) return undefined;
      return entry.response.clone();
    },
    put(request, response) {
      const write = response.arrayBuffer().then(body => {
        entries.set(request.url, {
          request, response: new Response(body, {
            headers: response.headers, status: response.status, statusText: response.statusText
          })
        });
      });
      writes.push(write);
      return write;
    },
    async delete(request) { return entries.delete(request.url); },
    async keys() { return [...entries.values()].map(entry => entry.request); }
  };
  const transport = {
    async request() {
      requests++;
      return {
        status: 200, statusText: 'OK', body: new Response(bytes).body,
        headers: Object.entries({
          'content-type': 'image/png', 'content-length': String(bytes.length),
          'cache-control': 'public, max-age=3600', ...responseHeaders
        })
      };
    }
  };
  return {
    transport, storage: { async open() { return cache; } }, entries,
    count: () => requests,
    async flush() { await Promise.all(writes.splice(0)); await new Promise(resolve => setImmediate(resolve)); }
  };
}

async function fetchAsset(transport, path = 'asset.png', headers = requestHeaders) {
  const response = await transport.request(new URL('https://cdn.example/' + path), 'GET', null, headers);
  return { ...response, bytes: new Uint8Array(await new Response(response.body).arrayBuffer()) };
}

test('public assets reuse identical original bytes without another upstream request', async () => {
  const { cachePublicAssets } = await modulePromise;
  const f = fixture();
  cachePublicAssets(f.transport, f.storage);
  assert.deepEqual((await fetchAsset(f.transport)).bytes, originalBytes);
  await f.flush();
  const cached = await fetchAsset(f.transport);
  assert.deepEqual(cached.bytes, originalBytes);
  assert.equal(f.count(), 1);
  assert.ok(!cached.headers.some(([name]) => name.startsWith('x-xylora-')));
});

test('cookie, authorization, range, document and explicit reload requests never use the asset cache', async () => {
  const { cachePublicAssets } = await modulePromise;
  for (const extra of [
    [['cookie', 'session=test']], [['authorization', 'Bearer test']], [['range', 'bytes=0-100']],
    [['sec-fetch-dest', 'document']], [['cache-control', 'no-cache']]
  ]) {
    const f = fixture();
    cachePublicAssets(f.transport, f.storage);
    const headers = [...requestHeaders.filter(([key]) => !extra.some(([name]) => name === key)), ...extra];
    await fetchAsset(f.transport, 'asset.png', headers);
    await f.flush();
    await fetchAsset(f.transport, 'asset.png', headers);
    assert.equal(f.count(), 2);
    assert.equal(f.entries.size, 0);
  }
});

test('private, non-cacheable, cookie-setting and wildcard-vary responses are not stored', async () => {
  const { cachePublicAssets } = await modulePromise;
  for (const headers of [
    { 'cache-control': 'private, max-age=3600' },
    { 'cache-control': 'public, no-store, max-age=3600' },
    { 'cache-control': 'public, no-cache, max-age=3600' },
    { 'set-cookie': 'session=test' }, { vary: '*' }
  ]) {
    const f = fixture(headers);
    cachePublicAssets(f.transport, f.storage);
    await fetchAsset(f.transport);
    await f.flush();
    assert.equal(f.entries.size, 0);
  }
});

test('expired assets are fetched again and upstream Age reduces their freshness', async t => {
  const { cachePublicAssets } = await modulePromise;
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const f = fixture({ age: '3599' });
  cachePublicAssets(f.transport, f.storage);
  await fetchAsset(f.transport);
  await f.flush();
  now += 1001;
  await fetchAsset(f.transport);
  await f.flush();
  assert.equal(f.count(), 2);
});

test('Vary headers distinguish public asset representations', async () => {
  const { cachePublicAssets } = await modulePromise;
  const f = fixture({ vary: 'Accept' });
  cachePublicAssets(f.transport, f.storage);
  await fetchAsset(f.transport);
  await f.flush();
  await fetchAsset(f.transport, 'asset.png', [['sec-fetch-dest', 'image'], ['accept', 'image/webp']]);
  await f.flush();
  assert.equal(f.count(), 2);
});

test('storage denial is reported once and does not interrupt normal forwarding', async t => {
  const { cachePublicAssets } = await modulePromise;
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args));
  const f = fixture();
  cachePublicAssets(f.transport, { async open() { throw new Error('Storage denied'); } });
  assert.deepEqual((await fetchAsset(f.transport)).bytes, originalBytes);
  assert.deepEqual((await fetchAsset(f.transport)).bytes, originalBytes);
  assert.equal(f.count(), 2);
  assert.equal(warnings.length, 1);
});

test('public asset storage stays within its 128-entry bound', async () => {
  const { cachePublicAssets } = await modulePromise;
  const f = fixture();
  cachePublicAssets(f.transport, f.storage);
  for (let i = 0; i < 130; i++) {
    await fetchAsset(f.transport, `${i}.png`);
    await f.flush();
  }
  assert.equal(f.entries.size, 128);
  assert.ok(!f.entries.has('https://cdn.example/0.png'));
});

test('assets above the 2 MiB entry bound pass through unchanged without caching', async () => {
  const { cachePublicAssets } = await modulePromise;
  const bytes = new Uint8Array(2 * 1024 * 1024 + 1).fill(127);
  const f = fixture({}, bytes);
  cachePublicAssets(f.transport, f.storage);
  assert.deepEqual((await fetchAsset(f.transport)).bytes, bytes);
  await f.flush();
  assert.equal(f.entries.size, 0);
});

test('concurrent safe requests share one native Wisp reconnection', async t => {
  const { recoverWispConnection } = await modulePromise;
  t.mock.method(console, 'warn', () => {});
  const attempts = new Map();
  let release;
  let releaseLate;
  const lateFailure = new Promise(resolve => { releaseLate = resolve; });
  let reconnects = 0;
  const transport = {
    client: { replace_stream_provider() { reconnects++; return new Promise(resolve => { release = resolve; }); } },
    async request(url) {
      const count = (attempts.get(url.href) || 0) + 1;
      attempts.set(url.href, count);
      if (count === 1) {
        if (url.pathname === '/late') await lateFailure;
        throw new Error('Wisp(MuxTaskEnded)');
      }
      return url.href;
    }
  };
  recoverWispConnection(transport);
  const pending = ['a', 'b', 'late'].map(path => transport.request(new URL('https://example.test/' + path), 'GET'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reconnects, 1);
  release();
  await Promise.all(pending.slice(0, 2));
  releaseLate();
  assert.deepEqual(await Promise.all(pending), [
    'https://example.test/a', 'https://example.test/b', 'https://example.test/late'
  ]);
  assert.equal(reconnects, 1);
  assert.deepEqual([...attempts.values()], [2, 2, 2]);
});

test('cancelling an asset stops its cache write without disabling subsequent caching', async () => {
  const { cachePublicAssets } = await modulePromise;
  const f = fixture();
  const normalRequest = f.transport.request;
  let first = true;
  f.transport.request = async (...args) => {
    if (!first) return normalRequest(...args);
    first = false;
    return {
      status: 200, statusText: 'OK',
      headers: [['content-length', '1024'], ['cache-control', 'public, max-age=3600']],
      body: new ReadableStream({ start(controller) { controller.enqueue(originalBytes); } })
    };
  };
  cachePublicAssets(f.transport, f.storage);
  const controller = new AbortController();
  const response = await f.transport.request(
    new URL('https://cdn.example/cancelled.png'), 'GET', null, requestHeaders, controller.signal
  );
  controller.abort();
  await assert.rejects(f.flush(), { name: 'AbortError' });
  await response.body.cancel();
  await fetchAsset(f.transport);
  await f.flush();
  assert.equal(f.entries.size, 1);
  assert.ok(f.entries.has('https://cdn.example/asset.png'));
});

test('relay recovery never replays POSTs, unrelated failures, or more than one retry', async t => {
  const { recoverWispConnection } = await modulePromise;
  t.mock.method(console, 'warn', () => {});
  for (const [method, message, expectedRequests, expectedReconnects] of [
    ['POST', 'MuxTaskEnded', 1, 0], ['GET', 'TLS certificate rejected', 1, 0],
    ['GET', 'MuxTaskEnded', 2, 1],
    ['GET', 'Connect, Io: tls handshake eof', 2, 0],
    ['HEAD', 'SendRequest: BrokenPipe', 2, 0],
    ['GET', 'SendRequest: IncompleteMessage', 2, 0],
    ['POST', 'SendRequest: IncompleteMessage', 1, 0],
    ['POST', 'tls handshake eof', 1, 0]
  ]) {
    let requests = 0;
    let reconnects = 0;
    const transport = {
      client: { async replace_stream_provider() { reconnects++; } },
      async request() { requests++; throw new Error(message); }
    };
    recoverWispConnection(transport);
    await assert.rejects(transport.request(new URL('https://example.test/'), method), new RegExp(message));
    assert.equal(requests, expectedRequests);
    assert.equal(reconnects, expectedReconnects);
  }
});

test('a failed document connection reopens the native provider before its single retry', async t => {
  const { recoverWispConnection } = await modulePromise;
  t.mock.method(console, 'warn', () => {});
  const calls = [];
  const transport = {
    client: { async replace_stream_provider() { calls.push('reconnect'); } },
    async request() {
      calls.push('request');
      if (calls.length === 1) throw new Error('Connect: tls handshake eof');
      return 'document';
    }
  };
  recoverWispConnection(transport);
  const result = await transport.request(
    new URL('https://example.test/'), 'GET', null, [['sec-fetch-dest', 'document']]
  );
  assert.equal(result, 'document');
  assert.deepEqual(calls, ['request', 'reconnect', 'request']);
});
