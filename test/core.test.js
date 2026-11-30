'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { distanceMi, compass, distanceFromPathMi } = require('../server/geo');
const { findAirport, searchAirports, nearbyAirports } = require('../server/airports');
const { airlineCode, isNonAirlineOperator, isPrivateType, isA380, categorize } = require('../server/classify');
const { plausibleLegs } = require('../server/routes');
const { parsePlane, groupIntoRows } = require('../server/poller');
const { validate } = require('../server/settings');
const { aircraftName } = require('../server/aircraft-types');
const { estimateMinutes } = require('../server/timing');

const ORD = findAirport('ORD');
const DEN = findAirport('KDEN');
const STL = findAirport('STL');
const SFO = findAirport('SFO');
const SBA = findAirport('SBA');

test('finds airports by IATA or ICAO code', () => {
  assert.equal(ORD.icao, 'KORD');
  assert.equal(DEN.iata, 'DEN');
  assert.equal(findAirport('ord').icao, 'KORD');
  assert.equal(findAirport('XXXX'), null);
  assert.equal(findAirport(''), null);
});

test('searches airports by code, city or name', () => {
  const codes = (q) => searchAirports(q).map((a) => a.iata);
  assert.equal(codes('dubai')[0], 'DXB');
  assert.equal(codes('DXB')[0], 'DXB');
  assert.equal(codes('omdb')[0], 'DXB');
  assert.equal(codes('heathrow')[0], 'LHR');
  assert.ok(codes('london').slice(0, 5).includes('LHR'));
  assert.equal(codes('zurich')[0], 'ZRH'); // matches "Zürich"
  assert.ok(codes('chicago').includes('ORD'));
  assert.deepEqual(codes('x'), []); // too short
  assert.ok(searchAirports('a').length === 0 && searchAirports('ai').length <= 8);
});

test('distance and compass direction', () => {
  const d = distanceMi(ORD.lat, ORD.lon, DEN.lat, DEN.lon);
  assert.ok(d > 880 && d < 900, `ORD-DEN should be ~888 mi, got ${d}`);
  assert.equal(compass(0), 'N');
  assert.equal(compass(100), 'E');
  assert.equal(compass(225), 'SW');
});

test('distance from a flight path', () => {
  // A plane over Iowa is near the ORD-DEN path.
  assert.ok(distanceFromPathMi(41.6, -93.6, ORD, DEN) < 40);
  // A plane at ORD is far from the SBA-SFO path.
  assert.ok(distanceFromPathMi(ORD.lat, ORD.lon, SBA, SFO) > 1000);
});

test('rejects a route that does not pass near the plane', () => {
  const wrong = { airports: [SBA, SFO] };
  const right = { airports: [STL, ORD] };
  const near = { lat: 41.94, lon: -88.27, altitudeFt: 5000, rate: -1000, track: 80 };
  assert.equal(plausibleLegs(wrong, near).length, 0);
  assert.equal(plausibleLegs(right, near).length, 1);
});

test('rejects a route that contradicts how the plane is moving', () => {
  const TPA = findAirport('TPA');
  const OGG = findAirport('OGG');
  // Real case: UAL1957 climbing out of SFO, but the database said TPA -> SFO.
  const climbingOut = { lat: 37.599, lon: -122.297, altitudeFt: 3325, rate: 2240, track: 105 };
  assert.equal(plausibleLegs({ airports: [TPA, SFO] }, climbingOut).length, 0);
  assert.equal(plausibleLegs({ airports: [SFO, OGG] }, climbingOut).length, 1);
  // Descending toward SFO: a route departing SFO is wrong, arriving is right.
  const landing = { lat: 37.75, lon: -122.6, altitudeFt: 4000, rate: -900, track: 120 };
  assert.equal(plausibleLegs({ airports: [SFO, OGG] }, landing).length, 0);
  assert.equal(plausibleLegs({ airports: [TPA, SFO] }, landing).length, 1);
  // Real case: SWA3854 climbing out of SFO heading SE toward San Jose, while a
  // database listed SJC -> PDX. Leaving SJC for Portland would head NW, away from SJC.
  const SJC = findAirport('SJC');
  const PDX = findAirport('PDX');
  const swa3854 = { lat: 37.5664, lon: -122.2449, altitudeFt: 4800, rate: 2304, track: 126 };
  assert.equal(plausibleLegs({ airports: [SJC, PDX] }, swa3854).length, 0);
  // Really departing SJC for PDX: climbing, heading NW away from SJC.
  assert.equal(plausibleLegs({ airports: [SJC, PDX] }, { ...swa3854, track: 320 }).length, 1);
  // High in cruise: no motion check.
  const cruising = { ...climbingOut, altitudeFt: 35000 };
  assert.equal(plausibleLegs({ airports: [TPA, SFO] }, cruising).length, 1);
});

test('airline callsign detection', () => {
  assert.equal(airlineCode('UAL551'), 'UAL');
  assert.equal(airlineCode('UAE3U'), 'UAE');
  assert.equal(airlineCode('SKW713X'), 'SKW');
  assert.equal(airlineCode('N281RH'), null);
  assert.equal(airlineCode('C178'), null);
  assert.ok(isPrivateType('CL30'));
  assert.ok(isPrivateType('GLF5'));
  assert.ok(!isPrivateType('B738'));
  assert.ok(!isPrivateType('CRJ7'));
  assert.ok(!isPrivateType('E75L'));
  assert.ok(isA380('A388'));
  assert.ok(!isA380('A359'));
  assert.ok(!isA380(null));
  assert.ok(isNonAirlineOperator('RCH'));
  assert.ok(!isNonAirlineOperator('DAL'));
});

const plane = (extra) => ({ lat: 41.95, lon: -88.27, altitudeFt: 5000, rate: 0, track: 90, distanceMi: 15, ...extra });

test('categorizes by route', () => {
  assert.equal(categorize(plane(), ORD, [{ from: ORD, to: DEN }]).category, 'departing');
  assert.equal(categorize(plane(), ORD, [{ from: STL, to: ORD }]).category, 'arriving');
  const other = categorize(plane(), ORD, [{ from: STL, to: DEN }]);
  assert.equal(other.category, 'other');
  assert.equal(other.guessed, false);
});

test('a plane on final approach here is arriving, even if its route says a nearby airport', () => {
  const LAS = findAirport('LAS');
  const OAK = findAirport('OAK');
  // Real case: SWA1247 4.8 mi NE of SFO at 1,275 ft, descending, pointed at SFO,
  // while databases listed LAS -> OAK.
  const swa1247 = { lat: 37.6765, lon: -122.3315, altitudeFt: 1275, rate: -640, track: 208, distanceMi: 4.8 };
  const r = categorize(swa1247, SFO, [{ from: LAS, to: OAK }], nearbyAirports(SFO));
  assert.deepEqual([r.category, r.guessed], ['arriving', true]);
  // Same position but heading toward Oakland instead: it's Oakland traffic.
  assert.equal(categorize({ ...swa1247, track: 30 }, SFO, [{ from: LAS, to: OAK }]).category, 'other');
  // Pointed at SFO but far too high for a landing here (passing over): other.
  assert.equal(categorize({ ...swa1247, altitudeFt: 5000 }, SFO, [{ from: LAS, to: OAK }]).category, 'other');
});

test('SWA3854 climbing out of SFO is a (guessed) departure', () => {
  const p = { lat: 37.5664, lon: -122.2449, altitudeFt: 4800, rate: 2304, track: 126, distanceMi: 8 };
  const r = categorize(p, SFO, [], nearbyAirports(SFO)); // its only route was rejected above
  assert.deepEqual([r.category, r.guessed], ['departing', true]);
});

test('a plane climbing away from a neighbor airport is not guessed as ours', () => {
  const OAK = findAirport('OAK');
  const neighbors = nearbyAirports(SFO);
  assert.ok(neighbors.some((a) => a.iata === 'OAK') && neighbors.some((a) => a.iata === 'SJC'));
  assert.ok(!neighbors.some((a) => a.iata === 'SFO'));
  // Real case: SWA2653, 9.1 mi from OAK flying 4° off straight away from it,
  // 14 mi from SFO, climbing. Place it 9 mi from OAK on a 138° track.
  const lat = OAK.lat - (9 / 69) * Math.cos((138 * Math.PI) / 180) * -1;
  const lon = OAK.lon + (9 / 54.6) * Math.sin((138 * Math.PI) / 180);
  const dist = distanceMi(SFO.lat, SFO.lon, lat, lon);
  const swa2653 = { lat, lon, altitudeFt: 5375, rate: 3200, track: 138, distanceMi: dist };
  assert.equal(categorize(swa2653, SFO, [], neighbors).category, 'other');
  // Without knowing about Oakland, the old guess would have said "departing".
  assert.equal(categorize(swa2653, SFO, [], []).category, 'departing');
  // From Oakland's point of view it IS a departure.
  const fromOak = { ...swa2653, distanceMi: distanceMi(OAK.lat, OAK.lon, lat, lon) };
  assert.equal(categorize(fromOak, OAK, [], nearbyAirports(OAK)).category, 'departing');
});

test('a plane about to land here is arriving, even with a wrong route', () => {
  const LAX = findAirport('LAX');
  const SMF = findAirport('SMF');
  // Real case: SWA775 at 350 ft, 1.5 mi NE of SFO, descending, heading SW.
  const swa775 = { lat: 37.6369, lon: -122.3608, altitudeFt: 350, rate: -512, track: 208, distanceMi: 1.5 };
  const result = categorize(swa775, SFO, [{ from: SMF, to: LAX }]);
  assert.deepEqual([result.category, result.guessed, result.leg], ['arriving', true, null]);
  // Same spot, climbing away: departing.
  const climbing = { ...swa775, altitudeFt: 1200, rate: 2500, track: 30 };
  assert.equal(categorize(climbing, SFO, [{ from: SMF, to: LAX }]).category, 'departing');
  // A correct route still wins.
  assert.equal(categorize(swa775, SFO, [{ from: LAX, to: SFO }]).guessed, false);
  // Higher up, a route that passes by is still "other".
  assert.equal(categorize({ ...swa775, altitudeFt: 9000 }, SFO, [{ from: SMF, to: LAX }]).category, 'other');
});

test('guesses category when the route is unknown', () => {
  // West of ORD, flying east (toward it) and descending.
  const arriving = categorize(plane({ rate: -1200, track: 90 }), ORD, []);
  assert.deepEqual([arriving.category, arriving.guessed], ['arriving', true]);
  // West of ORD, flying west (away) and climbing.
  const departing = categorize(plane({ rate: 2000, track: 270 }), ORD, []);
  assert.deepEqual([departing.category, departing.guessed], ['departing', true]);
  // High and level: just passing by.
  assert.equal(categorize(plane({ altitudeFt: 36000 }), ORD, []).category, 'other');
  // Real case: climbing out of Oakland, 10 mi from SFO at 475 ft. Too low to
  // have departed SFO, so it's not guessed as an SFO departure.
  const oak = { lat: 37.72, lon: -122.22, altitudeFt: 475, rate: 1500, track: 45, distanceMi: 10 };
  assert.equal(categorize(oak, SFO, []).category, 'other');
});

test('ignores planes on the ground and stale positions', () => {
  const ac = { hex: 'a1', flight: 'UAL1 ', lat: 41.97, lon: -87.9, alt_baro: 'ground' };
  assert.equal(parsePlane(ac, ORD), null);
  assert.equal(parsePlane({ ...ac, alt_baro: 3000, seen_pos: 120 }, ORD), null);
  const p = parsePlane({ ...ac, alt_baro: 3000, gs: 200, baro_rate: -800 }, ORD);
  assert.equal(p.callsign, 'UAL1');
  assert.equal(p.speedMph, 230);
});

test('validates settings', () => {
  const good = { airport: 'kord', radiusMi: 25, categories: { departing: true, arriving: false, other: true }, perRow: 4, refreshSec: 10 };
  assert.equal(validate(good).settings.airport, 'KORD');
  assert.match(validate({ ...good, airport: 'ZZZZ' }).error, /known airport/);
  assert.match(validate({ ...good, radiusMi: 101 }).error, /Radius/);
  assert.match(validate({ ...good, radiusMi: 2.5 }).error, /Radius/);
  assert.match(validate({ ...good, categories: {} }).error, /at least one/);
  assert.match(validate({ ...good, perRow: 5 }).error, /per row/);
  assert.match(validate({ ...good, perRow: 0 }).error, /per row/);
  assert.match(validate({ ...good, perRow: 2.5 }).error, /per row/);
  assert.equal(validate({ ...good, refreshSec: 60 }).settings.refreshSec, 60);
  assert.match(validate({ ...good, refreshSec: 5 }).error, /Refresh rate/);
  assert.match(validate({ ...good, refreshSec: undefined }).error, /Refresh rate/);
});

test('groups flights into one row per enabled category', () => {
  const f = (category, minutes) => ({ category, minutes });
  const flights = [f('arriving', 1), f('departing', 2), f('arriving', 3), f('arriving', 4), f('other', 5)];
  const rows = groupIntoRows(flights, {
    categories: { departing: true, arriving: true, other: false }, perRow: 2,
  });
  assert.deepEqual(rows.map((r) => r.category), ['departing', 'arriving']);
  assert.deepEqual(rows[0].flights.map((x) => x.minutes), [2]);
  assert.deepEqual(rows[1].flights.map((x) => x.minutes), [1, 3]); // soonest two only
});

test('estimates minutes to landing and since takeoff', () => {
  const at = (altitudeFt, distanceMi, gsKt) => ({ altitudeFt, distanceMi, gsKt });
  // Short final: 1,000 ft, 3 mi out at 150 kt -> about a minute.
  const final = estimateMinutes(at(1000, 3, 150), 'arriving', ORD);
  assert.ok(final > 0.5 && final < 2, `final approach: ${final}`);
  // 10,000 ft above the field on descent -> roughly 10-15 minutes.
  const descent = estimateMinutes(at(10672, 25, 280), 'arriving', ORD);
  assert.ok(descent > 9 && descent < 16, `descent: ${descent}`);
  assert.ok(final < descent);
  // Climbing through 5,000 ft above the field -> about 2 minutes after takeoff.
  const climb = estimateMinutes(at(5672, 6, 220), 'departing', ORD);
  assert.ok(climb > 1.5 && climb < 3, `climb: ${climb}`);
  // Uses height above the airport: 7,000 ft at Denver (5,431 ft) is low.
  const den = estimateMinutes(at(7000, 4, 150), 'arriving', DEN);
  assert.ok(den < 2.5, `Denver approach: ${den}`);
});

test('readable aircraft names', () => {
  assert.equal(aircraftName('B738', 'BOEING 737-800'), 'Boeing 737-800');
  assert.equal(aircraftName('ZZZZ', 'AIRBUS A-320'), 'Airbus A320');
  assert.equal(aircraftName('ZZZZ', null), 'ZZZZ');
});
