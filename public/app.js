'use strict';

// Display page: asks the local server for the latest flights every few seconds
// and redraws the cards when something changed. The server itself only
// contacts the outside data sources at the refresh rate in the settings.

const CHECK_EVERY_MS = 2000;
const LABELS = { departing: 'Departing', arriving: 'Arriving', other: 'Other' };
const EMPTY_NAMES = { departing: 'departures', arriving: 'arrivals', other: 'other airline flights' };
const TREND_ARROWS = { climbing: '▲', descending: '▼', level: '' };

const board = document.getElementById('board');
const template = document.getElementById('card-template');
const statusEl = document.getElementById('status');

let lastVersion = null;
let lastData = null;

const fmt = new Intl.NumberFormat('en-US');

function routeParts(f) {
  if (!f.origin || !f.destination) return { codes: 'Route unknown', cities: '' };
  return {
    codes: `${f.origin.code} → ${f.destination.code}`,
    cities: `${f.origin.city || f.origin.code} → ${f.destination.city || f.destination.code}`,
  };
}

// Estimates are rough, so show whole minutes with a "~".
function timingText(f) {
  const mins = f.minutes < 1 ? '<1 min' : `~${Math.round(f.minutes)} min`;
  if (f.category === 'arriving') return `Lands in ${mins}`;
  if (f.category === 'departing') return `Took off ${mins} ago`;
  return `${Math.round(f.distanceMi)} mi ${f.direction}`;
}

function buildCard(f) {
  const card = template.content.firstElementChild.cloneNode(true);
  card.classList.add(`cat-${f.category}`);
  const q = (sel) => card.querySelector(sel);

  const guessed = f.categoryGuessed && f.category !== 'other';
  q('.band-label').textContent = LABELS[f.category] + (guessed ? '?' : '');
  if (guessed) q('.band-label').title = 'Best guess: route not known';
  q('.band-timing').textContent = timingText(f);
  q('.distance').textContent = `${Math.round(f.distanceMi)} mi ${f.direction}`;
  // Logo for the airline flying the plane; the tile disappears if there's none.
  const logo = q('.logo');
  logo.addEventListener('error', () => q('.logo-tile').remove(), { once: true });
  logo.src = `/logos/${f.callsign.slice(0, 3)}.png`;
  q('.flight-number').textContent = f.flightNumber;
  q('.airline').textContent = f.airline;
  const route = routeParts(f);
  q('.route-codes').textContent = route.codes;
  q('.route-cities').textContent = route.cities || ' ';
  q('.route-cities').title = route.cities;
  if (!f.origin) q('.route').classList.add('unknown');
  q('.aircraft').textContent = f.aircraft || '';
  if (f.highlight) {
    card.classList.add('highlight');
    card.setAttribute('aria-label', `${f.flightNumber}: ${f.aircraft} departing`);
  }

  const arrow = TREND_ARROWS[f.trend];
  q('.altitude').textContent = `${fmt.format(f.altitudeFt)} ft${arrow ? ' ' + arrow : ''}`;
  if (arrow) q('.altitude').setAttribute('aria-label', `${fmt.format(f.altitudeFt)} feet, ${f.trend}`);
  q('.speed').textContent = f.speedMph != null ? `${f.speedMph} mph` : '—';
  return card;
}

function emptySlot(text, category) {
  const div = document.createElement('div');
  div.className = `card empty cat-${category}`;
  div.textContent = text;
  return div;
}

function render(data) {
  const { settings, airport, rows, counts } = data;
  document.getElementById('airport-code').textContent = airport ? airport.code : '—';
  document.getElementById('airport-name').textContent = airport ? airport.name : '';
  document.title = airport ? `Flights near ${airport.code}` : 'Flight Tracker';

  const countsEl = document.getElementById('counts');
  countsEl.replaceChildren(...['departing', 'arriving', 'other']
    .filter((c) => settings.categories[c])
    .map((c) => {
      const span = document.createElement('span');
      span.className = `count cat-${c}`;
      span.innerHTML = '<i aria-hidden="true"></i>';
      span.append(`${counts[c]} ${LABELS[c].toLowerCase()}`);
      return span;
    }));

  // One row per enabled category, each with `perRow` slots.
  const enabled = ['departing', 'arriving', 'other'].filter((c) => settings.categories[c]);
  board.style.gridTemplateRows = `repeat(${enabled.length}, minmax(0, 1fr))`;
  board.style.gridTemplateColumns = `repeat(${settings.perRow}, minmax(0, 1fr))`;
  board.dataset.perRow = settings.perRow;

  const loading = data.updatedAt == null && !data.error;
  const cards = [];
  for (const category of enabled) {
    const flights = rows.find((r) => r.category === category)?.flights || [];
    if (flights.length === 0) {
      // Nothing in this category: one message across the whole row.
      const slot = emptySlot(loading ? 'Looking for flights…'
        : `No ${EMPTY_NAMES[category]} within ${settings.radiusMi} miles right now`, category);
      slot.style.gridColumn = `span ${settings.perRow}`;
      cards.push(slot);
      continue;
    }
    flights.forEach((f) => cards.push(buildCard(f)));
    for (let i = flights.length; i < settings.perRow; i++) {
      const blank = document.createElement('div');
      blank.className = 'slot-blank';
      cards.push(blank);
    }
  }
  board.replaceChildren(...cards);
}

function updateStatus() {
  if (!lastData) {
    statusEl.textContent = 'Connecting…';
    return;
  }
  const { updatedAt, error } = lastData;
  const age = updatedAt ? Math.round((Date.now() - updatedAt) / 1000) : null;
  const ageText = age == null ? '' : age < 60 ? `${age}s ago` : `${Math.round(age / 60)} min ago`;
  statusEl.classList.toggle('warn', Boolean(error));
  statusEl.textContent = error
    ? `${error}${ageText ? ` · last updated ${ageText}` : ''}`
    : ageText ? `Updated ${ageText}` : 'Loading…';
}

async function check() {
  try {
    const res = await fetch('/api/flights', { cache: 'no-store' });
    const data = await res.json();
    if (data.version !== lastVersion) {
      lastVersion = data.version;
      lastData = data;
      render(data);
    }
  } catch {
    lastData = lastData && { ...lastData, error: 'Lost connection to the tracker' };
  }
  updateStatus();
}

function tick() {
  document.getElementById('clock').textContent =
    new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  updateStatus();
}

// Hide the mouse pointer when it hasn't moved for a few seconds.
let idleTimer;
document.addEventListener('mousemove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000);
});

check();
tick();
setInterval(check, CHECK_EVERY_MS);
setInterval(tick, 1000);
