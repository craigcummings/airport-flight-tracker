#!/usr/bin/env bash
# Opens the flight display full screen. Started automatically with the desktop
# (see setup-pi.sh). To leave kiosk mode, press Alt+F4.

URL="http://localhost:${PORT:-8080}"

# Wait up to 2 minutes for the tracker service to answer.
for _ in $(seq 1 60); do
  if curl -fs -o /dev/null "$URL/api/flights"; then break; fi
  sleep 2
done

BROWSER="$(command -v chromium-browser || command -v chromium)"
if [ -z "$BROWSER" ]; then
  echo "Chromium is not installed. Install it with: sudo apt-get install -y chromium" >&2
  exit 1
fi

exec "$BROWSER" \
  --kiosk "$URL" \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --disable-session-crashed-bubble \
  --disable-features=Translate \
  --password-store=basic \
  --check-for-update-interval=31536000 \
  --renderer-process-limit=2
