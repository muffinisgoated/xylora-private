const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../public/spotify.html'), 'utf8');
const yamlCode = fs.readFileSync(path.join(__dirname, '../public/js/js-yaml-4.3.2.min.js'), 'utf8');
const lyricCode = html.slice(html.indexOf('const lycache=new Map();'), html.indexOf('/* ------------ player state ------------ */'));
const indexCode = html.slice(html.indexOf('function lyricIndex(time)'), html.indexOf('function syncLyric('));
const renderCode = html.slice(html.indexOf('function lyricsHTML()'), html.indexOf('function renderLyrics()'));
const scrollCode = html.slice(html.indexOf('const lyricScrolls=new WeakMap();'), html.indexOf('function lyricIndex(time)'));
const syncCode = html.slice(html.indexOf('function syncLyric('), html.indexOf('let lyricTimer=0;'));
const playerStateCode = html.slice(html.indexOf('window.xyloraPlayer={'), html.indexOf('window.xyloraPip='));

function playerContext(lyrics, options = {}) {
  const context = vm.createContext({
    URL, URLSearchParams, AbortSignal, console,
    location: { href: 'https://example.test/spotify.html', origin: 'https://example.test' },
    PX: false,
    px: url => url,
    post() {},
    norm: value => String(value || '').toLowerCase(),
    VARIANT: /live/i,
    P: { lyrics: null },
    fetch: async url => {
      if (url.startsWith('https://music.163.com/')) return { ok: true, json: async () => ({ yrc: { lyric: lyrics }, lrc: { lyric: options.providerLrc } }) };
      if (url.startsWith('https://lrclib.net/api/search') && options.searchResults) {
        return { ok: true, json: async () => options.searchResults };
      }
      return { status: 404 };
    }
  });
  vm.runInContext(yamlCode + '\n' + lyricCode + '\n' + indexCode, context);
  return context;
}

test('word timings survive translated credits and fullwidth punctuation', async () => {
  const context = playerContext([
    '[0,500](0,500,0)\u6b4c\u624b: Artist',
    '[1000,4000](1000,500,0)Alpha\uff01 (3500,500,0)beta',
    '[7000,1000](7000,500,0)Later'
  ].join('\n'), {
    providerLrc: '[00:01.00]Provider line',
    searchResults: [{ trackName: 'Example', artistName: 'Artist', duration: 10, syncedLyrics: '[00:01.00]Matched line' }]
  });
  const lyrics = await context.getLyrics(
    { id: 1, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve(null),
    'https://api.qijieya.cn/meting/?server=netease&type=url&id=123'
  );
  assert.equal(lyrics.lines.length, 2);
  assert.equal(lyrics.lines[0].parts.length, 2);
  assert.equal(lyrics.lines[0].parts[0].s, 'Alpha\uff01 ');
  assert.equal(context.lyricWordIndex(lyrics.lines[0], lyrics.lines[1], 2), 0);
  assert.ok(2 >= lyrics.lines[0].parts[0].end);
  assert.equal(context.lyricWordIndex(lyrics.lines[0], lyrics.lines[1], 3.6), 1);
  context.P.lyrics = lyrics;
  assert.equal(context.lyricIndex(6.9), 0);
  assert.equal(context.lyricIndex(7), 1);
});

test('source-matched line timings take priority over plain lyrics when seeking', async () => {
  const context = playerContext('', {
    providerLrc: '[00:01.00]First\n[00:05.00]Second\n[00:09.00]Third',
    searchResults: [{ trackName: 'Example', artistName: 'Artist', duration: 10, plainLyrics: 'First\nSecond\nThird' }]
  });
  const lyrics = await context.getLyrics(
    { id: 4, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve(null),
    'https://api.qijieya.cn/meting/?server=netease&type=url&id=123'
  );
  assert.equal(lyrics.synced, true);
  context.P.lyrics = lyrics;
  assert.equal(context.lyricIndex(0), -1);
  assert.equal(context.lyricIndex(6), 1);
  assert.equal(context.lyricIndex(9.5), 2);
});

test('matching synchronized LRCLIB lyrics remain preferred over provider line timings', async () => {
  const context = playerContext('', {
    providerLrc: '[00:01.00]Provider',
    searchResults: [{ trackName: 'Example', artistName: 'Artist', duration: 10, syncedLyrics: '[00:02.00]Matched' }]
  });
  const lyrics = await context.getLyrics(
    { id: 5, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve(null),
    'https://api.qijieya.cn/meting/?server=netease&type=url&id=123'
  );
  assert.equal(lyrics.synced, true);
  assert.equal(lyrics.lines[0].s, 'Matched');
  assert.equal(lyrics.lines[0].t, 2);
});

test('plain lyrics remain available when no synchronized lyrics exist', async () => {
  const context = playerContext('', {
    searchResults: [{ trackName: 'Example', artistName: 'Artist', duration: 10, plainLyrics: 'First\nSecond' }]
  });
  const lyrics = await context.getLyrics(
    { id: 6, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve(null),
    'https://api.qijieya.cn/meting/?server=netease&type=url&id=123'
  );
  assert.equal(lyrics.synced, false);
  assert.equal(lyrics.lines.length, 2);
});

test('alternate word timings require multiple unique lines aligned to the selected recording', async () => {
  const yrc = [
    '[10000,1000](10000,500,0)First phrase',
    '[20000,1000](20000,500,0)Second phrase',
    '[30000,1000](30000,500,0)Third phrase',
    '[40000,1000](40000,500,0)Fourth phrase'
  ].join('\n');
  const candidate = 'https://api.qijieya.cn/meting/?server=netease&type=url&id=123';
  const searchResults = [{ trackName: 'Example', artistName: 'Artist', duration: 50,
    syncedLyrics: '[00:10.00]First phrase\n[00:20.00]Second phrase\n[00:30.00]Third phrase\n[00:40.00]Fourth phrase' }];
  const context = playerContext(yrc, { searchResults });
  const lyrics = await context.getLyrics(
    { id: 7, title: 'Example', artist: 'Artist', dur: 50 },
    Promise.resolve({ urls: [candidate] }), 'https://example.test/other-audio'
  );
  assert.equal(lyrics.lines[0].parts[0].s, 'First phrase');

  const mismatched = playerContext(yrc, {
    searchResults: [{ ...searchResults[0], syncedLyrics: searchResults[0].syncedLyrics.replace('00:40.00', '00:45.00') }]
  });
  const fallback = await mismatched.getLyrics(
    { id: 8, title: 'Example', artist: 'Artist', dur: 50 },
    Promise.resolve({ urls: [candidate] }), 'https://example.test/other-audio'
  );
  assert.equal(fallback.lines[0].parts, undefined);
  assert.equal(fallback.lines[3].t, 45);
});

test('alternate timings are not used without independently synchronized reference lyrics', async () => {
  const context = playerContext('[1000,1000](1000,500,0)First phrase');
  const lyrics = await context.getLyrics(
    { id: 9, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve({ urls: ['https://api.qijieya.cn/meting/?server=netease&type=url&id=123'] }),
    'https://example.test/other-audio'
  );
  assert.equal(lyrics, null);
});

test('line-only lyrics do not invent word timing during pauses', () => {
  const context = playerContext('');
  const line = { t: 1, s: 'Alpha beta gamma' };
  const next = { t: 10, s: 'Next line' };
  for (const time of [1, 3, 6, 9.9]) {
    assert.equal(context.lyricWordIndex(line, next, time), -1);
  }
});

test('empty timed segments preserve surrounding words and instrumental gaps', () => {
  const context = playerContext('');
  const lines = context.parseYrc([
    '[1000,4000](1000,200,0) (1200,400,0)Alpha(1600,200,0) (3000,500,0)beta',
    '[6000,1000](6000,1000,0) ',
    '[8000,1000](8000,500,0)Next'
  ].join('\n'));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].s, 'Alpha beta');
  assert.equal(lines[0].parts.length, 2);
  assert.equal(lines[0].parts[0].s, ' Alpha ');
  assert.equal(lines[0].parts[1].t, 3);
  assert.equal(context.lyricWordIndex(lines[0], lines[1], 2.5), 0);
  assert.equal(context.lyricWordIndex(lines[0], lines[1], 3), 1);
  assert.equal(lines[1].s, '');
  assert.equal(context.lyricWordIndex(lines[1], lines[2], 6.5), -1);
});

test('invalid word timestamps still reject unreliable timed lyrics', () => {
  const context = playerContext('');
  const lines = context.parseYrc('[1000,1000](1000,400,0)Alpha (5000,100,0)beta');
  assert.equal(lines.length, 0);
});

test('LRCLIB word timestamps preserve spaces and use the next timestamp when end is absent', async () => {
  const lyricsfile = [
    "version: '1.0'",
    'lines:',
    '  - start_ms: 1000',
    '    end_ms: 4000',
    "    text: 'Alpha beta'",
    '    words:',
    "      - text: 'Alpha '",
    '        start_ms: 1000',
    "      - text: 'beta'",
    '        start_ms: 3000',
    '        end_ms: 3500'
  ].join('\n');
  const context = playerContext('', {
    searchResults: [
      { trackName: 'Example', artistName: 'Artist', duration: 10, syncedLyrics: '[00:01.00]Alpha beta' },
      { trackName: 'Example', artistName: 'Artist', duration: 10, hasWordSync: true, lyricsfile }
    ]
  });
  const lyrics = await context.getLyrics({ id: 21, title: 'Example', artist: 'Artist', dur: 10 }, Promise.resolve(null));
  assert.equal(lyrics.lines[0].parts[0].s, 'Alpha ');
  assert.equal(lyrics.lines[0].parts[0].end, 3);
  assert.equal(lyrics.lines[0].parts[1].t, 3);
  assert.equal(lyrics.lines[0].parts[1].end, 3.5);
  assert.equal(context.lyricWordIndex(lyrics.lines[0], null, 3.1), 1);
});

test('invalid LRCLIB word timestamps fall back to line timing', async () => {
  const context = playerContext('', {
    searchResults: [{
      trackName: 'Example', artistName: 'Artist', duration: 10, hasWordSync: true,
      syncedLyrics: '[00:01.00]Alpha beta',
      lyricsfile: 'lines:\n  - start_ms: 1000\n    end_ms: 2000\n    text: Alpha beta\n    words:\n      - text: Alpha\n        start_ms: 5000'
    }]
  });
  const lyrics = await context.getLyrics({ id: 22, title: 'Example', artist: 'Artist', dur: 10 }, Promise.resolve(null));
  assert.equal(lyrics.synced, true);
  assert.equal(lyrics.lines[0].s, 'Alpha beta');
  assert.equal(lyrics.lines[0].parts, undefined);
});

test('word-timed lyrics from a different duration do not replace the matching recording', async () => {
  const context = playerContext('', {
    searchResults: [
      { trackName: 'Example', artistName: 'Artist', duration: 10, syncedLyrics: '[00:01.00]Matched' },
      { trackName: 'Example', artistName: 'Artist', duration: 80, hasWordSync: true,
        lyricsfile: 'lines:\n  - start_ms: 1000\n    end_ms: 2000\n    text: Wrong\n    words:\n      - text: Wrong\n        start_ms: 1000' }
    ]
  });
  const lyrics = await context.getLyrics({ id: 23, title: 'Example', artist: 'Artist', dur: 10 }, Promise.resolve(null));
  assert.equal(lyrics.lines[0].s, 'Matched');
  assert.equal(lyrics.lines[0].parts, undefined);
});

test('mixed-language songs retain their genuine word timings', async () => {
  const context = playerContext([
    '[1000,1000](1000,500,0)Alpha',
    '[3000,1000](3000,500,0)\u3053\u3093\u306b\u3061\u306f',
    '[5000,1000](5000,500,0)Beta'
  ].join('\n'));
  const lyrics = await context.getLyrics(
    { id: 2, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve(null),
    'https://api.qijieya.cn/meting/?server=netease&type=url&id=456'
  );
  assert.equal(lyrics.lines.length, 3);
  assert.equal(lyrics.lines[1].parts[0].s, '\u3053\u3093\u306b\u3061\u306f');
});

test('unrelated predominantly non-Latin lyrics are not used for a Latin track', async () => {
  const context = playerContext([
    '[1000,1000](1000,500,0)\u3053\u3093\u306b\u3061\u306f',
    '[3000,1000](3000,500,0)\u3055\u3088\u3046\u306a\u3089'
  ].join('\n'));
  const lyrics = await context.getLyrics(
    { id: 3, title: 'Example', artist: 'Artist', dur: 10 },
    Promise.resolve(null),
    'https://api.qijieya.cn/meting/?server=netease&type=url&id=789'
  );
  assert.equal(lyrics, null);
});

test('line-only lyrics render as one line without inventing word timestamps', () => {
  const context = playerContext('');
  context.esc = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  context.P.cur = () => ({ id: 1 });
  context.P.lyrics = { synced: true, lines: [{ t: 1, s: 'Alpha  <beta>' }, { t: 5, s: '' }] };
  vm.runInContext(renderCode, context);
  const result = context.lyricsHTML();
  assert.match(result, /data-i="0" class="line-only"/);
  assert.match(result, /class="w line-text">Alpha  &lt;beta><\/span>/);
  assert.match(result, /data-i="1"[^>]*><span class="gap">/);
  assert.equal(context.lyricWordIndex(context.P.lyrics.lines[0], context.P.lyrics.lines[1], 2), -1);
});

test('real word timings retain the timed-word rendering', () => {
  const context = playerContext('');
  context.esc = String;
  context.P.cur = () => ({ id: 1 });
  context.P.lyrics = { synced: true, lines: [{ t: 1, s: 'Alpha beta', parts: [
    { t: 1, end: 1.5, s: 'Alpha ' }, { t: 3, end: 3.5, s: 'beta' }
  ] }] };
  vm.runInContext(renderCode, context);
  const result = context.lyricsHTML();
  assert.equal((result.match(/class="w"/g) || []).length, 2);
  assert.doesNotMatch(result, /line-word/);
  assert.doesNotMatch(result, /class="line-only"/);
  assert.equal(context.lyricWordIndex(context.P.lyrics.lines[0], null, 2), 0);
  assert.equal(context.lyricWordIndex(context.P.lyrics.lines[0], null, 3), 1);
});

test('built-in mini-player receives the actual current word and timing state', () => {
  const context = playerContext('');
  context.window = {};
  context.muted = false;
  context.volume = 0.8;
  context.toggle = context.next = context.prev = context.seekTo = context.setVol = () => {};
  context.audio = { duration: 10, currentTime: 3.2, paused: false, ended: false };
  context.P.cur = () => ({ id: 1, title: 'Example', artist: 'Artist', dur: 10 });
  context.P.lyricsDone = true;
  context.P.lyrics = { synced: true, lines: [{ t: 1, s: 'Alpha beta', parts: [
    { t: 1, end: 2, s: 'Alpha ' }, { t: 3, end: 4, s: 'beta' }
  ] }] };
  vm.runInContext(playerStateCode, context);
  const state = context.window.xyloraPlayer.state();
  assert.equal(state.lyricWord, 1);
  assert.equal(state.lyricWordActive, true);
  assert.equal(state.lyricWordTimed, true);
  assert.deepEqual(Array.from(state.lyricParts), ['Alpha ', 'beta']);
  context.audio.currentTime = 4.5;
  assert.equal(context.window.xyloraPlayer.state().lyricWordActive, false);
});

test('timed words keep fading after the vocal ends without staying current', () => {
  const context = playerContext('');
  const classes = new Set();
  const word = {
    classList: {
      contains: name => classes.has(name),
      toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name)
    },
    style: { setProperty() {} }
  };
  const paragraph = {
    dataset: {},
    classList: { toggle() {} },
    querySelectorAll: () => [word]
  };
  context.lyBoxes = () => [{ querySelector: () => paragraph }];
  context.audio = { currentTime: 1, playbackRate: 1 };
  context.P.cur = () => ({ id: 1 });
  context.P.lyIdx = 0;
  context.P.lyrics = { synced: true, lines: [{ t: 1, s: 'Alpha', parts: [{ t: 1, end: 1.5, s: 'Alpha' }] }] };
  vm.runInContext(syncCode, context);

  context.syncLyric();
  assert.equal(classes.has('current'), true);
  context.audio.currentTime = 2.4;
  context.syncLyric();
  assert.equal(classes.has('current'), false);
  assert.equal(classes.has('glow'), true);
  context.audio.currentTime = 2.9;
  context.syncLyric();
  assert.equal(classes.has('glow'), false);
});

test('lyric slides center lines gradually and retarget during rapid changes', () => {
  const context = playerContext('');
  const frames = new Map();
  let nextFrame = 0;
  const win = {
    requestAnimationFrame(fn) { const id = ++nextFrame; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); }
  };
  const el = {
    ownerDocument: { defaultView: win },
    scrollTop: 100, scrollHeight: 1000, clientHeight: 200,
    scrollTo({ top, behavior }) { assert.equal(behavior, 'instant'); this.scrollTop = top; }
  };
  const step = time => { const [id, fn] = frames.entries().next().value; frames.delete(id); fn(time); };
  vm.runInContext(scrollCode, context);

  context.slideLyricView(el, { offsetTop: 400, offsetHeight: 40 });
  step(0);
  assert.equal(el.scrollTop, 100);
  step(350);
  assert.ok(el.scrollTop > 100 && el.scrollTop < 320);
  const interruptedAt = el.scrollTop;
  context.slideLyricView(el, { offsetTop: 600, offsetHeight: 40 });
  assert.equal(frames.size, 1);
  step(400);
  assert.equal(el.scrollTop, interruptedAt);
  step(1100);
  assert.equal(el.scrollTop, 520);
  assert.equal(frames.size, 0);

  context.slideLyricView(el, { offsetTop: 400, offsetHeight: 40 });
  assert.equal(frames.size, 1);
  context.slideLyricView(el, { offsetTop: 700, offsetHeight: 40 }, true);
  assert.equal(el.scrollTop, 620);
  assert.equal(frames.size, 0);
  context.slideLyricView(el, null, true);
  assert.equal(el.scrollTop, 0);
});

test('seeking within the active lyric line recenters it immediately', () => {
  const context = playerContext('');
  const paragraph = { dataset: {}, classList: { toggle() {} }, querySelectorAll: () => [] };
  const document = {};
  const box = { ownerDocument: document, offsetParent: {}, querySelector: () => paragraph };
  const calls = [];
  context.document = document;
  context.lyBoxes = () => [box];
  context.slideLyricView = (...args) => calls.push(args);
  context.audio = { currentTime: 6, playbackRate: 1 };
  context.P.cur = () => ({ id: 1 });
  context.P.lyIdx = 1;
  context.P.lyrics = { synced: true, lines: [{ t: 1, s: 'First' }, { t: 5, s: 'Second' }] };
  vm.runInContext(syncCode, context);

  context.syncLyric(true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], paragraph);
  assert.equal(calls[0][2], true);
});
