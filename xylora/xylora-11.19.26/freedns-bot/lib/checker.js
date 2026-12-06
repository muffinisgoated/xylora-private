import { normalizeDomain } from './domains.js';
import { ApiError } from './lllogan.js';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runCheck({
  api,
  filterId,
  domains,
  chunkSize = 50,
  delayMs = 300,
  discordId,
  signalTimeoutMs = 120_000,
  onProgress = async () => {},
  onRetry = async () => {},
  stopWhen = null,
  sleep = defaultSleep,
}) {
  const bySite = new Map();
  const rejected = [];
  let lastProgress = 0;
  let checkedCount = 0;
  let unblockedSoFar = 0;

  for (let index = 0; index < domains.length; index += chunkSize) {
    const chunk = domains.slice(index, index + chunkSize);
    let data;

    for (let attempt = 0; ; attempt += 1) {
      try {
        data = await api.bulk(chunk, [filterId], {
          discordId,
          signal: AbortSignal.timeout(signalTimeoutMs),
        });
        break;
      } catch (err) {
        if (err instanceof ApiError && err.status === 429 && attempt < 2) {
          const wait = (err.retryAfter || 5) * 1000;
          await onRetry(wait);
          await sleep(wait);
          continue;
        }
        throw err;
      }
    }

    for (const result of data?.results ?? []) {
      const site = normalizeDomain(result.site);
      if (!site) continue;
      const previous = bySite.get(site);
      if (!previous && result.status === 'unblocked') unblockedSoFar += 1;
      else if (previous && previous.status !== 'unblocked' && result.status === 'unblocked') {
        unblockedSoFar += 1;
      } else if (previous && previous.status === 'unblocked' && result.status !== 'unblocked') {
        unblockedSoFar -= 1;
      }
      bySite.set(site, result);
    }
    for (const entry of data?.rejected ?? []) rejected.push(entry);

    checkedCount = Math.min(index + chunkSize, domains.length);
    const isLast = checkedCount >= domains.length;
    if (!isLast) await sleep(delayMs);

    const now = Date.now();
    if (now - lastProgress > 2000 || isLast) {
      lastProgress = now;
      await onProgress({
        done: checkedCount,
        total: domains.length,
        unblocked: unblockedSoFar,
      });
    }

    if (!isLast && stopWhen && stopWhen({
      unblocked: unblockedSoFar,
      checked: checkedCount,
      total: domains.length,
    })) {
      break;
    }
  }

  const unblocked = [];
  const blocked = [];
  const other = [];

  for (const domain of domains.slice(0, checkedCount)) {
    const result = bySite.get(domain);
    const status = result?.status ?? 'unknown';
    if (status === 'unblocked') unblocked.push(domain);
    else if (status === 'blocked') blocked.push(domain);
    else other.push({ domain, status });
  }

  return { unblocked, blocked, other, rejected, checkedCount };
}
