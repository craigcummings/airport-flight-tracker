'use strict';

const { bearingDeg, angleDiff, distanceMi } = require('./geo');

// Airline-style callsign: 3-letter ICAO airline code + flight number,
// optionally ending in letters (e.g. "DAL456", "UAE3U", "SKW713X").
const AIRLINE_CALLSIGN = /^[A-Z]{3}\d{1,4}[A-Z]{0,2}$/;

// Operators that use airline-style callsigns but aren't commercial airlines:
// military transport and fractional/private jet companies.
const NOT_AIRLINES = new Set([
  'RCH', 'CNV', 'PAT', 'SAM', 'RRR', 'CFC', 'GAF', 'IAM', 'NAF', 'BAF', 'ASY', 'HKY',
  'EJA', 'LXJ', 'EJM', 'XOJ', 'VJT', 'JTL', 'TWY', 'GPD', 'JRE',
]);

// Business jets and small planes. A plane like this with no known route is a
// private or charter flight, even if its callsign looks like an airline's.
const PRIVATE_TYPES = /^(CL[36]\d|GLF\d|GL[57]T|GLEX|GA[5-8]C|G[2-7]\d\d|C25[ABC]|C5[0-9]|C6[58]A|C680|C700|C750|E5[05]P|E545|E550|LJ\d\d|FA\d[0-9X]|F2TH|F900|H25[AB]|HA4T|BE\d\d|PC12|PC24|PRM1|SR2\d|C1\d\d|C2\d\d|P46T|TBM\d)$/;

function isPrivateType(typeCode) {
  return Boolean(typeCode && PRIVATE_TYPES.test(typeCode));
}

const MIN_FT_PER_MI = 150;
// "At the airport": within this distance and below this height above it.
const AT_AIRPORT_MI = 4;
const AT_AIRPORT_FT = 2000;
// "On final approach": limits for the glide path check.
const FINAL_MAX_MI = 15;
const FINAL_MAX_FT_PER_MI = 350;
const FINAL_SLACK_FT = 300;
const FINAL_MAX_OFF_DEG = 15;
// When comparing airports: each mile of distance counts like this many degrees
// of heading. Closer airports, and straighter paths, fit better.
const MILE_WEIGHT = 2;

/** Airbus A380 type codes: A388 (A380-800), plus any future A38x variant. */
function isA380(typeCode) {
  return /^A38\d$/.test(typeCode || '');
}

function airlineCode(callsign) {
  return AIRLINE_CALLSIGN.test(callsign) ? callsign.slice(0, 3) : null;
}

function isNonAirlineOperator(code) {
  return NOT_AIRLINES.has(code);
}

/** "climbing" / "descending" / "level", from vertical rate in feet per minute. */
function verticalTrend(rateFpm) {
  if (rateFpm == null) return 'level';
  if (rateFpm >= 300) return 'climbing';
  if (rateFpm <= -300) return 'descending';
  return 'level';
}

/** Is the plane flying away from the airport (vs. toward it)? */
function headingAway(plane, airport) {
  if (plane.track == null) return null;
  const outbound = bearingDeg(airport.lat, airport.lon, plane.lat, plane.lon);
  return angleDiff(plane.track, outbound) < 90;
}

/**
 * Is the plane on a straight-in final approach to `airport`? A normal 3° glide
 * path is about 280 ft per mile; this allows roughly 150-350 ft per mile.
 */
function onFinal(plane, airport, heightFt, trend) {
  if (trend !== 'descending' || plane.track == null) return false;
  if (plane.distanceMi > FINAL_MAX_MI) return false;
  const lo = plane.distanceMi * MIN_FT_PER_MI;
  const hi = plane.distanceMi * FINAL_MAX_FT_PER_MI + FINAL_SLACK_FT;
  if (heightFt < lo || heightFt > hi) return false;
  const toAirport = bearingDeg(plane.lat, plane.lon, airport.lat, airport.lon);
  return angleDiff(plane.track, toAirport) <= FINAL_MAX_OFF_DEG;
}

/**
 * How well the plane's motion fits taking off from (`departing`) or landing at
 * (`arriving`) airport `a`: lower is better, null means it doesn't fit at all.
 * Combines how directly it points away from / toward `a` with how far away it is.
 */
function fitScore(plane, a, kind) {
  if (plane.track == null) return null;
  const dist = distanceMi(plane.lat, plane.lon, a.lat, a.lon);
  const heightFt = plane.altitudeFt - (a.elevationFt || 0);
  if (heightFt < dist * MIN_FT_PER_MI) return null; // too low to be using `a`
  const radial = kind === 'departing'
    ? bearingDeg(a.lat, a.lon, plane.lat, plane.lon)   // straight away from a
    : bearingDeg(plane.lat, plane.lon, a.lat, a.lon);  // straight toward a
  const off = angleDiff(plane.track, radial);
  if (off >= 90) return null;
  return off + dist * MILE_WEIGHT;
}

/** True when some neighboring airport explains the motion better than `airport`. */
function neighborFitsBetter(plane, airport, neighbors, kind) {
  const mine = fitScore(plane, airport, kind);
  if (mine == null) return true;
  return neighbors.some((n) => {
    const theirs = fitScore(plane, n, kind);
    return theirs != null && theirs < mine;
  });
}

/**
 * Decides departing / arriving / other for a plane near `airport`.
 * `legs` are the plausible route legs from the route lookup (may be empty).
 * `neighbors` are other airline airports nearby, used when guessing.
 * Returns { category, guessed, leg }.
 */
function categorize(plane, airport, legs, neighbors = []) {
  const trend = verticalTrend(plane.rate);
  const away = headingAway(plane, airport);
  const heightFt = plane.altitudeFt - (airport.elevationFt || 0);

  // Very low and very close: this plane is taking off from or landing at this
  // airport, whatever a route database says. (Real case: SWA775 at 350 ft,
  // 1.5 mi from SFO, while the databases listed SMF-LAX-AUS and AUS-OAK.)
  const atAirport = plane.distanceMi <= AT_AIRPORT_MI && heightFt <= AT_AIRPORT_FT;
  const routeUsesAirport = legs.some((l) => l.from.icao === airport.icao || l.to.icao === airport.icao);
  if (atAirport && !routeUsesAirport) {
    const leaving = trend === 'climbing' || (trend === 'level' && away === true);
    return { category: leaving ? 'departing' : 'arriving', guessed: true, leg: null };
  }

  // Lined up on final approach: descending, pointed straight at this airport,
  // and at about the height of a normal glide path for its distance. (Real
  // case: SWA1247 on final to SFO, 1° off, while databases said LAS -> OAK.)
  if (!routeUsesAirport && onFinal(plane, airport, heightFt, trend) &&
      !neighborFitsBetter(plane, airport, neighbors, 'arriving')) {
    return { category: 'arriving', guessed: true, leg: null };
  }

  if (legs.length) {
    const departing = legs.find((l) => l.from.icao === airport.icao);
    const arriving = legs.find((l) => l.to.icao === airport.icao);
    if (departing && arriving) {
      // The airport is a stop in the middle of the route: use the plane's motion.
      const leaving = trend === 'climbing' || (trend === 'level' && away === true);
      return leaving
        ? { category: 'departing', guessed: false, leg: departing }
        : { category: 'arriving', guessed: false, leg: arriving };
    }
    if (departing) return { category: 'departing', guessed: false, leg: departing };
    if (arriving) return { category: 'arriving', guessed: false, leg: arriving };
    return { category: 'other', guessed: false, leg: legs[0] };
  }

  // No believable route: guess from motion close to the airport. The plane must
  // also be high enough for its distance (a normal climb or glide path gains
  // well over 150 ft per mile), or it's using a different, nearby airport.
  const highEnough = heightFt >= plane.distanceMi * MIN_FT_PER_MI;
  const lowAndClose = plane.distanceMi <= 30 && heightFt <= 15000 && highEnough;
  // A nearby airport that fits better wins. (Real case: SWA2653 climbing straight
  // away from Oakland was being guessed as an SFO departure.)
  if (lowAndClose && trend === 'climbing' && away === true &&
      !neighborFitsBetter(plane, airport, neighbors, 'departing')) {
    return { category: 'departing', guessed: true, leg: null };
  }
  if (lowAndClose && trend === 'descending' && away === false &&
      !neighborFitsBetter(plane, airport, neighbors, 'arriving')) {
    return { category: 'arriving', guessed: true, leg: null };
  }
  return { category: 'other', guessed: true, leg: null };
}

module.exports = { airlineCode, isNonAirlineOperator, isPrivateType, isA380, verticalTrend, categorize };
