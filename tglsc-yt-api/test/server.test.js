const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, createProxyFetch } = require('../src/server');
const { Agent } = require('undici');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function paginationClient() {
 const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
 const requests = [];
 const rendered = [];
 const errors = [];
 const classes = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
 const context = {
  state: { feedNext: 'page-2', feedVersion: 1, feedLoadingMore: false, feedAutoPaused: false },
  feedView: { classList: classes() },
  feedFooter: { classList: classes() },
  feedMoreBtn: { disabled: false, textContent: 'Load more' },
  feedObserver: { observe() {}, unobserve() {} },
  apiJson: url => new Promise((resolve, reject) => requests.push({ url, resolve, reject })),
  renderFeedVideos: videos => rendered.push(videos),
  showBanner: message => errors.push(message),
  observeFeedEnd() {}
 };
 vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf(' async function loadMoreFeed() {'), source.indexOf(' function ensureDashLoaded() {')), context);
 return { context, requests, rendered, errors, load: () => context.loadMoreFeed() };
}

test('pagination appends once while duplicate triggers share the in-flight guard', async () => {
 const client = paginationClient();
 const pending = client.load();
 await client.load();
 assert.equal(client.requests.length, 1);
 client.requests[0].resolve({ next: 'page-3', videos: [{ id: 'video' }] });
 await pending;
 assert.equal(client.rendered.length, 1);
 assert.equal(client.context.state.feedNext, 'page-3');
 assert.equal(client.context.feedMoreBtn.disabled, false);
});

test('pagination ignores responses and cleanup after navigating to another feed', async () => {
 const client = paginationClient();
 const pending = client.load();
 client.context.state.feedVersion++;
 client.context.state.feedNext = 'new-feed-page';
 client.requests[0].resolve({ next: 'old-feed-page', videos: [{ id: 'old-video' }] });
 await pending;
 assert.equal(client.rendered.length, 0);
 assert.equal(client.context.state.feedNext, 'new-feed-page');
});

test('pagination errors pause auto loading and allow an explicit retry', async () => {
 const client = paginationClient();
 const pending = client.load();
 client.requests[0].reject(new Error('Upstream unavailable'));
 await pending;
 assert.equal(client.context.state.feedAutoPaused, true);
 assert.equal(client.context.feedMoreBtn.disabled, false);
 assert.equal(client.context.feedMoreBtn.textContent, 'Retry loading videos');
 assert.deepEqual(client.errors, ['Upstream unavailable']);
 const retry = client.load();
 client.requests[1].resolve({ next: null, videos: [{ id: 'video' }] });
 await retry;
 assert.equal(client.rendered.length, 1);
 assert.equal(client.context.state.feedNext, null);
});

test('empty pages pause auto loading and repeated cursors surface an error', async () => {
 const empty = paginationClient();
 const pending = empty.load();
 empty.requests[0].resolve({ next: 'page-3', videos: [] });
 await pending;
 assert.equal(empty.context.state.feedAutoPaused, true);
 const repeated = paginationClient();
 const second = repeated.load();
 repeated.requests[0].resolve({ next: 'page-2', videos: [{ id: 'duplicate' }] });
 await second;
 assert.equal(repeated.context.state.feedAutoPaused, true);
 assert.equal(repeated.rendered.length, 0);
 assert.match(repeated.errors[0], /did not advance/);
});

function wallpaperClient(readSaved) {
 const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
 const styles = new Map();
 const warnings = [];
 const context = {
  URL, location: { origin: 'https://xylora.example' },
  localStorage: { getItem: readSaved },
  document: { documentElement: { style: {
   setProperty: (key, value) => styles.set(key, value),
   removeProperty: key => styles.delete(key)
  } } },
  console: { warn: (...args) => warnings.push(args) }
 };
 vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf(' function applyBackground() {'), source.indexOf('\n applyBackground();')), context);
 return { apply: () => context.applyBackground(), styles, warnings };
}

test('wallpaper follows saved image changes and resets to the default when cleared', () => {
 let saved = '/images/custom wallpaper.webp';
 const client = wallpaperClient(() => saved);
 client.apply();
 assert.equal(client.styles.get('--wallpaper'), 'url("https://xylora.example/images/custom%20wallpaper.webp")');
 saved = 'data:image/png;base64,aGVsbG8=';
 client.apply();
 assert.equal(client.styles.get('--wallpaper'), 'url("data:image/png;base64,aGVsbG8=")');
 saved = null;
 client.apply();
 assert.equal(client.styles.has('--wallpaper'), false);
 assert.equal(client.warnings.length, 0);
});

test('invalid wallpaper protocols and unavailable storage are reported without breaking the client', () => {
 const invalid = wallpaperClient(() => 'javascript:alert(1)');
 invalid.styles.set('--wallpaper', 'previous image');
 invalid.apply();
 assert.equal(invalid.styles.has('--wallpaper'), false);
 assert.equal(invalid.warnings.length, 1);
 const unavailable = wallpaperClient(() => { throw new Error('Storage disabled'); });
 assert.doesNotThrow(unavailable.apply);
 assert.equal(unavailable.warnings.length, 1);
});

test('proxied fetch accepts native Node Requests with POST bodies and preserves aborts', async () => {
 const agent = new Agent();
 const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ method: req.method, body: Buffer.concat(chunks).toString() }));
 });
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
 const base = `http://127.0.0.1:${server.address().port}`;
 const fetch = createProxyFetch(agent);
 try {
  const response = await fetch(new Request(base + '/search', {
   method: 'POST', body: '{"query":"blender"}', headers: { 'content-type': 'application/json' }
  }));
  assert.deepEqual(await response.json(), { method: 'POST', body: '{"query":"blender"}' });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(fetch(new Request(base + '/aborted', { signal: controller.signal })), { name: 'AbortError' });
 } finally {
  await agent.close();
  await new Promise(resolve => server.close(resolve));
 }
});

test('standalone server serves temp Watch UI, /config.json, /healthz, and optional API key guard', async () => {
 process.env.WATCH_MOUNT_PATH = '/api/watch';
 process.env.WATCH_API_KEY = 'demo-secret';
 const { app } = createApp();
 const server = await new Promise(resolve => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
 });
 const base = `http://127.0.0.1:${server.address().port}`;

 try {
  const htmlRes = await fetch(`${base}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert(html.includes('tglsc-yt-api') && html.includes('video-player'));

  const jsRes = await fetch(`${base}/app.js`);
  assert.equal(jsRes.status, 200);
  const cssRes = await fetch(`${base}/styles.css`);
  assert.equal(cssRes.status, 200);

  const cfgRes = await fetch(`${base}/config.json`);
  assert.equal(cfgRes.status, 200);
  const cfg = await cfgRes.json();
  assert.deepEqual(cfg, { mountPath: '/api/watch', authRequired: true });

  const healthRes = await fetch(`${base}/healthz`);
  const health = await healthRes.json();
  assert.equal(health.mountPath, '/api/watch');
  assert.equal(health.dependencies.dashjs, true);
  assert.equal(health.dependencies.youtubei, true);

  const unauthRes = await fetch(`${base}/api/watch/videos/bad-id/playback`);
  assert.equal(unauthRes.status, 401);

  const authBadIdRes = await fetch(`${base}/api/watch/videos/bad-id/playback`, {
   headers: { 'x-api-key': 'demo-secret' }
  });
  assert.equal(authBadIdRes.status, 400);
 } finally {
  delete process.env.WATCH_MOUNT_PATH;
  delete process.env.WATCH_API_KEY;
  server.closeAllConnections?.();
  await new Promise(resolve => server.close(resolve));
 }
});
