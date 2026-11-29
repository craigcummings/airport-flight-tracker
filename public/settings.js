'use strict';

const form = document.getElementById('settings-form');
const message = document.getElementById('message');
const saveButton = document.getElementById('save');

function showMessage(text, kind) {
  message.textContent = text;
  message.className = `message ${kind || ''}`;
}

// ---------- Airport search ----------
// Typing a code, city or name shows matching airports; picking one fills in
// its code and shows the full name underneath.

const airportInput = form.airport;
const list = document.getElementById('airport-list');
const airportHint = document.getElementById('airport-hint');
const HINT = airportHint.textContent;

let suggestions = [];
let active = -1;
let searchTimer = null;
let searchSeq = 0;

function describe(a) {
  return `${a.name}${a.city && !a.name.includes(a.city) ? `, ${a.city}` : ''} (${a.country})`;
}

function showChosen(a) {
  airportHint.textContent = a ? `✓ ${describe(a)}` : HINT;
  airportHint.classList.toggle('chosen', Boolean(a));
}

function closeList() {
  clearTimeout(searchTimer); // don't let a pending search reopen the list
  list.hidden = true;
  airportInput.setAttribute('aria-expanded', 'false');
  airportInput.removeAttribute('aria-activedescendant');
  active = -1;
}

function setActive(i) {
  active = i;
  [...list.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
  if (i >= 0) {
    airportInput.setAttribute('aria-activedescendant', list.children[i].id);
    list.children[i].scrollIntoView({ block: 'nearest' });
  }
}

function renderList() {
  list.replaceChildren(...suggestions.map((a, i) => {
    const li = document.createElement('li');
    li.id = `airport-option-${i}`;
    li.setAttribute('role', 'option');
    const code = document.createElement('strong');
    code.textContent = a.iata;
    const name = document.createElement('span');
    name.className = 'option-name';
    name.textContent = a.name;
    const place = document.createElement('span');
    place.className = 'option-place';
    place.textContent = [a.city, a.country].filter(Boolean).join(', ');
    li.append(code, name, place);
    li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(a); });
    return li;
  }));
  const open = suggestions.length > 0;
  list.hidden = !open;
  airportInput.setAttribute('aria-expanded', String(open));
  setActive(open ? 0 : -1);
}

async function search(query) {
  const seq = ++searchSeq;
  try {
    const res = await fetch(`/api/airports?q=${encodeURIComponent(query)}`);
    const { airports } = await res.json();
    if (seq !== searchSeq) return []; // a newer search has started
    return airports;
  } catch {
    return [];
  }
}

function choose(a) {
  airportInput.value = a.iata;
  showChosen(a);
  suggestions = [a];
  closeList();
}

airportInput.addEventListener('input', () => {
  showChosen(null);
  clearTimeout(searchTimer);
  const query = airportInput.value.trim();
  if (query.length < 2) { suggestions = []; closeList(); return; }
  searchTimer = setTimeout(async () => {
    suggestions = await search(query);
    renderList();
  }, 150);
});

airportInput.addEventListener('keydown', (e) => {
  if (list.hidden) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % suggestions.length); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((active - 1 + suggestions.length) % suggestions.length); }
  else if (e.key === 'Enter') { e.preventDefault(); if (suggestions[active]) choose(suggestions[active]); }
  else if (e.key === 'Escape') { closeList(); }
});

airportInput.addEventListener('blur', () => setTimeout(closeList, 100));

/** Shows the full name for the code already in the box (e.g. after loading). */
async function describeCurrentCode() {
  const code = airportInput.value.trim();
  const match = (await search(code)).find((a) => a.iata === code || a.icao === code);
  if (match && airportInput.value.trim() === code) { suggestions = [match]; showChosen(match); }
}

/**
 * The code to save: the picked airport, or the best match for whatever was
 * typed (so typing "dubai" and pressing Save still works).
 */
async function airportCodeToSave() {
  const typed = airportInput.value.trim();
  const exact = suggestions.find((a) => a.iata === typed.toUpperCase() || a.icao === typed.toUpperCase());
  if (exact) return exact.iata;
  const results = typed.length >= 2 ? await search(typed) : [];
  return results[0]?.iata || typed.toUpperCase();
}

// ---------- Load and save ----------

function fill(settings) {
  form.airport.value = settings.airport;
  describeCurrentCode();
  form.radius.value = settings.radiusMi;
  form.departing.checked = settings.categories.departing;
  form.arriving.checked = settings.categories.arriving;
  form.other.checked = settings.categories.other;
  form.querySelector(`input[name="perRow"][value="${settings.perRow}"]`).checked = true;
  form.querySelector(`input[name="refreshSec"][value="${settings.refreshSec}"]`).checked = true;
}

async function load() {
  try {
    const res = await fetch('/api/settings', { cache: 'no-store' });
    const { settings, limits } = await res.json();
    form.radius.min = limits.radiusMin;
    form.radius.max = limits.radiusMax;
    document.getElementById('radius-hint').textContent =
      `From ${limits.radiusMin} to ${limits.radiusMax} miles around the airport.`;
    fill(settings);
  } catch {
    showMessage('Could not load the current settings. Is the tracker running?', 'error');
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  closeList();
  const body = {
    airport: await airportCodeToSave(),
    radiusMi: Number(form.radius.value),
    categories: {
      departing: form.departing.checked,
      arriving: form.arriving.checked,
      other: form.other.checked,
    },
    perRow: Number(form.querySelector('input[name="perRow"]:checked')?.value),
    refreshSec: Number(form.querySelector('input[name="refreshSec"]:checked')?.value),
  };

  saveButton.disabled = true;
  showMessage('Saving…');
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    if (!res.ok) {
      showMessage(result.error || 'Could not save settings.', 'error');
    } else {
      fill(result.settings);
      showMessage(`Saved. Now tracking ${result.settings.airport} within ${result.settings.radiusMi} miles.`, 'ok');
    }
  } catch {
    showMessage('Could not reach the tracker. Check that it is running.', 'error');
  } finally {
    saveButton.disabled = false;
  }
});

load();
