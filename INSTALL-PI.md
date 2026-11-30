# Installing on a Raspberry Pi

This puts the flight tracker on a Raspberry Pi so it opens full screen on a
monitor every time the Pi starts. It takes about 15 minutes, mostly waiting for
downloads.

## Before you start

You need:

- A **Raspberry Pi 4** (1 GB RAM is enough) running **Raspberry Pi OS with
  desktop**. If you're setting up a fresh SD card with
  [Raspberry Pi Imager](https://www.raspberrypi.com/software/), choose
  "Raspberry Pi OS (64-bit)", the standard version with desktop. Imager's
  settings screen lets you set a username, password and Wi-Fi so the Pi
  connects on first boot.
- The Pi **connected to the internet** and **plugged into your monitor**, with a
  keyboard and mouse for setup. You won't need them afterward.

## Install

**1. Open a Terminal** on the Pi (the black icon in the top bar, or
Menu → Accessories → Terminal).

**2. Download the app from GitHub:**

```
git clone https://github.com/craigcummings/airport-flight-tracker.git
cd airport-flight-tracker
```

**3. Run the setup script.** It asks for your Pi password once:

```
bash scripts/setup-pi.sh
```

This takes a few minutes. It:

- installs Node.js
- sets the tracker to start automatically in the background
- makes the display open full screen when the desktop starts
- turns off screen blanking so the display stays on

At the end it prints something like:

```
All set. The tracker is running.
  Display:   http://localhost:8080
  Settings:  http://192.168.1.50:8080/settings   (from your phone or PC)
```

**Write down the Settings address.** You'll use it to change settings from your
phone.

**4. Restart the Pi:**

```
sudo reboot
```

When it comes back up, the flight display opens full screen on its own.

## Set your airport

The Pi keeps its own settings and starts on Chicago O'Hare (ORD). To change
them, use a phone or computer on the **same Wi-Fi** as the Pi and open the
Settings address from step 3. Then:

- search for your airport by city, name or code
- choose which rows to show, flights per row, and the refresh rate
- press **Save**

The display updates within a few seconds.

## Finding the settings page later

Lost the address from step 3? Any of these works.

**1. Use the Pi's name.** This is the easiest to remember. On a phone or
computer on the same Wi-Fi, open:

```
http://raspberrypi.local:8080/settings
```

Replace `raspberrypi` with your Pi's hostname if you changed it in Raspberry Pi
Imager. Run `hostname` in a Terminal on the Pi to check. This works on iPhones,
Macs and most Windows PCs. Some Android phones don't support `.local` names; if
it doesn't load, use option 2.

**2. Look up the Pi's IP address.** In a Terminal on the Pi, run:

```
hostname -I
```

It prints something like `192.168.1.50` (if there are several numbers, use the
first one). Then open `http://192.168.1.50:8080/settings`.

**3. On the Pi itself.** Move the mouse on the display and click
**⚙ Settings** in the bottom-right corner. Click "Back to display" when you're
done.

**Tips**

- **Bookmark the page** on your phone, or add it to your home screen, so it's
  one tap away.
- **The IP address can change** after your router restarts. The `.local` name
  in option 1 keeps working when that happens. If you'd rather use the IP
  address, give the Pi a fixed address in your router's settings, usually
  called "DHCP reservation" or "static lease".

## Everyday use

- **Leave full screen:** press **Alt+F4**. Restart the Pi to bring it back.
- **Airline logos** download onto the Pi the first time each airline appears,
  so some cards may show no logo for the first few minutes.

## Updating to a new version

Open a Terminal on the Pi and run:

```
cd ~/airport-flight-tracker
git pull
sudo systemctl restart flight-tracker
```

Then press **F5** on the display to reload it, or restart the Pi.

## Troubleshooting

| Problem | Try |
|---|---|
| The display doesn't open after a reboot | Run `~/airport-flight-tracker/scripts/kiosk.sh` in a Terminal to see the error |
| "Chromium is not installed" | `sudo apt-get install -y chromium`, then reboot |
| The settings page won't open from your phone | Make sure the phone is on the same Wi-Fi as the Pi. See [Finding the settings page later](#finding-the-settings-page-later) |
| "Flight data is delayed" stays on screen | Check the Pi's internet connection. The tracker keeps retrying on its own |
| Is the tracker running? | `systemctl status flight-tracker` |
| See the tracker's recent log | `journalctl -u flight-tracker -n 50` |
| Start over | Run `bash scripts/setup-pi.sh` again. It's safe to repeat |

## Removing it

```
sudo systemctl disable --now flight-tracker
sudo rm /etc/systemd/system/flight-tracker.service
rm ~/.config/autostart/flight-tracker-kiosk.desktop
rm -rf ~/airport-flight-tracker
```
