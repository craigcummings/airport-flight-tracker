'use strict';

// Looks up a flight's route (origin -> destination) from its callsign.
//
// Sources, in order:
//   1. adsb.lol's VRS standing data route files (public domain, served from a CDN)
//   2. adsbdb.com, for callsigns the first source doesn't know
//
// Route databases are crowd-sourced and callsigns get reused, so every route is
// checked against where the plane actually is. A route whose flight path is far
// from the plane is treated as wrong.

const { getJson } = require('./http');
const { distanceMi, bearingDeg, angleDiff, distanceFromPathMi } = require('./geo');
const { findAirport } = require('./airports');

const FOUND_TTL_MS = 12 * 60 * 60 * 1000;   // routes rarely change within a day
const MISSING_TTL_MS = 2 * 60 * 60 * 1000;  // retry unknown callsigns later
const FAILED_TTL_MS = 5 * 60 * 1000;        // network error: retry soon
const MAX_PATH_DISTANCE_MI = 100;           // how far off its route a plane may be
const MOTION_CHECK_RADIUS_MI = 40;          // "near" an airport, for the motion check
const MOTION_CHECK_MAX_FT = 12000;          // only check planes low enough to be taking off/landing
const CLEAR_CLIMB_FPM = 500;                // clearly climbing or descending
const TURNBACK_MI = 10;                     // departures may turn back within this distance

const cache = new Map(); // key "source:CALLSIGN" -> { value, expires }

async function cached(key, fetcher) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  let value;
  let ttl;
  try {
    value = await fetcher();
    ttl = value ? FOUND_TTL_MS : MISSING_TTL_MS;
  } catch {
    value = null;
    ttl = FAILED_TTL_MS;
  }
  cache.set(key, { value, expires: Date.now() + ttl });
  return value;
}

function toAirport(icao, extra = {}) {
  const known = findAirport(icao);
  return {
    icao,
    iata: known?.iata || extra.iata || null,
    city: known?.city || extra.city || '',
    lat: known?.lat ?? extra.lat,
    lon: known?.lon ?? extra.lon,
  };
}

async function fromVrs(callsign) {
  const url = `https://vrs-standing-data.adsb.lol/routes/${callsign.slice(0, 2)}/${callsign}.json`;
  const data = await getJson(url);
  if (!data || !Array.isArray(data._airports) || data._airports.length < 2) return null;
  return {
    airports: data._airports.map((a) =>
      toAirport(a.icao, { iata: a.iata, city: a.location, lat: a.lat, lon: a.lon })),
    airlineIcao: data.airline_code || null,
    number: data.number || null,
  };
}

async function fromAdsbdb(callsign) {
  const data = await getJson(`https://api.adsbdb.com/v0/callsign/${callsign}`);
  const r = data?.response?.flightroute;
  if (!r?.origin?.icao_code || !r?.destination?.icao_code) return null;
  const stop = (a) => toAirport(a.icao_code,
    { iata: a.iata_code, city: a.municipality, lat: a.latitude, lon: a.longitude });
  return {
    airports: [stop(r.origin), ...(r.midpoint ? [stop(r.midpoint)] : []), stop(r.destination)],
    airlineIcao: r.airline?.icao || null,
    airlineName: r.airline?.name || null,
    airlineIata: r.airline?.iata || null,
    flightIata: r.callsign_iata || null,
  };
}

/**
 * Does the plane's motion fit this leg? Near the destination a plane shouldn't
 * be climbing away from it, and near the origin it shouldn't be descending
 * toward it. Airlines reuse flight numbers on different routes, so a route
 * database can be out of date even when the path passes over the plane.
 */
function motionFitsLeg(plane, from, to) {
  if (plane.rate == null || plane.altitudeFt == null || plane.altitudeFt > MOTION_CHECK_MAX_FT) return true;
  const nearTo = distanceMi(plane.lat, plane.lon, to.lat, to.lon) <= MOTION_CHECK_RADIUS_MI;
  const nearFrom = distanceMi(plane.lat, plane.lon, from.lat, from.lon) <= MOTION_CHECK_RADIUS_MI;
  const headingAwayFrom = (a) => plane.track == null ? null
    : angleDiff(plane.track, bearingDeg(a.lat, a.lon, plane.lat, plane.lon)) < 90;
  if (nearTo && !nearFrom && plane.rate >= CLEAR_CLIMB_FPM && headingAwayFrom(to) !== false) return false;
  if (nearFrom && !nearTo && plane.rate <= -CLEAR_CLIMB_FPM && headingAwayFrom(from) !== true) return false;
  // Climbing out, but flying back toward the airport it supposedly left. (Real
  // case: SWA3854 climbing out of SFO toward San Jose, listed as SJC -> PDX.)
  // Not checked right next to the origin, where departures often turn around.
  const fromDist = distanceMi(plane.lat, plane.lon, from.lat, from.lon);
  if (nearFrom && !nearTo && fromDist > TURNBACK_MI && plane.rate >= CLEAR_CLIMB_FPM &&
      headingAwayFrom(from) === false) return false;
  return true;
}

/** Returns the route's legs that pass near the plane and fit how it's moving. */
function plausibleLegs(route, plane) {
  const legs = [];
  for (let i = 0; i < route.airports.length - 1; i++) {
    const from = route.airports[i];
    const to = route.airports[i + 1];
    if (from.lat == null || to.lat == null) continue;
    if (distanceFromPathMi(plane.lat, plane.lon, from, to) > MAX_PATH_DISTANCE_MI) continue;
    if (!motionFitsLeg(plane, from, to)) continue;
    legs.push({ from, to });
  }
  return legs;
}

/**
 * Finds the route for a plane ({ callsign, lat, lon, altitudeFt, rate, track }).
 * Returns { legs, airlineIcao, airlineName?, airlineIata?, flightIata?, number? }
 * or null when no believable route is known.
 */
async function lookupRoute(plane) {
  for (const [source, fetcher] of [['vrs', fromVrs], ['adsbdb', fromAdsbdb]]) {
    const route = await cached(`${source}:${plane.callsign}`, () => fetcher(plane.callsign));
    if (!route) continue;
    const legs = plausibleLegs(route, plane);
    if (legs.length) return { ...route, legs };
  }
  return null;
}

/** Drops expired cache entries so memory stays flat over weeks of running. */
function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of cache) if (entry.expires <= now) cache.delete(key);
}

module.exports = { lookupRoute, plausibleLegs, pruneCache };
