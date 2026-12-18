#!/bin/bash
# BotWorks Crew local server for macOS.
# Serves the "app" folder to this computer only (localhost) and opens the
# browser. Nothing is installed and nothing leaves this computer.
cd "$(dirname "$0")/app" || { echo "The app folder is missing next to this file."; read -r; exit 1; }
# Always the same port: the browser keeps saved programs per address.
PORT="${BOTWORKS_PORT:-8377}"
URL="http://localhost:$PORT@BASE@/"

echo
echo "  BotWorks Crew is running."
echo "  Address:  $URL"
echo
echo "  Keep this window open while you work."
echo "  Close it when you are finished."
echo

if [ -z "$BOTWORKS_NO_BROWSER" ]; then
    ( sleep 1; if command -v open >/dev/null; then open "$URL"; else xdg-open "$URL"; fi ) >/dev/null 2>&1 &
fi

# macOS ships Ruby. /usr/bin/python3 only exists for real once Apple's
# developer tools are installed; calling it without them pops up an installer,
# so Ruby is tried first.
if [ -z "$BOTWORKS_FORCE_PYTHON" ] && command -v ruby >/dev/null && ruby -e 'require "webrick"' 2>/dev/null; then
    exec ruby -run -e httpd . -p "$PORT" -b 127.0.0.1
elif { [ "$(uname)" != "Darwin" ] || xcode-select -p >/dev/null 2>&1; } && command -v python3 >/dev/null; then
    exec python3 -m http.server "$PORT" --bind 127.0.0.1
else
    echo "This Mac has neither Ruby nor Python 3, so the local copy cannot start."
    echo "Use the installable web app instead (see READ ME FIRST.txt)."
    read -r
    exit 1
fi
