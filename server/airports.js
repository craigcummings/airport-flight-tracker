'use strict';

const path = require('path');

let byIcao = null;
let byIata = null;
let all = null;

/** Lowercase and strip accents, so "zurich" finds "Zürich". */
function fold(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function load() {
  if (byIcao) return;
  const rows = require(path.join(__dirname, '..', 'data', 'airports.json'));
  byIcao = new Map();
  byIata = new Map();
  all = [];
  for (const [icao, iata, name, city, country, lat, lon, elevationFt = 0] of rows) {
    const airport = { icao, iata, name, city, country, lat, lon, elevationFt };
    all.push({ airport, city: fold(city), name: fold(name) });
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

// The world's busiest passenger airports, listed first when a search matches
// several (e.g. "london" -> Heathrow before London, Ontario).
const MAJOR = new Set(`
  ATL DXB DFW LHR HND DEN IST LAX ORD DEL CDG JFK CAN AMS FRA PVG PEK BOM SIN ICN
  MAD BKK LAS CLT MCO SFO PHX MIA SEA EWR IAH BOS MSP DTW PHL LGA FLL BWI DCA SLC
  SAN IAD TPA MDW BNA AUS HNL YYZ YVR YUL MEX CUN GRU BOG LIM SCL EZE GIG PTY
  LGW STN MAN DUB BCN FCO MUC ZRH VIE CPH OSL ARN HEL BRU LIS ATH DOH AUH JED RUH
  CAI JNB NRT KIX HKG TPE MNL KUL CGK SYD MEL BNE AKL PER BLR HYD MAA CTU SZX
  ORY HOU OAK SJC LTN LCY DAL YYC
`.trim().split(/\s+/));

function startsWord(text, q) {
  return text.startsWith(q) || text.includes(' ' + q) || text.includes('-' + q);
}

/**
 * Finds airports matching what someone typed: a code ("dxb", "omdb"), a city
 * ("dubai") or part of a name ("heathrow"). Best matches first.
 */
function searchAirports(query, limit = 8) {
  load();
  const q = fold(query);
  if (q.length < 2) return [];
  const Q = q.toUpperCase();

  const results = [];
  for (const { airport, city, name } of all) {
    let score = 0;
    if (airport.iata === Q) score = 100;
    else if (airport.icao === Q) score = 95;
    else if (city === q) score = 70;
    else if (city.startsWith(q)) score = 60;
    else if (startsWord(city, q)) score = 50;
    else if (startsWord(name, q)) score = 40;
    else if (q.length >= 4 && name.includes(q)) score = 20;
    else if (q.length <= 3 && airport.iata.startsWith(Q)) score = 15;
    if (!score) continue;
    // Big airports are usually the ones people mean.
    if (MAJOR.has(airport.iata)) score += 12;
    else if (name.includes('international')) score += 6;
    results.push({ score, airport });
  }

  return results
    .sort((a, b) => b.score - a.score || a.airport.name.localeCompare(b.airport.name))
    .slice(0, limit)
    .map(({ airport: a }) => ({ iata: a.iata, icao: a.icao, name: a.name, city: a.city, country: a.country }));
}

const neighborCache = new Map();

/**
 * Airline airports near `airport` (busiest-airport list, or "International" in
 * the name), not including itself. Used to tell whether a plane is really
 * using a neighbor, like Oakland instead of SFO.
 */
function nearbyAirports(airport, radiusMi = 45) {
  load();
  const key = `${airport.icao}:${radiusMi}`;
  if (neighborCache.has(key)) return neighborCache.get(key);
  const { distanceMi } = require('./geo');
  const result = all
    .map((e) => e.airport)
    .filter((a) => a.icao !== airport.icao)
    .filter((a) => MAJOR.has(a.iata) || /international/i.test(a.name))
    .filter((a) => distanceMi(airport.lat, airport.lon, a.lat, a.lon) <= radiusMi);
  neighborCache.set(key, result);
  return result;
}

module.exports = { findAirport, searchAirports, nearbyAirports };
