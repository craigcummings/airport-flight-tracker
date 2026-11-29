'use strict';

// Rough timing for each flight, used to sort the cards:
//   arriving  -> minutes until landing
//   departing -> minutes since takeoff
//   other     -> minutes from being over the airport (distance / speed)
//
// The estimates come mostly from height above the airport, because planes
// follow fairly standard climb and descent profiles. Straight-line distance
// is used as a floor, since a plane can't cover ground faster than its speed.

const NM_PER_MI = 1 / 1.15078;

// Descent: airliners lose about 1,000 ft for every 3 nautical miles flown.
const DESCENT_NM_PER_1000FT = 3;
const APPROACH_SPEED_KT = 140;

// Climb: roughly 2,500 ft/min up to 10,000 ft, then about 1,500 ft/min.
const LOW_CLIMB_FPM = 2500;
const HIGH_CLIMB_FPM = 1500;
const LOW_CLIMB_TOP_FT = 10000;
const TAKEOFF_SPEED_KT = 160;

const DEFAULT_SPEED_KT = 250;

function minutesToLand(heightFt, distNm, gsKt) {
  const trackNm = Math.max(distNm, (heightFt / 1000) * DESCENT_NM_PER_1000FT);
  // Planes slow down early on approach, so weight the average toward approach speed.
  const avgKt = (Math.max(gsKt, APPROACH_SPEED_KT) + 2 * APPROACH_SPEED_KT) / 3;
  return (trackNm / avgKt) * 60;
}

function minutesSinceTakeoff(heightFt, distNm, gsKt) {
  const climbMin = heightFt <= LOW_CLIMB_TOP_FT
    ? heightFt / LOW_CLIMB_FPM
    : LOW_CLIMB_TOP_FT / LOW_CLIMB_FPM + (heightFt - LOW_CLIMB_TOP_FT) / HIGH_CLIMB_FPM;
  const avgKt = (Math.max(gsKt, TAKEOFF_SPEED_KT) + TAKEOFF_SPEED_KT) / 2; // sped up from takeoff
  return Math.max(climbMin, (distNm / avgKt) * 60);
}

/**
 * Estimated minutes for a plane relative to the airport (see top of file).
 * `plane` needs altitudeFt, distanceMi and gsKt.
 */
function estimateMinutes(plane, category, airport) {
  const heightFt = Math.max(0, plane.altitudeFt - (airport.elevationFt || 0));
  const distNm = plane.distanceMi * NM_PER_MI;
  const gsKt = plane.gsKt || DEFAULT_SPEED_KT;
  if (category === 'arriving') return minutesToLand(heightFt, distNm, gsKt);
  if (category === 'departing') return minutesSinceTakeoff(heightFt, distNm, gsKt);
  return (distNm / Math.max(gsKt, APPROACH_SPEED_KT)) * 60;
}

module.exports = { estimateMinutes };
