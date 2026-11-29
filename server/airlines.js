'use strict';

// Airline names by ICAO code ("UAL" -> "United Airlines"), from adsbdb.com.
// Names are saved to disk, so each airline is only ever looked up once.

const fs = require('fs');
const path = require('path');
const { getJson } = require('./http');

const CACHE_FILE = path.join(__dirname, '..', 'cache', 'airlines.json');
const RETRY_MS = 6 * 60 * 60 * 1000;

let known = null;              // icao -> { name, iata } or null if not an airline
const retryAfter = new Map();  // icao -> time when a failed lookup may be retried

function load() {
  if (known) return;
  try {
    known = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    known = {};
  }
}

let saveTimer = null;
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFile(CACHE_FILE, JSON.stringify(known, null, 1), () => {});
  }, 5000);
}

/** Returns { name, iata } for an airline ICAO code, or null if unknown. */
async function lookupAirline(icao) {
  load();
  if (icao in known) return known[icao];
  if ((retryAfter.get(icao) || 0) > Date.now()) return null;
  try {
    const data = await getJson(`https://api.adsbdb.com/v0/airline/${icao}`);
    const list = Array.isArray(data?.response) ? data.response : [];
    const match = list.find((a) => a.icao === icao) || list[0];
    known[icao] = match ? { name: match.name, iata: match.iata || null } : null;
    saveSoon();
    return known[icao];
  } catch {
    retryAfter.set(icao, Date.now() + RETRY_MS);
    return null;
  }
}

/** Remembers an airline name learned from another source (e.g. a route lookup). */
function rememberAirline(icao, name, iata) {
  load();
  if (!icao || !name || known[icao]) return;
  known[icao] = { name, iata: iata || null };
  saveSoon();
}

module.exports = { lookupAirline, rememberAirline };
