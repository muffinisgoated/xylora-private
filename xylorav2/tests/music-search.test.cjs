const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../public/spotify.html'), 'utf8');
const code = html.slice(html.indexOf('let searchGeneration=0;'), html.indexOf('function listPage('));

async function searchFixture({ songs = [], artists = [], artistSongs = [], youtube = [] }) {
  const dom = { innerHTML: '', querySelectorAll: () => [] };
  const context = vm.createContext({
    console, V: dom, view: { name: 'search', q: 'query' }, setBg() {},
    dzCached: async path => ({ data: path.startsWith('search/artist') ? artists : path.startsWith('search/album') ? [] : songs }),
    TL: items => items, rankSearchTracks: (q, tracks) => tracks,
    rankSearchArtists: (q, items) => items, ytmSearch: async () => youtube,
    artistTop: async () => artistSongs, relatedArtists: async () => [],
    esc: String, card: () => '', trackRows: tracks => tracks.map(t => t.title).join(','),
    IC: { play: '' }, isLiked: () => false, fmt: String,
    bindRows() {}, bindCards() {}, $: () => ({}), playQueue() {}, openArtist() {}
  });
  vm.runInContext(code, context);
  await context.renderSearch({ q: 'query' });
  return dom.innerHTML;
}

test('song searches keep the matching song ahead of unrelated popular songs', async () => {
  const output = await searchFixture({
    songs: [{ id: 1, title: 'Desired song', artist: 'Artist', artistId: 2 }],
    artistSongs: [{ id: 3, title: 'Popular unrelated song', artist: 'Artist', artistId: 2 }]
  });
  const section = output.slice(output.indexOf('id="ms"'));
  assert.ok(section.indexOf('Desired song') < section.indexOf('Popular unrelated song') || !section.includes('Popular unrelated song'));
  assert.match(section, /Desired song/);
});

test('empty Deezer results fall back to another catalog', async () => {
  const output = await searchFixture({ youtube: [{ id: 'yt:123', title: 'Found elsewhere', artist: 'Artist' }] });
  assert.match(output, /Found elsewhere/);
});

test('artist searches still put popular tracks first', async () => {
  const output = await searchFixture({
    songs: [{ id: 1, title: 'Query match', artist: 'Artist', artistId: 2 }],
    artists: [{ id: 2, name: 'Artist' }],
    artistSongs: [{ id: 3, title: 'Popular artist track', artist: 'Artist', artistId: 2 }]
  });
  const section = output.slice(output.indexOf('id="ms"'));
  assert.ok(section.indexOf('Popular artist track') < section.indexOf('Query match'));
});

test('single-track radio starts with the matched artist top tracks', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/spotify.html'), 'utf8');
  const fastRadio = html.slice(html.indexOf('async function fastRadio'), html.indexOf('async function fillRadio'));
  assert.match(fastRadio, /artist\/\$\{t\.artistId\}\/radio/);
  assert.ok(fastRadio.indexOf('artistTop(t.artistId,40)') < fastRadio.indexOf('`artist/${t.artistId}/radio'));
});
