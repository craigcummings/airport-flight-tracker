'use strict';

const path = require('path');

let byIcao = null;
let byIata = null;

function load() {
  if (byIcao) return;
  const rows = require(path.join(__dirname, '..', 'data', 'airports.json'));
  byIcao = new Map();
  byIata = new Map();
  for (const [icao, iata, name, city, country, lat, lon, elevationFt = 0] of rows) {
    const airport = { icao, iata, name, city, country, lat, lon, elevationFt };
    byIcao.set(icao, airport);
    // Several small airfields can share an IATA code; keep the first (by ICAO).
    if (!byIata.has(iata)) byIata.set(iata, airport);
  }
}

/** Finds an airport by IATA ("ORD") or ICAO ("KORD") code, or returns null. */
function findAirport(code) {
  load();
  const c = String(code || '').trim().toUpperCase();
  if (c.length === 3) return byIata.get(c) || null;
  if (c.length === 4) return byIcao.get(c) || null;
  return null;
}

module.exports = { findAirport };
