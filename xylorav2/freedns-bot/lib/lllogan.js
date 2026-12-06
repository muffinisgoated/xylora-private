export class ApiError extends Error {
  constructor(message, { status, retryAfter = 0, body = '' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfter = retryAfter;
    this.body = body;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createClient({ apiKey, baseUrl, forwardDiscordId = true }) {
  const root = baseUrl.replace(/\/+$/, '');

  async function request(pathname, { method = 'GET', body, discordId, signal } = {}) {
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    };

    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (forwardDiscordId && discordId) headers['X-Forward-Discord-Id'] = String(discordId);

    const res = await fetch(`${root}${pathname}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!res.ok) {
      const retryAfter = Number(res.headers.get('retry-after') ?? data?.retryAfter ?? 0) || 0;
      const message =
        data?.error ?? data?.message ?? `LLLogan API returned HTTP ${res.status}`;
      throw new ApiError(message, { status: res.status, retryAfter, body: text.slice(0, 500) });
    }

    return data;
  }

  let filterCache = null;
  async function getFilters(force = false) {
    if (!filterCache || force) {
      const data = await request('/filters');
      filterCache = Array.isArray(data?.filters) ? data.filters : [];
    }
    return filterCache;
  }

  async function bulk(links, filters, { discordId, signal } = {}) {
    return request('/bulk', {
      method: 'POST',
      body: { links, filters },
      discordId,
      signal,
    });
  }

  async function check(filter, site, { discordId } = {}) {
    return request(`/check/${encodeURIComponent(filter)}/${encodeURIComponent(site)}`, {
      discordId,
    });
  }

  return { getFilters, bulk, check, sleep };
}
