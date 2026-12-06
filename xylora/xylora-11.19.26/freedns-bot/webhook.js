import 'dotenv/config';
import fs from 'node:fs/promises';
import { ApiError, createClient } from './lib/lllogan.js';
import { collectDomains, ensureTlds, parseDomains } from './lib/domains.js';
import { resolveFilter } from './lib/filters.js';
import { runCheck } from './lib/checker.js';
import { buildReport } from './lib/report.js';

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const args = process.argv.slice(2);
const options = {};
for (const arg of args) {
  if (!arg.startsWith('--')) continue;
  const [key, ...rest] = arg.slice(2).split('=');
  options[key] = rest.length ? rest.join('=') : true;
}

const blockerInput = args.find((arg) => !arg.startsWith('--')) ?? options.blocker;
if (!blockerInput || typeof blockerInput !== 'string') {
  console.error('Usage: node webhook.js <blocker> [--file=domains.txt] [--limit=500] [--source=all|local|urls] [--url=https://...] [--webhook=...]');
  process.exit(1);
}

const CONFIG = {
  apiKey: process.env.LLLOGAN_API_KEY?.trim() ?? '',
  baseUrl: process.env.LLLOGAN_BASE_URL?.trim() || 'https://lllogan.com/api/public/v1',
  domainFile: process.env.DOMAIN_FILE?.trim() || 'domains.txt',
  sourceFile: process.env.SOURCE_FILE?.trim() || 'sources.txt',
  sources: process.env.SOURCES?.trim() ?? '',
  maxDomains: Math.max(1, toInt(process.env.MAX_DOMAINS, 2000)),
  chunkSize: Math.min(50, Math.max(1, toInt(process.env.CHUNK_SIZE, 50))),
  requestDelayMs: Math.max(0, toInt(process.env.REQUEST_DELAY_MS, 300)),
  forwardDiscordId: (process.env.FORWARD_DISCORD_ID ?? 'true').toLowerCase() !== 'false',
  resultsDir: process.env.RESULTS_DIR?.trim() || 'results',
  webhookUrl: String(options.webhook || process.env.WEBHOOK_URL || '').trim(),
  source: String(options.source || process.env.DEFAULT_SOURCE || 'all'),
  limit: Math.min(
    Math.max(1, toInt(options.limit, toInt(process.env.MAX_DOMAINS, 2000))),
    Math.max(1, toInt(process.env.MAX_DOMAINS, 2000)),
  ),
  extraUrl: typeof options.url === 'string' ? options.url : '',
  file: typeof options.file === 'string' ? options.file : '',
  discordId: typeof options.discord === 'string' ? options.discord : '',
};

if (!CONFIG.apiKey) {
  console.error('Missing LLLOGAN_API_KEY in .env');
  process.exit(1);
}
if (!CONFIG.webhookUrl) {
  console.error('Missing webhook URL. Set WEBHOOK_URL in .env or pass --webhook=https://discord.com/api/webhooks/...');
  process.exit(1);
}
if (!/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\//.test(CONFIG.webhookUrl)) {
  console.error('That does not look like a Discord webhook URL.');
  process.exit(1);
}

const api = createClient({
  apiKey: CONFIG.apiKey,
  baseUrl: CONFIG.baseUrl,
  forwardDiscordId: CONFIG.forwardDiscordId,
});

const log = (message) => console.log(`[freedns] ${message}`);

async function main() {
  const startedAt = Date.now();
  await ensureTlds(log);

  const filters = await api.getFilters();
  const { filter, matches } = resolveFilter(filters, blockerInput);
  if (!filter) {
    const suggestion = matches.slice(0, 10).map((entry) => entry.id).join(', ');
    throw new Error(
      suggestion
        ? `Unknown blocker "${blockerInput}". Did you mean: ${suggestion}?`
        : `Unknown blocker "${blockerInput}". Run with a valid filter id.`,
    );
  }

  let importedDomains = [];
  if (CONFIG.file) {
    let text;
    try {
      text = await fs.readFile(CONFIG.file, 'utf8');
    } catch {
      throw new Error(`Could not read file: ${CONFIG.file}`);
    }
    importedDomains = [...parseDomains(text)];
    if (!importedDomains.length) throw new Error(`${CONFIG.file} did not contain any valid domains.`);
  }

  log(`collecting domains (source: ${CONFIG.source})`);
  const { domains, totalFound } = await collectDomains({
    mode: CONFIG.source,
    domainFile: CONFIG.domainFile,
    sourceFile: CONFIG.sourceFile,
    envSources: CONFIG.sources,
    extraUrl: CONFIG.extraUrl,
    extraDomains: importedDomains,
    limit: CONFIG.limit,
    log,
  });

  if (!domains.length) {
    throw new Error(
      'No domains found. Pass --file=..., add domains to domains.txt, add URLs to sources.txt/SOURCES, or pass --url=...',
    );
  }

  log(`checking ${domains.length} domains against ${filter.name}`);

  const { unblocked, blocked, other, rejected } = await runCheck({
    api,
    filterId: filter.id,
    domains,
    chunkSize: CONFIG.chunkSize,
    delayMs: CONFIG.requestDelayMs,
    discordId: CONFIG.discordId || undefined,
    onRetry: async (waitMs) => log(`rate limited, waiting ${Math.ceil(waitMs / 1000)}s`),
    onProgress: async ({ done, total }) => log(`${done}/${total}`),
  });

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  const report = await buildReport({
    filter,
    checkedCount: domains.length,
    unblocked,
    blocked,
    other,
    rejected,
    totalFound,
    source: CONFIG.source,
    elapsedSeconds: elapsed,
    resultsDir: CONFIG.resultsDir,
  });

  const url = new URL(CONFIG.webhookUrl);
  url.searchParams.set('wait', 'true');

  const form = new FormData();
  form.append('payload_json', JSON.stringify({ embeds: [report.embed.toJSON()] }));
  if (report.content) {
    form.append('files[0]', new Blob([report.content], { type: 'text/plain' }), report.fileName);
  }

  const res = await fetch(url, { method: 'POST', body: form });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`webhook returned HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  log(`done: ${unblocked.length} unblocked out of ${domains.length} (${elapsed}s)`);
  if (report.fileName) log(`saved ${CONFIG.resultsDir}/${report.fileName}`);
}

main().catch((err) => {
  if (err instanceof ApiError) {
    console.error(`[freedns] API error ${err.status ?? ''}: ${err.message}`);
  } else {
    console.error(`[freedns] ${err.message}`);
  }
  process.exitCode = 1;
});
