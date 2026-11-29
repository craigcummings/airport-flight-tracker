# Airport Flight Tracker

A wall display for a Raspberry Pi that shows live commercial flights near an
airport you choose: where each flight is going, and whether it's departing,
arriving or just passing by.

- Pick any airport worldwide and a radius of 5–100 miles
- Show departing flights, arriving flights, other airline flights nearby, or any mix
- Each kind of flight gets its own row, with 1–4 flights per row
- Sorted by time: next to land, or most recently departed, first
- Shows airline logo, route and aircraft type, and puts a red border on any
  A380 taking off
- Refreshes every 10, 30 or 60 seconds (your choice)
- Change settings from your phone or PC on your home Wi-Fi

See [SPEC.md](SPEC.md) for the full design.

## Try it on your PC

You need [Node.js](https://nodejs.org) 18 or newer. There's nothing else to install.

```
npm start
```

Then open <http://localhost:8080> for the display and
<http://localhost:8080/settings> for the settings.

Run the tests with `npm test`.

## Install on the Raspberry Pi

**See [INSTALL-PI.md](INSTALL-PI.md) for step-by-step instructions**, including
updating, troubleshooting and removal. In short:

```
git clone https://github.com/craigcummings/airport-flight-tracker.git
cd airport-flight-tracker
bash scripts/setup-pi.sh
sudo reboot
```

## How it works

A small Node.js server (no extra packages) fetches aircraft near the airport
every 10, 30 or 60 seconds, looks up each flight's route, keeps airline flights, and works
out whether each one is departing, arriving or neither. The display page reads
the results from that server.

| Data | Source |
|---|---|
| Live aircraft positions | [adsb.fi](https://adsb.fi) Open Data API (free, personal non-commercial use) |
| Flight routes | [adsb.lol](https://www.adsb.lol) route data (public domain), with [adsbdb](https://www.adsbdb.com) as a backup |
| Airline names | [adsbdb](https://www.adsbdb.com) |
| Airport list | adsb.lol / VRS standing data (public domain), in `data/airports.json` |
| Airline logos | [Jxck-S/airline-logos](https://github.com/Jxck-S/airline-logos), downloaded as needed |

**About the logos:** airline logos are trademarks and artwork owned by each
airline. They are **not** included in this repository. Each device downloads
the logos it needs into `cache/logos/` (ignored by Git), for personal,
non-commercial display only. Don't commit or redistribute them.

Route databases are crowd-sourced, so a route is only shown when its flight
path actually passes near the plane. When a route is unknown, the category is a
best guess from whether the plane is climbing away from or descending toward
the airport, and the card shows a "?" (e.g. "ARRIVING?").

To refresh the airport list: `npm run build-airports`.

### Files

```
server/      the background server
  index.js       web server and API
  poller.js      fetches flights on a timer and builds the cards
  routes.js      route lookup and checks
  classify.js    departing / arriving / other, and the airline filter
public/      the display and settings pages
scripts/     Raspberry Pi setup, kiosk launcher, airport list builder
data/        bundled airport list
test/        automated tests
```

Settings are saved in `settings.json`, and airline names are cached in
`cache/`. Neither is stored in Git.
