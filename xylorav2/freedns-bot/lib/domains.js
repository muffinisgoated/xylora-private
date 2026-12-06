import fs from 'node:fs/promises';
import path from 'node:path';

const HOST_RE = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})\b/gi;

const IGNORE = new Set([
  'w3.org',
  'schema.org',
  'example.com',
  'example.org',
  'localhost.localdomain',
]);

const FILE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'svg',
  'ico',
  'css',
  'js',
  'mjs',
  'cjs',
  'json',
  'xml',
  'txt',
  'pdf',
  'zip',
  'gz',
  'tar',
  'tgz',
  'rar',
  '7z',
  'mp4',
  'webm',
  'mov',
  'mp3',
  'wav',
  'ogg',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'map',
  'wasm',
  'html',
  'htm',
  'php',
  'asp',
  'aspx',
  'jsp',
  'exe',
  'dmg',
  'apk',
  'bin',
  'yaml',
  'yml',
  'toml',
]);

const FETCH_TIMEOUT_MS = 20_000;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;

const FALLBACK_TLDS = [
  'com', 'net', 'org', 'io', 'co', 'me', 'tv', 'gg', 'dev', 'app', 'xyz', 'info', 'biz',
  'site', 'online', 'store', 'shop', 'live', 'fun', 'games', 'game', 'play', 'cloud',
  'tech', 'space', 'website', 'blog', 'wiki', 'news', 'media', 'email', 'host', 'link',
  'top', 'club', 'vip', 'icu', 'buzz', 'one', 'page', 'art', 'design', 'studio', 'agency',
  'digital', 'network', 'solutions', 'services', 'software', 'codes', 'tools', 'zone',
  'world', 'life', 'style', 'fashion', 'health', 'run', 'bike', 'cars', 'auto', 'travel',
  'city', 'house', 'land', 'farm', 'garden', 'coffee', 'pizza', 'recipes', 'food', 'bar',
  'beer', 'wine', 'casino', 'poker', 'bet', 'stream', 'video', 'tube', 'radio', 'music',
  'band', 'show', 'movie', 'film', 'photo', 'gallery', 'pics', 'ac', 'ad', 'ae', 'af',
  'ag', 'ai', 'al', 'am', 'ar', 'at', 'au', 'az', 'ba', 'be', 'bg', 'br', 'by', 'ca',
  'ch', 'cl', 'cn', 'cz', 'de', 'dk', 'ee', 'eg', 'es', 'eu', 'fi', 'fr', 'gr', 'hk',
  'hr', 'hu', 'id', 'ie', 'il', 'in', 'ir', 'is', 'it', 'jp', 'ke', 'kr', 'kz', 'lt',
  'lu', 'lv', 'ma', 'mx', 'my', 'ng', 'nl', 'no', 'nz', 'pe', 'ph', 'pk', 'pl', 'pt',
  'ro', 'rs', 'ru', 'sa', 'se', 'sg', 'si', 'sk', 'th', 'tr', 'tw', 'ua', 'uk', 'us',
  'uy', 've', 'vn', 'za',
];

let tldSet = null;
let tldPromise = null;

const TLD_CACHE_FILE = 'data/tlds.txt';
const TLD_SOURCE = 'https://data.iana.org/TLD/tlds-alpha-by-domain.txt';

function parseTlds(text) {
  const set = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const tld = line.trim().toLowerCase();
    if (!tld || tld.startsWith('#')) continue;
    set.add(tld);
  }
  return set;
}

async function loadTlds(log = () => {}) {
  const cachePath = path.resolve(TLD_CACHE_FILE);

  try {
    const cached = parseTlds(await fs.readFile(cachePath, 'utf8'));
    if (cached.size > 500) return cached;
  } catch {
    // no cache yet
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(TLD_SOURCE, { signal: controller.signal });
      if (res.ok) {
        const fresh = parseTlds(await res.text());
        if (fresh.size > 500) {
          await fs.mkdir(path.dirname(cachePath), { recursive: true });
          await fs.writeFile(cachePath, [...fresh].sort().join('\n') + '\n', 'utf8');
          log(`loaded ${fresh.size} TLDs from IANA`);
          return fresh;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    log(`TLD refresh failed: ${err.message}`);
  }

  return new Set(FALLBACK_TLDS);
}

export async function ensureTlds(log = () => {}) {
  if (tldSet) return tldSet;
  if (!tldPromise) tldPromise = loadTlds(log);
  tldSet = await tldPromise;
  return tldSet;
}

export function normalizeDomain(raw) {
  let s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;

  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.split('@').pop();
  s = s.replace(/:\d+$/, '');
  s = s.replace(/\.+$/, '');
  s = s.replace(/^www\./, '');

  if (s.length < 4 || s.length > 253) return null;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(s)) return null;
  if (IGNORE.has(s) || s.endsWith('.local')) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return null;

  const tld = s.slice(s.lastIndexOf('.') + 1);
  if (FILE_EXTENSIONS.has(tld)) return null;

  const knownTlds = tldSet ?? new Set(FALLBACK_TLDS);
  if (!knownTlds.has(tld)) return null;

  return s;
}

export function extractDomains(text) {
  const found = new Set();
  if (!text) return found;
  for (const match of String(text).matchAll(HOST_RE)) {
    const domain = normalizeDomain(match[0]);
    if (domain) found.add(domain);
  }
  return found;
}

export function parseDomains(text) {
  const out = new Set();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const direct = normalizeDomain(trimmed);
    if (direct) {
      out.add(direct);
      continue;
    }

    for (const domain of extractDomains(trimmed)) out.add(domain);
  }
  return out;
}

export async function readDomainFile(file) {
  let data;
  try {
    data = await fs.readFile(path.resolve(file), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return new Set();
    throw err;
  }
  return parseDomains(data);
}

export async function readSources(file, envValue = '') {
  const urls = new Set();
  const domains = new Set();

  const add = (value) => {
    for (const part of String(value ?? '').split(/[\s,]+/)) {
      const entry = part.trim();
      if (!entry || entry.startsWith('#')) continue;

      if (/^https?:\/\//i.test(entry)) {
        try {
          urls.add(new URL(entry).toString());
        } catch {
          // ignore malformed URL
        }
        continue;
      }

      const domain = normalizeDomain(entry);
      if (domain) domains.add(domain);
    }
  };

  add(envValue);

  try {
    const data = await fs.readFile(path.resolve(file), 'utf8');
    for (const line of data.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      add(trimmed);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  return { urls: [...urls], domains: [...domains] };
}

export async function scrapeUrl(url, log = () => {}) {
  await ensureTlds(log);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      },
    });

    if (!res.ok) {
      log(`source ${url} -> HTTP ${res.status}`);
      return new Set();
    }

    const raw = await res.text();
    const text = raw.length > MAX_PAGE_BYTES ? raw.slice(0, MAX_PAGE_BYTES) : raw;
    const domains = extractDomains(text);
    log(`source ${url} -> ${domains.size} domains`);
    return domains;
  } catch (err) {
    log(`source ${url} failed: ${err.message}`);
    return new Set();
  } finally {
    clearTimeout(timer);
  }
}

export async function collectDomains({
  mode = 'all',
  domainFile,
  sourceFile,
  envSources = '',
  extraUrl,
  extraDomains = [],
  limit = 2000,
  log = () => {},
}) {
  await ensureTlds(log);
  const domains = new Set();

  for (const entry of extraDomains) {
    const domain = normalizeDomain(entry);
    if (domain) domains.add(domain);
  }
  if (domains.size) log(`imported file -> ${domains.size} domains`);

  if (mode === 'local' || mode === 'all') {
    for (const domain of await readDomainFile(domainFile)) domains.add(domain);
    log(`local file -> ${domains.size} domains`);
  }

  if (mode === 'urls' || mode === 'all') {
    const sources = await readSources(sourceFile, envSources);
    for (const domain of sources.domains) domains.add(domain);
    const urls = sources.urls;
    if (extraUrl) urls.push(extraUrl);
    if (urls.length) {
      const scraped = await Promise.all(urls.map((url) => scrapeUrl(url, log)));
      for (const set of scraped) for (const domain of set) domains.add(domain);
    }
  } else if (extraUrl) {
    for (const domain of await scrapeUrl(extraUrl, log)) domains.add(domain);
  }

  const all = [...domains];
  const capped = Number.isFinite(limit) && limit > 0 ? all.slice(0, limit) : all;
  return { domains: capped, totalFound: all.length };
}
