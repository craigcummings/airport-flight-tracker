'use strict';

const USER_AGENT = 'airport-flight-tracker/1.0 (personal, non-commercial)';

class HttpError extends Error {
  constructor(status, url, retryAfterSec) {
    super(`HTTP ${status} from ${new URL(url).host}`);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

/**
 * GETs a URL and parses JSON. Returns null for 404 (meaning "not known"),
 * throws HttpError for other failures.
 */
async function getJson(url, timeoutMs = 10000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const retryAfter = Number(res.headers.get('retry-after')) || undefined;
    throw new HttpError(res.status, url, retryAfter);
  }
  return res.json();
}

/** Runs async tasks with at most `limit` in flight at once. */
async function runLimited(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try { results[i] = await task(items[i]); } catch { results[i] = undefined; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

module.exports = { getJson, runLimited, HttpError };
