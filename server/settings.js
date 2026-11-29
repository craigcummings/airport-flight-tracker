'use strict';

const fs = require('fs');
const path = require('path');
const { findAirport } = require('./airports');

const SETTINGS_FILE = path.join(__dirname, '..', 'settings.json');

const DEFAULTS = {
  airport: 'ORD',
  radiusMi: 25,
  categories: { departing: true, arriving: true, other: true },
  cardCount: 6,
};

const RADIUS_MIN = 5;
const RADIUS_MAX = 100;
const CARD_COUNTS = [1, 6, 12];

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
  const cardCount = Number(input?.cardCount);
  if (!CARD_COUNTS.includes(cardCount)) {
    return { error: 'Number of cards must be 1, 6 or 12.' };
  }
  return { settings: { airport: airportCode, radiusMi, categories, cardCount } };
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

module.exports = { validate, loadSettings, saveSettings, RADIUS_MIN, RADIUS_MAX, CARD_COUNTS };
