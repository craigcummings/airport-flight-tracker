# Airport Flight Tracker — Spec (v1)

A wall display for a Raspberry Pi 4 that shows live commercial flights near an
airport you choose, as a grid of cards on a standard monitor.

## Goals

- Show commercial airline flights near a selected airport, in a row per
  category, soonest first.
- Show each flight's route (origin → destination) and whether it is departing
  from, arriving at, or just passing the selected airport.
- Run reliably and lightly on a Raspberry Pi 4 with 1 GB RAM.
- Use only free data sources. No paid services, no accounts required.

## Features

### 1. Airport and radius
- The user picks an airport by typing a code (IATA `ORD` or ICAO `KORD`), a
  city (`dubai`) or part of a name (`heathrow`). Matching airports appear in a
  list as they type, busiest airports first; arrow keys and Enter, or a click,
  pick one. Pressing Save without picking uses the best match. Airports
  worldwide are supported.
- The user sets a search radius in miles: **5–100, default 25**.
- Distances are measured from the airport's reference point.

### 2. Flight categories
Only **commercial airline flights** are shown. Private planes, helicopters and
military aircraft are excluded.

Each flight falls into one category, and the user can turn each one on or off
(any combination):

| Category  | Rule                                                        |
|-----------|-------------------------------------------------------------|
| Departing | Route origin is the selected airport                        |
| Arriving  | Route destination is the selected airport                   |
| Other     | Commercial flight in the area not departing from or arriving at the selected airport |

Each card has a colored band and label showing its category. Colors are chosen
to stay distinguishable for color-blind viewers, and the text label is always
shown, so color is never the only cue.

**When a route is unknown or missing**, the category is guessed from flight
behavior near the airport: climbing away from it is treated as departing, and
descending toward it as arriving. Otherwise the flight is "other". A guessed
category is marked on the card, e.g. "Arriving?".

### 3. Rows and flights per row
Each enabled category gets **its own row**, always in the same order:
Departing, Arriving, Other. Turning a category off removes its row, and the
remaining rows grow to fill the screen.

The user picks **1–4 flights per row**. Cards on screen = rows × flights per
row, e.g. 3 rows × 3 = 9 cards, or 1 row × 1 = a single full-screen card.

The layout targets a landscape 1920 × 1080 screen and scales to other sizes.

### 4. Refresh
- Data refreshes every **10, 30 or 60 seconds** (a setting; default 30).
- After each refresh, each row shows its category's flights that are
  **closest in time** to the airport:
  - Arriving: estimated minutes until landing
  - Departing: estimated minutes since takeoff
  - Other: minutes to fly from its position to the airport (distance ÷ speed)
- Estimates come mainly from height above the airport (airliners descend about
  1,000 ft per 3 nautical miles, and climb about 2,500 ft/min to 10,000 ft and
  1,500 ft/min above that). Straight-line distance ÷ speed is used as a minimum.
  Cards show the estimate, e.g. "Lands in ~4 min" or "Took off ~3 min ago".
- Planes on the ground (taxiing or parked) are excluded.
- If a row has fewer flights than slots, the extra slots stay empty. A row
  with no flights at all shows a quiet note, e.g. "No departures within 25
  miles right now".

### Card contents
- Airline logo, on a small white tile (hidden when no logo is available)
- Airline name
- Flight number using the 3-letter ICAO airline code, as broadcast by the
  plane, e.g. `SKW 5332` or `UAL 1234`
- Route with city and code, e.g. `Chicago ORD → Denver DEN`
- Aircraft type, e.g. `✈ Boeing 737-800`, always shown (on short cards the
  city names and airline name are hidden first)
- **A380 spotlight:** a departing Airbus A380 (type code `A38x`) gets a thick
  red border around its card
- Altitude (feet), with a climbing or descending indicator
- Ground speed (mph)
- Distance from the airport (miles) and compass direction, e.g. `8 mi NE`
- Category band and label, with the time estimate (or distance, for "Other")

### Settings
- A settings page, reachable from any phone or computer on the home network
  (e.g. `http://<pi-address>:8080/settings`) and also on the Pi itself.
- Settings: airport code, radius, enabled categories, flights per row,
  refresh rate.
- Changes apply at the next refresh without restarting, and are saved so they
  survive a reboot.

### Startup
- On boot, the Pi starts the app and opens the display full screen (kiosk
  mode), with no keyboard or mouse needed.

## Units
Miles, feet and mph throughout.

## Data sources

| Purpose               | Source | Notes |
|-----------------------|--------|-------|
| Live aircraft positions | [adsb.fi Open Data API](https://github.com/adsbfi/opendata) — `/api/v3/lat/{lat}/lon/{lon}/dist/{nm}` | Free, no key. Limit 1 request/sec, so one request every 10–60 s is well within it. Personal, non-commercial use only; **must credit adsb.fi with a link**, shown on the display. Radius is in nautical miles (max 250). |
| Flight routes (primary) | adsb.lol VRS standing data route files: `https://vrs-standing-data.adsb.lol/routes/{first 2 letters}/{callsign}.json` | Public domain (CC0), served from a CDN, no quota. (The `POST /api/0/routeset` endpoint returned empty responses when tested, so it isn't used.) |
| Flight routes (fallback) | adsbdb.com `GET /v0/callsign/{callsign}` | Used for callsigns adsb.lol doesn't know. Route data may not be copied or republished, so it is only cached locally. |
| Airline names           | adsbdb.com `GET /v0/airline/{icao}` | Looked up once per airline and saved locally. |
| Airline logos           | Jxck-S/airline-logos on GitHub, by ICAO code (`flightaware_logos/`, then `radarbox_logos/`) | Logos are airline trademarks and are **never stored in the repository**. The server downloads each one on first use into `cache/logos/` (ignored by Git) for personal display only. Missing logos are re-checked weekly. |
| Airport locations       | adsb.lol VRS standing data `airports.csv` | Public domain (CC0), and uses the same airport codes as the route data. A trimmed copy (airports with an IATA code) ships with the app. |
| Aircraft type names     | Type code from the ADS-B data, mapped to a readable name with a small bundled table | |

**Commercial filter:** the callsign must match an airline pattern (3-letter
ICAO airline code + flight number, e.g. `DAL456`), the operator must not be on a
short list of military and private-jet operators, and either a route is known
or the operator has an IATA airline code. Routes are only used when the flight
path passes within 100 miles of the plane, since route data is crowd-sourced
and callsigns get reused.

**Route caching:** routes are cached by callsign for 12 hours, so each flight
is looked up only once while it's in view. This keeps network and CPU use low.

## Architecture

```
Raspberry Pi 4
┌───────────────────────────────────────────────────────────┐
│ Node.js server (no external packages)                     │
│  • every 10/30/60 s: fetch aircraft from adsb.fi          │
│  • look up new callsigns' routes (adsb.lol → adsbdb)      │
│  • filter, categorize, sort by distance                   │
│  • serves: display page, settings page, /api/flights JSON │
│  • saves settings to settings.json                        │
└───────────────────────────────────────────────────────────┘
          ▲                                    ▲
          │ http://localhost:8080              │ http://<pi>:8080/settings
  Chromium in kiosk mode (monitor)      phone / PC on home Wi-Fi
```

- **Server:** Node.js using only built-in modules (`http`, `fetch`, `fs`), so
  there's nothing to install from npm and memory use stays small.
- **Front end:** plain HTML, CSS and JavaScript. No framework, no build step.
- **Only the server calls the external APIs.** The display page polls the
  local server, so opening extra browser tabs never adds API traffic.
- **Memory budget:** under ~100 MB for the server. Chromium showing one simple
  page should keep the whole system comfortably within 1 GB.

## Error handling
- If a data source is unreachable or rate-limited, keep showing the last
  results with a small "Data delayed — last updated 2 min ago" notice, and back
  off before retrying.
- An unknown airport code shows an error on the settings page and keeps the
  previous airport.
- A missing route shows "Route unknown" and falls back to the category guess.

## Development and deployment
1. Build and test on the Windows PC, viewing the display in a browser.
2. Push to GitHub.
3. On the Pi (Raspberry Pi OS with desktop, on the network): install Node.js,
   clone the repo, and run a setup script that turns on auto-start and kiosk
   mode.
4. Updates: `git pull` on the Pi and restart the service.

## Out of scope for v1
- A map view
- Showing private, military or helicopter traffic
- Physical LED panel hardware
- Flight history or statistics
