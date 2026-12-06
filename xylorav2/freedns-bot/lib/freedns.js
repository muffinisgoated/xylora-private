import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureTlds, normalizeDomain } from './domains.js';

const REGISTRY_URL = 'https://freedns.afraid.org/domain/registry/';
const CACHE_FILE = 'data/freedns-public.json';
const CACHE_VERSION = 3;
const INCOMPLETE_TTL_MS = 2 * 60 * 60 * 1000;

const ROW_RE = /<tr class="tr[dl]">([\s\S]*?)<\/tr>/gi;
const STATUS_RE = /<td>\s*(public|private)\s*<\/td>/i;
const DOMAIN_RE = /edit_domain_id=\d+>([^<]+)<\/a>/i;
const PAGE_RE = /Page\s+\d+\s+of\s+(\d+)/i;

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-Dest': 'document',
  'Upgrade-Insecure-Requests': '1',
  Referer: 'https://freedns.afraid.org/domain/registry/',
};

const FALLBACK_PUBLIC_DOMAINS = [
  'mooo.com',
  'chickenkiller.com',
  'strangled.net',
  'ignorelist.com',
  'crabdance.com',
  'twilightparadox.com',
  'jumpingcrab.com',
  'barabesta.is',
  'destroyerkisscover.com.br',
  'privatedns.org',
  'ftp.sh',
  'mine.bz',
  'undo.it',
  'bot.nu',
  'info.gf',
  'home.kg',
  'panel-laboralcj.gob.mx',
  'root.sx',
  'pagostepeapulco.gob.mx',
  'minecraftr.us',
  'farted.net',
  'soon.it',
  'mooo.info',
  'port0.org',
  'pakasak.com',
  'kalbas.com.vn',
  'serverpit.com',
  '1337.cx',
  'verymad.net',
  'nya.pub',
  'spacetechnology.net',
  'hs.vc',
  'evils.in',
  'minecraft.pe',
  'zanity.net',
  'h4ck.me',
  '404.mn',
  'csproject.org',
  'ohbah.com',
  'surfnet.ca',
  'hbmc.net',
  'homelinuxserver.org',
  'pii.at',
  'oops.wtf',
  'raspberryip.com',
  'wiki.gd',
  'photo-frame.com',
  'bad.mn',
  'host2go.net',
  'iiiii.info',
  '24-7.ro',
  'awiki.org',
  '120v.ac',
  'r-o-o-t.net',
  'hackquest.com',
  'd-n-s.name',
  'madhacker.biz',
  'fin-tech.com',
  'webs.vc',
  'baselinux.net',
  'servernux.com',
  'joe.dj',
  'h-o-s-t.name',
  'thehomeserver.net',
  'boxathome.net',
  'groups.id',
  'ldtp.com',
  'govt.hu',
  'centrodiagnosticogenetico.com',
  'malam.or.id',
  'smelly.cc',
  'mikata.ru',
  'mysaol.com',
  '8bit.ca',
  'fluxus.org',
  'computersforpeace.net',
  'aber.ir',
  'okzk.com',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseRegistry(html) {
  const publicDomains = new Set();
  const privateDomains = new Set();

  for (const match of String(html ?? '').matchAll(ROW_RE)) {
    const row = match[1];
    const status = row.match(STATUS_RE);
    if (!status) continue;

    const domainMatch = row.match(DOMAIN_RE);
    if (!domainMatch) continue;

    const domain = normalizeDomain(domainMatch[1]);
    if (!domain) continue;

    if (status[1].toLowerCase() === 'public') publicDomains.add(domain);
    else privateDomains.add(domain);
  }

  return { publicDomains: [...publicDomains], privateDomains: [...privateDomains] };
}

export function registryPageUrl(page) {
  const bust = `x=${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  return page <= 1 ? `${REGISTRY_URL}?${bust}` : `${REGISTRY_URL}page-${page}.html?${bust}`;
}

async function fetchRegistryPage(page, { attempts = 3, log = () => {} } = {}) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(registryPageUrl(page), {
        signal: AbortSignal.timeout(30_000),
        headers: HEADERS,
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      if (html.length < 500) throw new Error('empty response');
      if (page > 1 && !PAGE_RE.test(html) && !ROW_RE.test(html)) {
        throw new Error('unexpected response body');
      }
      return html;
    } catch (err) {
      lastError = err;
      if (attempt < attempts) {
        log(`FreeDNS page ${page} attempt ${attempt}/${attempts} failed: ${err.message}`);
        await sleep(2000 * attempt);
      }
    }
  }

  throw new Error(lastError?.message ?? 'request failed');
}

const normalizeList = (value) => {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map((domain) => normalizeDomain(domain))
        .filter(Boolean),
    ),
  ];
};

async function readCache() {
  try {
    const cached = JSON.parse(await fs.readFile(path.resolve(CACHE_FILE), 'utf8'));
    if (!Array.isArray(cached.domains)) return null;

    const version = Number(cached.version) || 1;
    const domains = normalizeList(cached.domains);
    const privateDomains = normalizeList(cached.privateDomains);

    return {
      version,
      domains,
      privateDomains,
      updatedAt: Number.isFinite(Date.parse(cached.updatedAt)) ? Date.parse(cached.updatedAt) : 0,
      totalPages: Math.max(0, Number(cached.totalPages) || 0),
      nextPage: Math.max(0, Number(cached.nextPage) || 0),
      complete: cached.complete === true && version >= CACHE_VERSION,
    };
  } catch {
    return null;
  }
}

async function writeCache({ domains, privateDomains, totalPages, nextPage, complete }) {
  try {
    const target = path.resolve(CACHE_FILE);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const payload = {
      version: CACHE_VERSION,
      updatedAt: new Date().toISOString(),
      totalPages,
      nextPage,
      complete,
      count: domains.length + privateDomains.length,
      publicCount: domains.length,
      privateCount: privateDomains.length,
      domains,
      privateDomains,
    };
    const tmp = `${target}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(payload), 'utf8');
    await fs.rename(tmp, target);
  } catch {
    // cache is optional
  }
}

export async function getPublicRegistryDomains({
  cacheHours = 24,
  maxPages = 0,
  pageDelayMs = 800,
  attempts = 3,
  includePrivate = false,
  log = () => {},
  onProgress = async () => {},
} = {}) {
  await ensureTlds(log);

  const cached = await readCache();
  const ttlMs = Math.max(1, cacheHours) * 60 * 60 * 1000;
  const now = Date.now();
  const cacheAge = cached ? now - cached.updatedAt : Infinity;

  const cachedAll = cached ? [...cached.domains, ...cached.privateDomains] : [];
  const cachedResult = includePrivate ? cachedAll : (cached?.domains ?? []);

  if (cached?.complete && cachedResult.length && cacheAge < ttlMs) {
    log(
      includePrivate
        ? `FreeDNS cache -> ${cached.domains.length} public + ${cached.privateDomains.length} private domains`
        : `FreeDNS cache -> ${cached.domains.length} public domains`,
    );
    return cachedResult;
  }

  const resumable =
    cached &&
    !cached.complete &&
    (cached.domains.length > 0 || cached.privateDomains.length > 0) &&
    cached.nextPage > 1 &&
    cacheAge < INCOMPLETE_TTL_MS &&
    (!cached.totalPages || cached.nextPage <= cached.totalPages);

  const publicSet = new Set(resumable && cached ? cached.domains : []);
  const privateSet = new Set(resumable && cached ? cached.privateDomains : []);
  let startPage = resumable && cached ? cached.nextPage : 1;
  let totalPages = cached?.totalPages ?? 0;
  let currentPage = startPage - 1;
  let complete = false;
  let failed = false;

  if (resumable && cached) {
    log(
      `Resuming FreeDNS scrape at page ${startPage} (${publicSet.size} public, ${privateSet.size} private cached)`,
    );
  } else if (cached?.domains.length || cached?.privateDomains.length) {
    log(`FreeDNS cache stale, rescraping registry from page 1`);
  }

  const pageLimit = maxPages > 0 ? startPage + maxPages - 1 : Infinity;
  const delayFloor = Math.max(250, pageDelayMs);

  for (let page = startPage; ; page += 1) {
    if (page > pageLimit) {
      log(`FreeDNS page limit reached (${maxPages} pages this run)`);
      break;
    }
    if (totalPages && page > totalPages) {
      complete = true;
      break;
    }

    let html;
    try {
      html = await fetchRegistryPage(page, { attempts, log });
    } catch (err) {
      failed = true;
      log(`FreeDNS page ${page} failed: ${err.message}`);
      break;
    }

    const pageMatch = html.match(PAGE_RE);
    if (pageMatch) totalPages = Math.max(totalPages, Number(pageMatch[1]) || 0);

    const parsed = parseRegistry(html);
    let addedPublic = 0;
    let addedPrivate = 0;
    for (const domain of parsed.publicDomains) {
      if (!publicSet.has(domain)) {
        publicSet.add(domain);
        addedPublic += 1;
      }
    }
    for (const domain of parsed.privateDomains) {
      if (!privateSet.has(domain) && !publicSet.has(domain)) {
        privateSet.add(domain);
        addedPrivate += 1;
      }
    }

    currentPage = page;
    const reachedEnd = totalPages
      ? page >= totalPages
      : parsed.publicDomains.length === 0 && parsed.privateDomains.length === 0;
    complete = reachedEnd;

    await writeCache({
      domains: [...publicSet],
      privateDomains: [...privateSet],
      totalPages,
      nextPage: page + 1,
      complete,
    });

    log(
      `FreeDNS page ${page}${totalPages ? `/${totalPages}` : ''}: ${parsed.publicDomains.length} public (+${addedPublic}), ${parsed.privateDomains.length} private (+${addedPrivate}), ${publicSet.size} public / ${privateSet.size} private total`,
    );

    try {
      await onProgress({
        page,
        totalPages,
        added: addedPublic + addedPrivate,
        totalPublic: publicSet.size,
        totalPrivate: privateSet.size,
        complete,
      });
    } catch {
      // progress callbacks must not stop the scrape
    }

    if (reachedEnd) break;

    await sleep(delayFloor + Math.floor(Math.random() * 250));
  }

  const result = includePrivate ? [...publicSet, ...privateSet] : [...publicSet];

  if (result.length) {
    const counts = `${publicSet.size} public / ${privateSet.size} private`;
    if (complete) {
      log(`FreeDNS registry -> ${counts} domains (${totalPages} pages)`);
    } else if (failed) {
      log(`FreeDNS scrape stopped early (page ${currentPage}), keeping ${counts} domains`);
    } else {
      log(`FreeDNS scrape paused after page ${currentPage}, keeping ${counts} domains`);
    }
    return result;
  }

  const stale = includePrivate ? cachedAll : (cached?.domains ?? []);
  if (stale.length) {
    log(`FreeDNS scrape failed, using stale cache (${stale.length} domains)`);
    return stale;
  }

  log(`FreeDNS scrape failed, using built-in public list (${FALLBACK_PUBLIC_DOMAINS.length} domains)`);
  return FALLBACK_PUBLIC_DOMAINS;
}
