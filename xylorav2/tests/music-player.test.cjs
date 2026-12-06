const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const publicDir = path.join(__dirname, '../public');
const html = fs.readFileSync(path.join(publicDir, 'spotify.html'), 'utf8')
  .replace('/* cover colour for lyrics box / mini */', 'window.__musicTest={audio,P,playQueue,scheduleLyric};\n/* cover colour for lyrics box / mini */');
const yamlCode = fs.readFileSync(path.join(publicDir, 'js/js-yaml-4.3.2.min.js'), 'utf8');

test('playback and timed lyric state stay shared with the floating player', async () => {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(html, {
    url: 'https://xylora.org/spotify.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.eval(yamlCode);
      window.HTMLElement.prototype.scrollTo = function ({ top }) { this.scrollTop = top; };
      window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      window.AbortSignal.timeout = () => new window.AbortController().signal;
      window.fetch = async raw => {
        const url = new URL(raw, window.location.href);
        if (url.hostname === 'api.audius.co') {
          return { ok: true, json: async () => ({ data: [{
            id: 'song123', title: 'Example', user: { name: 'Artist' }, duration: 180,
            is_available: true, is_streamable: true, is_stream_gated: false, access: { stream: true }
          }] }) };
        }
        if (url.pathname === '/api/mapi' && url.searchParams.get('u')?.includes('api.qijieya.cn')) {
          return { ok: true, json: async () => [] };
        }
        return { ok: true, status: 200, json: async () => ({ data: [] }), text: async () => '' };
      };
      const media = window.HTMLMediaElement.prototype;
      Object.defineProperty(media, 'paused', { get() { return this._paused !== false; } });
      Object.defineProperty(media, 'duration', { get() { return 180; } });
      media.load = function () {
        const current = this.src;
        if (current) setTimeout(() => {
          if (this.src === current) this.dispatchEvent(new window.Event('loadedmetadata'));
        }, 5);
      };
      media.pause = function () { this._paused = true; this.dispatchEvent(new window.Event('pause')); };
      media.play = function () {
        this._paused = false;
        const current = this.src;
        setTimeout(() => {
          if (this.src === current) this.dispatchEvent(new window.Event('playing'));
        }, 5);
        return Promise.resolve();
      };
    }
  });
  const pip = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://xylora.org/' });
  pip.window.HTMLElement.prototype.scrollTo = function ({ top }) { this.scrollTop = top; };
  try {
    const { audio, P, playQueue } = dom.window.__musicTest;
    await playQueue([{ id: 1, title: 'Example', full: 'Example', artist: 'Artist', dur: 180, cover: '' }]);
    assert.equal(P.failed, false);
    assert.match(audio.src, /api\.audius\.co/);
    for (let i = 0; i < 40 && !P.lyricsDone; i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(P.lyricsDone, true);
    P.lyrics = { synced: true, lines: [{ t: 1, s: 'Alpha beta', parts: [
      { t: 1, end: 2, s: 'Alpha ' }, { t: 3, end: 4, s: 'beta' }
    ] }] };
    P.lyricsDone = true;
    audio.currentTime = 3.2;
    assert.equal(dom.window.xyloraPlayer.state().lyricWord, 1);
    dom.window.xyloraPip(pip.window);
    assert.ok(pip.window.document.getElementById('mini'));
    assert.equal(audio.paused, false);
    assert.equal(dom.window.xyloraPlayer.state().lyricWord, 1);
    const words = pip.window.document.querySelectorAll('#mLl p[data-i="0"] .w');
    assert.equal(words.length, 2);
    assert.equal(words[1].classList.contains('current'), true);
    pip.window.dispatchEvent(new pip.window.Event('pagehide'));
    assert.ok(dom.window.document.getElementById('mini'));
    assert.equal(audio.paused, false);

    P.lyrics = { synced: true, lines: [{ t: 0, s: 'One two', parts: [
      { t: 0, end: 2, s: 'One ' }, { t: 2, end: 3, s: 'two' }
    ] }, { t: 5, s: 'Next' }] };
    audio.currentTime = 1.999;
    let shortTimers = 0;
    const originalSetTimeout = dom.window.setTimeout;
    dom.window.setTimeout = function (callback, delay, ...args) {
      if (delay >= 20 && delay <= 25) shortTimers++;
      return originalSetTimeout.call(this, callback, delay, ...args);
    };
    dom.window.__musicTest.scheduleLyric();
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.equal(shortTimers, 1, 'stalled audio must not repeatedly reschedule lyric updates');
    audio.currentTime = 2.1;
    audio.dispatchEvent(new dom.window.Event('timeupdate'));
    assert.equal(dom.window.xyloraPlayer.state().lyricWord, 1);
    dom.window.setTimeout = originalSetTimeout;
    assert.deepEqual(errors, []);
  } finally {
    pip.window.close();
    dom.window.close();
  }
});
