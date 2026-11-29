'use strict';

// Airline logos, downloaded on demand and kept in cache/logos/ on this device.
//
// Logos are trademarks of their airlines. They are NOT stored in the Git
// repository; each device fetches the ones it needs, for personal display only.
// Source: the Jxck-S/airline-logos collection on GitHub, named by ICAO code.

const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, '..', 'cache', 'logos');
const SOURCES = [
  (icao) => `https://raw.githubusercontent.com/Jxck-S/airline-logos/main/flightaware_logos/${icao}.png`,
  (icao) => `https://raw.githubusercontent.com/Jxck-S/airline-logos/main/radarbox_logos/${icao}.png`,
];
const MISSING_RETRY_MS = 7 * 24 * 60 * 60 * 1000; // re-check unknown logos weekly
const MAX_BYTES = 300 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const inFlight = new Map(); // icao -> Promise<Buffer|null>

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) return null;
  const data = Buffer.from(await res.arrayBuffer());
  // Only accept small, real PNG images.
  if (data.length > MAX_BYTES || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return data;
}

async function fetchAndCache(icao) {
  const file = path.join(CACHE_DIR, `${icao}.png`);
  const missing = path.join(CACHE_DIR, `${icao}.missing`);
  for (const source of SOURCES) {
    let data = null;
    try {
      data = await download(source(icao));
    } catch {
      return null; // network problem: don't record as missing, try again later
    }
    if (data) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file + '.tmp', data);
      fs.renameSync(file + '.tmp', file);
      return data;
    }
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(missing, '');
  return null;
}

/** Returns the PNG for an airline ICAO code, or null if there isn't one. */
async function getLogo(icao) {
  if (!/^[A-Z]{3}$/.test(icao)) return null;
  const file = path.join(CACHE_DIR, `${icao}.png`);
  const missing = path.join(CACHE_DIR, `${icao}.missing`);
  try {
    return fs.readFileSync(file);
  } catch { /* not cached yet */ }
  try {
    if (Date.now() - fs.statSync(missing).mtimeMs < MISSING_RETRY_MS) return null;
  } catch { /* never checked */ }

  if (!inFlight.has(icao)) {
    inFlight.set(icao, fetchAndCache(icao).finally(() => inFlight.delete(icao)));
  }
  return inFlight.get(icao);
}

module.exports = { getLogo };
