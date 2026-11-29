#!/usr/bin/env bash
# One-time setup on a Raspberry Pi running Raspberry Pi OS with the desktop.
#
#   cd ~/airport-flight-tracker
#   bash scripts/setup-pi.sh
#
# What it does:
#   1. Installs Node.js (if missing or older than version 18)
#   2. Runs the tracker as a background service that starts on boot
#   3. Opens the display full screen (kiosk mode) when the desktop starts
#   4. Turns off screen blanking so the display stays on
#
# Safe to run again; it just refreshes everything.

set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="$(whoami)"
PORT=8080

if [ "$(id -u)" -eq 0 ]; then
  echo "Please run this as your normal user (without sudo). It will ask for your password when needed."
  exit 1
fi

echo "==> Setting up Airport Flight Tracker in $APP_DIR"

# 1. Node.js -------------------------------------------------------------
node_major() { node -e 'console.log(process.versions.node.split(".")[0])' 2>/dev/null || echo 0; }
if [ "$(node_major)" -lt 18 ]; then
  echo "==> Installing Node.js"
  sudo apt-get update
  sudo apt-get install -y nodejs
fi
if [ "$(node_major)" -lt 18 ]; then
  echo "Node.js 18 or newer is needed, but $(node --version 2>/dev/null || echo 'none') is installed."
  echo "See https://nodejs.org for other ways to install it, then run this script again."
  exit 1
fi
NODE_BIN="$(command -v node)"
echo "    Node.js $(node --version)"

# 2. Background service ------------------------------------------------------
echo "==> Installing the flight-tracker service"
sudo tee /etc/systemd/system/flight-tracker.service > /dev/null <<EOF
[Unit]
Description=Airport Flight Tracker
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
ExecStart=$NODE_BIN server/index.js
Environment=PORT=$PORT
# Keep memory use small on a 1 GB Pi.
Environment=NODE_OPTIONS=--max-old-space-size=96
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable flight-tracker.service
sudo systemctl restart flight-tracker.service

# 3. Kiosk display on desktop start -----------------------------------------------
echo "==> Setting the display to open full screen at startup"
chmod +x "$APP_DIR/scripts/kiosk.sh"
mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/flight-tracker-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Flight Tracker Display
Exec=$APP_DIR/scripts/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF

# 4. Keep the screen on ----------------------------------------------------------
if command -v raspi-config > /dev/null; then
  echo "==> Turning off screen blanking"
  sudo raspi-config nonint do_blanking 1 || echo "    (could not change screen blanking; you can turn it off in Raspberry Pi Configuration)"
fi

# Done -------------------------------------------------------------------------
sleep 2
if systemctl is-active --quiet flight-tracker.service; then
  echo
  echo "All set. The tracker is running."
else
  echo
  echo "The service didn't start. See what went wrong with:  journalctl -u flight-tracker -n 50"
fi
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo "  Display:   http://localhost:$PORT"
echo "  Settings:  http://${IP:-<pi-address>}:$PORT/settings   (from your phone or PC)"
echo
echo "Restart the Pi (sudo reboot) to see the display open full screen."
