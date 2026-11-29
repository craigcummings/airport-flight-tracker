'use strict';

const EARTH_RADIUS_MI = 3958.8;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

/** Great-circle distance in miles between two lat/lon points. */
function distanceMi(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing in degrees (0-360) from point 1 to point 2. */
function bearingDeg(lat1, lon1, lat2, lon2) {
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function compass(deg) {
  return COMPASS[Math.round(deg / 45) % 8];
}

/** Smallest difference between two headings, 0-180 degrees. */
function angleDiff(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * How far (miles) a point is from the flight path between two airports.
 * Points beyond either end are measured to the nearer airport.
 */
function distanceFromPathMi(lat, lon, from, to) {
  const d13 = distanceMi(from.lat, from.lon, lat, lon) / EARTH_RADIUS_MI;
  const legLength = distanceMi(from.lat, from.lon, to.lat, to.lon) / EARTH_RADIUS_MI;
  const b13 = toRad(bearingDeg(from.lat, from.lon, lat, lon));
  const b12 = toRad(bearingDeg(from.lat, from.lon, to.lat, to.lon));
  const crossTrack = Math.asin(Math.sin(d13) * Math.sin(b13 - b12));
  const alongTrack = Math.acos(Math.min(1, Math.max(-1, Math.cos(d13) / Math.cos(crossTrack))));
  const headingAway = Math.cos(b13 - b12) < 0;
  if (headingAway || alongTrack < 0) return d13 * EARTH_RADIUS_MI;
  if (alongTrack > legLength) return distanceMi(to.lat, to.lon, lat, lon);
  return Math.abs(crossTrack) * EARTH_RADIUS_MI;
}

module.exports = { distanceMi, bearingDeg, compass, angleDiff, distanceFromPathMi };
