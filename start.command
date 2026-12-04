#!/bin/zsh
# Double-click to open J.A.R.V.I.S. (macOS).
# If the login service is installed (bin/jarvis install), this just makes sure it's running.
# Otherwise it runs JARVIS in this window: close the window to shut it down.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install it from https://nodejs.org and try again."
  read -k1 "?Press any key to close…"
  exit 1
fi
if lsof -iTCP:7777 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "JARVIS is already running — opening the HUD."
  open "http://localhost:7777"
  exit 0
fi
if launchctl print "gui/$(id -u)/local.jarvis.server" >/dev/null 2>&1; then
  launchctl kickstart "gui/$(id -u)/local.jarvis.server"
  sleep 2; open "http://localhost:7777"; exit 0
fi
node server.js --open
