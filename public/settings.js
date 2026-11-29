'use strict';

const form = document.getElementById('settings-form');
const message = document.getElementById('message');
const saveButton = document.getElementById('save');

function showMessage(text, kind) {
  message.textContent = text;
  message.className = `message ${kind || ''}`;
}

function fill(settings) {
  form.airport.value = settings.airport;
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
  const body = {
    airport: form.airport.value.trim().toUpperCase(),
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
