const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../public/spotify.html'), 'utf8');
const code = html.slice(html.indexOf('async function tryResolvedSources('), html.indexOf('async function loadCurrent('));
const resolverCode = html.slice(html.indexOf('const MET="https://api.qijieya.cn/meting/";'), html.indexOf('/* ------------ lyrics ------------ */'));

function fixture(tryUrl) {
  const context = vm.createContext({ console, audio: {}, playTok: 1, tryUrl });
  vm.runInContext(code, context);
  return context;
}

test('a ready Audius result can play without waiting for a slow primary resolver', async () => {
  const context = fixture(async url => url === 'audius' ? 'playing' : 'error');
  const slow = new Promise(() => {});
  const result = await Promise.race([
    context.tryResolvedSources({ id: 1, dur: 180 }, 1, 0, slow,
      Promise.resolve({ status: 'available', urls: ['audius'] })),
    new Promise(resolve => setTimeout(() => resolve('timed out'), 500))
  ]);
  assert.equal(result, 'playing');
});

test('a broken fast source falls back to the later matching provider', async () => {
  const tried = [];
  const context = fixture(async (url, token, start, want) => {
    tried.push([url, want.dur]);
    return url === 'bad' ? 'duration-mismatch' : 'playing';
  });
  const result = await context.tryResolvedSources({ id: 2, dur: 180 }, 1, 0,
    new Promise(resolve => setTimeout(() => resolve({ urls: ['good'], want: { dur: 180, tol: 8 } }), 20)),
    Promise.resolve({ status: 'available', urls: ['bad'] }));
  assert.equal(result, 'playing');
  assert.deepEqual(tried, [['bad', 180], ['good', 180]]);
});

test('skipping a track while a provider is resolving never starts the old track', async () => {
  let resolveSource;
  const source = new Promise(resolve => { resolveSource = resolve; });
  const tried = [];
  const context = fixture(async url => { tried.push(url); return 'playing'; });
  const result = context.tryResolvedSources({ id: 3, dur: 180 }, 1, 0, source, new Promise(() => {}));
  context.playTok = 2;
  resolveSource({ urls: ['old'], want: { dur: 180, tol: 8 } });
  assert.equal(await result, 'cancelled');
  assert.deepEqual(tried, []);
});

test('resolver starts with a ready match but waits for late alternatives on retry', async () => {
  const counts = new Map();
  const context = vm.createContext({
    URL, URLSearchParams, AbortSignal, console, PX: true, clearTimeout,
    setTimeout(fn, delay) {
      const timer = setTimeout(fn, delay);
      if (delay > 10000) timer.unref();
      return timer;
    },
    pf: async url => {
      const server = new URL(url).searchParams.get('server');
      counts.set(server, (counts.get(server) || 0) + 1);
      if (server === 'migu') await new Promise(resolve => setTimeout(resolve, 600));
      const items = ['netease', 'migu'].includes(server) ? [{
        name: 'Example', artist: 'Artist',
        url: `https://api.qijieya.cn/meting/?server=${server}&type=url&id=1`
      }] : [];
      return { ok: true, json: async () => items };
    }
  });
  vm.runInContext(resolverCode, context);
  const track = { id: 'song', title: 'Example', full: 'Example', artist: 'Artist', dur: 180 };
  const start = Date.now();
  const first = await context.resolveSource(track);
  assert.ok(Date.now() - start < 550, 'initial result should not wait for the slow source');
  assert.equal(first.urls.length, 1);
  vm.runInContext('srcCache.delete("song")', context);
  const retry = await context.resolveSource(track, true);
  assert.equal(retry.urls.length, 2);
  assert.equal(counts.get('migu'), 1, 'retry should share the in-flight provider request');
});
