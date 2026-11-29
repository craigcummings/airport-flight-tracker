'use strict';

// Airport Flight Tracker server.
// Serves the display page, the settings page and a small JSON API, and keeps
// flight data fresh in the background (see poller.js).

const http = require('http');
const fs = require('fs');
const path = require('path');
const poller = require('./poller');
const { getLogo } = require('./logos');
const { searchAirports } = require('./airports');
const { validate, loadSettings, saveSettings, RADIUS_MIN, RADIUS_MAX, PER_ROW_MIN, PER_ROW_MAX, REFRESH_OPTIONS } = require('./settings');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0'; // reachable from phones on the home network
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const PAGES = { '/': 'index.html', '/settings': 'settings.html' };

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function sendFile(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 404, { error: 'Not found' });
  fs.readFile(full, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[path.extname(full)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

function readBody(req, limit = 10000) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > limit) { reject(new Error('Too large')); req.destroy(); }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function flightsResponse() {
  const { settings, airport, rows, counts, updatedAt, error, version } = poller.state;
  return {
    version,
    settings,
    airport: airport && { code: airport.iata, icao: airport.icao, name: airport.name, city: airport.city },
    rows,
    counts,
    updatedAt,
    error,
  };
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && PAGES[url.pathname]) return sendFile(res, PAGES[url.pathname]);
  if (req.method === 'GET' && url.pathname === '/api/flights') return sendJson(res, 200, flightsResponse());
  if (req.method === 'GET' && url.pathname === '/api/airports') {
    const q = (url.searchParams.get('q') || '').slice(0, 60);
    return sendJson(res, 200, { airports: searchAirports(q) });
  }
  if (req.method === 'GET' && url.pathname === '/api/settings') {
    return sendJson(res, 200, {
      settings: poller.state.settings,
      limits: { radiusMin: RADIUS_MIN, radiusMax: RADIUS_MAX, perRowMin: PER_ROW_MIN, perRowMax: PER_ROW_MAX, refreshOptions: REFRESH_OPTIONS },
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/settings') {
    let input;
    try {
      input = JSON.parse(await readBody(req));
    } catch {
      return sendJson(res, 400, { error: 'Could not read the settings that were sent.' });
    }
    const { settings, error } = validate(input);
    if (error) return sendJson(res, 400, { error });
    try {
      saveSettings(settings);
    } catch (err) {
      console.error('Could not save settings:', err.message);
      return sendJson(res, 500, { error: 'Settings could not be saved on the device.' });
    }
    poller.setSettings(settings);
    return sendJson(res, 200, { settings });
  }
  const logo = req.method === 'GET' && url.pathname.match(/^\/logos\/([A-Z]{3})\.png$/);
  if (logo) {
    const data = await getLogo(logo[1]);
    if (!data) {
      res.writeHead(404, { 'Cache-Control': 'max-age=3600' });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' });
    return res.end(data);
  }
  if (req.method === 'GET' && /^\/[\w-]+\.(css|js|svg|ico)$/.test(url.pathname)) {
    return sendFile(res, url.pathname.slice(1));
  }
  sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error('Request failed:', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong.' });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Airport Flight Tracker running at http://localhost:${PORT}`);
  console.log(`Settings page: http://localhost:${PORT}/settings`);
  poller.start(loadSettings());
});
