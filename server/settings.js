'use strict';

const fs = require('fs');
const path = require('path');
const { findAirport } = require('./airports');

// SETTINGS_FILE can point elsewhere, e.g. to test without touching your settings.
const SETTINGS_FILE = process.env.SETTINGS_FILE || path.join(__dirname, '..', 'settings.json');

const DEFAULTS = {
  airport: 'ORD',
  radiusMi: 25,
  categories: { departing: true, arriving: true, other: true },
  perRow: 3,
  refreshSec: 30,
};

const RADIUS_MIN = 5;
const RADIUS_MAX = 100;
const PER_ROW_MIN = 1;
const PER_ROW_MAX = 4;
// adsb.fi allows 1 request per second, so even 10 seconds is well within limits.
const REFRESH_OPTIONS = [10, 30, 60];

/**
 * Checks user-submitted settings. Returns { settings } when valid,
 * or { error } with a message to show on the settings page.
 */
function validate(input) {
  const airportCode = String(input?.airport ?? '').trim().toUpperCase();
  if (!findAirport(airportCode)) {
    return { error: `"${airportCode || '(blank)'}" isn't a known airport code. Try a code like ORD or KORD.` };
  }
  const radiusMi = Number(input?.radiusMi);
  if (!Number.isInteger(radiusMi) || radiusMi < RADIUS_MIN || radiusMi > RADIUS_MAX) {
    return { error: `Radius must be a whole number from ${RADIUS_MIN} to ${RADIUS_MAX} miles.` };
  }
  const c = input?.categories || {};
  const categories = { departing: c.departing === true, arriving: c.arriving === true, other: c.other === true };
  if (!categories.departing && !categories.arriving && !categories.other) {
    return { error: 'Choose at least one kind of flight to show.' };
  }
  const perRow = Number(input?.perRow);
  if (!Number.isInteger(perRow) || perRow < PER_ROW_MIN || perRow > PER_ROW_MAX) {
    return { error: `Flights per row must be from ${PER_ROW_MIN} to ${PER_ROW_MAX}.` };
  }
  const refreshSec = Number(input?.refreshSec);
  if (!REFRESH_OPTIONS.includes(refreshSec)) {
    return { error: `Refresh rate must be ${REFRESH_OPTIONS.join(', ')} seconds.` };
  }
  return { settings: { airport: airportCode, radiusMi, categories, perRow, refreshSec } };
}

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    const { settings } = validate({ ...DEFAULTS, ...saved });
    if (settings) return settings;
  } catch {
    // No saved settings yet, or the file is damaged: fall back to defaults.
  }
  return structuredClone(DEFAULTS);
}

function saveSettings(settings) {
  const tmp = SETTINGS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
  fs.renameSync(tmp, SETTINGS_FILE);
}

module.exports = { validate, loadSettings, saveSettings, RADIUS_MIN, RADIUS_MAX, PER_ROW_MIN, PER_ROW_MAX, REFRESH_OPTIONS };
