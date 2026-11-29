// Builds data/airports.json from the public-domain (CC0) VRS standing data
// airport list published by adsb.lol. Only airports with an IATA code are kept,
// which covers every airport with scheduled airline service.
//
// Usage:
//   node scripts/build-airports.js            (downloads the CSV)
//   node scripts/build-airports.js file.csv   (uses a local copy)

'use strict';

const fs = require('fs');
const path = require('path');

const SOURCE_URL = 'https://vrs-standing-data.adsb.lol/airports.csv';
const OUT_FILE = path.join(__dirname, '..', 'data', 'airports.json');

function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { fields.push(field); field = ''; }
    else field += ch;
  }
  fields.push(field);
  return fields;
}

async function main() {
  const input = process.argv[2];
  const csv = input
    ? fs.readFileSync(input, 'utf8')
    : await (await fetch(SOURCE_URL)).text();

  const lines = csv.split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0]);
  const col = (name) => header.indexOf(name);
  const iIcao = col('ICAO'), iIata = col('IATA'), iName = col('Name'),
    iLoc = col('Location'), iCountry = col('CountryISO2'),
    iLat = col('Latitude'), iLon = col('Longitude'), iElev = col('AltitudeFeet');

  const airports = [];
  for (const line of lines.slice(1)) {
    const f = parseCsvLine(line);
    const icao = f[iIcao].trim().toUpperCase();
    const iata = f[iIata].trim().toUpperCase();
    const lat = Number(f[iLat]);
    const lon = Number(f[iLon]);
    if (!/^[A-Z]{3}$/.test(iata) || !/^[A-Z0-9]{4}$/.test(icao)) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const elevFt = Math.round(Number(f[iElev])) || 0;
    // Compact row: [icao, iata, name, city, country, lat, lon, elevationFt]
    airports.push([icao, iata, f[iName].trim(), f[iLoc].trim(), f[iCountry].trim(),
      Math.round(lat * 1e4) / 1e4, Math.round(lon * 1e4) / 1e4, elevFt]);
  }

  airports.sort((a, b) => a[0].localeCompare(b[0]));
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, '[\n' + airports.map((a) => JSON.stringify(a)).join(',\n') + '\n]\n');
  console.log(`Wrote ${airports.length} airports to ${path.relative(process.cwd(), OUT_FILE)}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
