const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const http = require('node:http');
const Fastify = require('fastify');
const { registerYoutubeProxy } = require('../lib/youtube-proxy.cjs');

const html = fs.readFileSync(require('node:path').join(__dirname, '../public/sjv2/browse.html'), 'utf8');
const helpers = html.slice(html.indexOf('function getYouTubeAppUrl('), html.indexOf('function installFrameErrorHandler('));

function routing() {
  const calls = [];
  const tab = { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', iframe: {}, frame: {
    go(url) { calls.push(url); }, reload() { calls.push('proxy reload'); }
  } };
  const context = {
    URL, URLSearchParams, location: { origin: 'https://xylora.org' },
    getActiveTab: () => tab
  };
  vm.runInNewContext(helpers, context);
  return { context, tab, calls };
}

test('YouTube hosts, watch links, Shorts and search all open the hosted client', () => {
  const { context: c } = routing();
  for (const host of ['youtube.com', 'www.youtube.com', 'm.youtube.com']) {
    assert.equal(c.getYouTubeAppUrl(`https://${host}/`), '/api/youtube/');
    assert.equal(c.getYouTubeAppUrl(`https://${host}/watch?v=aqz-KE-bpKQ`), '/api/youtube/?v=aqz-KE-bpKQ');
  }
  for (const url of ['https://youtu.be/aqz-KE-bpKQ', 'https://youtube.com/shorts/aqz-KE-bpKQ', 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ']) {
    assert.equal(c.getYouTubeAppUrl(url), '/api/youtube/?v=aqz-KE-bpKQ');
  }
  assert.equal(c.getYouTubeAppUrl('https://youtube.com/results?search_query=blender+film'), '/api/youtube/?q=blender+film');
  for (const url of ['https://youtube.com.evil.example/', 'https://notyoutube.com/', 'https://example.com/?v=aqz-KE-bpKQ', 'ftp://youtube.com/']) {
    assert.equal(c.getYouTubeAppUrl(url), null);
  }
});

test('hosted navigation stays local on reload and returns to the normal proxy for other sites', () => {
  const { context: c, tab, calls } = routing();
  c.navigateTabToUrl(tab, tab.url);
  assert.equal(tab.iframe.src, '/api/youtube/?v=aqz-KE-bpKQ');
  c.reloadActiveTab();
  assert.deepEqual(calls, []);
  c.navigateTabToUrl(tab, 'https://youtube.com/results?search_query=blender');
  assert.equal(tab.url, 'https://www.youtube.com/results?search_query=blender');
  c.reloadActiveTab();
  assert.equal(tab.iframe.src, '/api/youtube/?q=blender');
  c.navigateTabToUrl(tab, 'https://example.com/');
  assert.deepEqual(calls, ['https://example.com/']);
  tab.url = 'https://example.com/';
  c.reloadActiveTab();
  assert.deepEqual(calls, ['https://example.com/', 'proxy reload']);
});

test('address bar and history translate only the same-origin hosted client back to YouTube', () => {
  const { context: c } = routing();
  assert.equal(c.getYouTubeSourceUrl('https://xylora.org/api/youtube/?v=aqz-KE-bpKQ'), 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(c.getYouTubeSourceUrl('https://xylora.org/api/youtube/?q=blender+film'), 'https://www.youtube.com/results?search_query=blender%20film');
  assert.equal(c.getYouTubeSourceUrl('https://xylora.org/api/youtube/'), 'https://www.youtube.com/');
  assert.equal(c.getYouTubeSourceUrl('https://other.example/api/youtube/'), null);
  assert.equal(c.getYouTubeSourceUrl('https://xylora.org/api/youtube/app.js'), null);
});

test('YouTube gateway preserves public paths, query strings, media ranges and HEAD without forwarding cookies', async t => {
  const upstream = http.createServer((req, res) => {
    if (req.url.startsWith('/api/youtube/watch/videos/')) {
      assert.equal(req.headers.range, 'bytes=0-3');
      res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-3/100', 'content-length': '4', 'accept-ranges': 'bytes' });
      res.end(Buffer.from([0, 1, 2, 255]));
    } else {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ url: req.url, ip: req.headers['x-forwarded-for'], cookie: req.headers.cookie }));
    }
  });

  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const app = Fastify();
  registerYoutubeProxy(app, { origin: `http://127.0.0.1:${upstream.address().port}` });
  t.after(async () => { await app.close(); upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); });
  const config = await app.inject({ url: '/api/youtube/config.json?test=1', headers: { cookie: 'sid=must-not-be-forwarded' } });
  assert.deepEqual(config.json(), { url: '/config.json?test=1', ip: '127.0.0.1' });
  const search = await app.inject('/api/youtube/watch/search?q=blender%20film');
  assert.equal(search.json().url, '/api/youtube/watch/search?q=blender%20film');
  for (const method of ['GET', 'HEAD']) {
    const response = await app.inject({ method, url: '/api/youtube/watch/videos/aqz-KE-bpKQ/stream?track=137', headers: { range: 'bytes=0-3' } });
    assert.equal(response.statusCode, 206);
    assert.equal(response.headers['content-range'], 'bytes 0-3/100');
    assert.deepEqual(response.rawPayload, method === 'HEAD' ? Buffer.alloc(0) : Buffer.from([0, 1, 2, 255]));
  }
});

test('closing the API host cancels active upstream video streams', { timeout: 5000 }, async t => {
  let markClosed;
  const closed = new Promise(resolve => { markClosed = resolve; });
  const upstream = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'video/mp4' });
    res.write(Buffer.from([0, 1, 2, 3]));
    res.once('close', markClosed);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const app = Fastify();
  registerYoutubeProxy(app, { origin: `http://127.0.0.1:${upstream.address().port}` });
  await app.listen({ host: '127.0.0.1', port: 0 });
  t.after(async () => { await app.close(); upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); });
  const response = await fetch(`http://127.0.0.1:${app.server.address().port}/api/youtube/watch/videos/aqz-KE-bpKQ/stream`);
  assert.equal(response.status, 200);
  await app.close();
  await closed;
});
