'use strict';

// Every 10, 30 or 60 seconds (a setting): fetch aircraft near the airport from adsb.fi, look up
// routes and airlines, keep commercial flights, categorize them, and keep the
// closest ones ready for the display.

const { getJson, runLimited } = require('./http');
const { distanceMi, bearingDeg, compass } = require('./geo');
const { findAirport, nearbyAirports } = require('./airports');
const { lookupRoute, pruneCache } = require('./routes');
const { lookupAirline, rememberAirline } = require('./airlines');
const { airlineCode, isNonAirlineOperator, isPrivateType, isA380, verticalTrend, categorize } = require('./classify');
const { aircraftName } = require('./aircraft-types');
const { estimateMinutes } = require('./timing');

const MAX_BACKOFF_MS = 5 * 60 * 1000;
const MI_PER_NM = 1.15078;
const MPH_PER_KNOT = 1.15078;
const MAX_POSITION_AGE_SEC = 60;
const MIN_AIRBORNE_KNOTS = 50;

const state = {
  settings: null,
  airport: null,
  rows: [],            // [{ category, flights }] in display order
  counts: { departing: 0, arriving: 0, other: 0 },
  updatedAt: null,     // when data was last fetched successfully
  error: null,         // message for the display when the latest fetch failed
  version: 0,          // bumps whenever anything above changes
};

let timer = null;
let failures = 0;
let running = false;

/** Turns one adsb.fi aircraft record into a plane near the airport, or null. */
function parsePlane(ac, airport) {
  const callsign = (ac.flight || '').trim().toUpperCase();
  if (!callsign || ac.lat == null || ac.lon == null) return null;
  if (ac.alt_baro === 'ground' || typeof ac.alt_baro !== 'number') return null;
  if ((ac.seen_pos ?? 0) > MAX_POSITION_AGE_SEC) return null;
  // Airliners can't fly this slowly; it's on the ground with a bad altitude report.
  if (ac.gs != null && ac.gs < MIN_AIRBORNE_KNOTS) return null;
  const dist = distanceMi(airport.lat, airport.lon, ac.lat, ac.lon);
  return {
    hex: ac.hex,
    callsign,
    lat: ac.lat,
    lon: ac.lon,
    altitudeFt: ac.alt_baro,
    rate: ac.baro_rate ?? ac.geom_rate ?? null,
    track: ac.track ?? null,
    gsKt: ac.gs ?? null,
    speedMph: ac.gs != null ? Math.round(ac.gs * MPH_PER_KNOT) : null,
    typeCode: ac.t || null,
    typeDesc: ac.desc || null,
    distanceMi: dist,
    direction: compass(bearingDeg(airport.lat, airport.lon, ac.lat, ac.lon)),
  };
}

function stop(a) {
  return a ? { code: a.iata || a.icao, city: a.city || '' } : null;
}

async function buildFlights(aircraft, airport, settings) {
  const planes = aircraft
    .map((ac) => parsePlane(ac, airport))
    .filter((p) => p && p.distanceMi <= settings.radiusMi)
    .filter((p) => {
      const code = airlineCode(p.callsign);
      return code && !isNonAirlineOperator(code);
    });

  const routes = await runLimited(planes, 4, (p) => lookupRoute(p));
  const codes = [...new Set(planes.map((p) => airlineCode(p.callsign)))];
  routes.forEach((r) => r && rememberAirline(r.airlineIcao, r.airlineName, r.airlineIata));
  const airlineList = await runLimited(codes, 2, (c) => lookupAirline(c));
  const airlines = new Map(codes.map((c, i) => [c, airlineList[i]]));

  const neighbors = nearbyAirports(airport);
  const flights = [];
  planes.forEach((p, i) => {
    const route = routes[i] || null;
    const code = airlineCode(p.callsign);
    const airline = airlines.get(code);
    // Commercial = a route database knows this flight, or the operator has an
    // IATA airline code (flight schools and private operators don't).
    if (!route && !airline?.iata) return;
    if (!route && isPrivateType(p.typeCode)) return;

    const { category, guessed, leg } = categorize(p, airport, route ? route.legs : [], neighbors);
    // Show the callsign the plane actually broadcasts, with the 3-letter ICAO
    // airline code (e.g. "SKW 5332"), matching what flight tracking sites show.
    const flightNumber = `${code} ${p.callsign.slice(3)}`;

    flights.push({
      id: p.hex,
      callsign: p.callsign,
      flightNumber,
      airline: airline?.name || code,
      origin: stop(leg?.from),
      destination: stop(leg?.to),
      category,
      categoryGuessed: guessed,
      aircraft: aircraftName(p.typeCode, p.typeDesc),
      typeCode: p.typeCode,
      // Spotlight: an A380 taking off from this airport.
      highlight: category === 'departing' && isA380(p.typeCode),
      altitudeFt: p.altitudeFt,
      trend: verticalTrend(p.rate),
      speedMph: p.speedMph,
      distanceMi: Math.round(p.distanceMi * 10) / 10,
      direction: p.direction,
      minutes: Math.round(estimateMinutes(p, category, airport) * 10) / 10,
    });
  });

  // Soonest to land / most recently departed first; distance breaks ties.
  flights.sort((a, b) => a.minutes - b.minutes || a.distanceMi - b.distanceMi);
  return flights;
}

const CATEGORY_ORDER = ['departing', 'arriving', 'other'];

/**
 * One row per enabled category, each holding that category's soonest flights
 * (flights are already sorted by time).
 */
function groupIntoRows(flights, settings) {
  return CATEGORY_ORDER
    .filter((c) => settings.categories[c])
    .map((category) => ({
      category,
      flights: flights.filter((f) => f.category === category).slice(0, settings.perRow),
    }));
}

async function poll() {
  if (running) return;
  running = true;
  const settings = state.settings;
  const refreshMs = settings.refreshSec * 1000;
  let delay = refreshMs;
  try {
    const airport = findAirport(settings.airport);
    const nm = Math.ceil(settings.radiusMi / MI_PER_NM);
    const url = `https://opendata.adsb.fi/api/v3/lat/${airport.lat}/lon/${airport.lon}/dist/${nm}`;
    const data = await getJson(url);
    const all = await buildFlights(data?.ac || [], airport, settings);

    // Settings may have changed while we were fetching; if so, this result is stale.
    if (settings === state.settings) {
      const counts = { departing: 0, arriving: 0, other: 0 };
      all.forEach((f) => counts[f.category]++);
      state.airport = airport;
      state.counts = counts;
      state.rows = groupIntoRows(all, settings);
      state.updatedAt = Date.now();
      state.error = null;
      state.version++;
    }
    failures = 0;
  } catch (err) {
    failures++;
    // Back off: wait longer after each failure in a row, up to 5 minutes.
    delay = Math.min(Math.max(refreshMs, 30000) * 2 ** (failures - 1), MAX_BACKOFF_MS);
    if (err.retryAfterSec) delay = Math.max(delay, err.retryAfterSec * 1000);
    state.error = 'Flight data is delayed — retrying shortly';
    state.version++;
    console.error(`[${new Date().toISOString()}] Fetch failed (${err.message}); retrying in ${delay / 1000}s`);
  } finally {
    running = false;
    if (settings !== state.settings) delay = 0; // settings changed mid-fetch: refetch now
    pruneCache();
    schedule(delay);
  }
}

function schedule(delay) {
  clearTimeout(timer);
  timer = setTimeout(poll, delay);
}

/** Applies new settings and fetches fresh data right away. */
function setSettings(settings) {
  const airportChanged = state.settings?.airport !== settings.airport;
  state.settings = settings;
  state.airport = findAirport(settings.airport);
  if (airportChanged) {
    state.rows = [];
    state.counts = { departing: 0, arriving: 0, other: 0 };
    state.updatedAt = null;
  }
  state.version++;
  if (running) return; // the in-flight poll will notice and reschedule
  failures = 0;
  schedule(0);
}

function start(settings) {
  setSettings(settings);
}

module.exports = { start, setSettings, state, parsePlane, buildFlights, groupIntoRows };
