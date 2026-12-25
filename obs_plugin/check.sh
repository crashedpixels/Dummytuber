#!/bin/bash
# Starts a real OBS with dist/dummytuber.so installed, and fails unless OBS loads it and closes cleanly.
# Needs obs-studio, xvfb and dbus.
set -euo pipefail
cd "$(dirname "$0")"
home=$(mktemp -d)
trap 'rm -rf "$home"' EXIT
export HOME=$home XDG_CONFIG_HOME=$home/config XDG_RUNTIME_DIR=$home QT_QPA_PLATFORM=xcb LIBGL_ALWAYS_SOFTWARE=1
obs=$XDG_CONFIG_HOME/obs-studio
mkdir -p "$obs/plugins/dummytuber/bin/64bit" "$obs/plugins/dummytuber/data"
cp dist/dummytuber.so "$obs/plugins/dummytuber/bin/64bit/"
printf '[General]\nFirstRun=true\nLastVersion=503316482\nEnableAutoUpdates=false\n' > "$obs/global.ini"
status=0
timeout 90 xvfb-run -a dbus-run-session -- bash -c '
	obs --multi --disable-updater > "$HOME/log" 2>&1 & p=$!
	for _ in $(seq 60); do grep -q "Startup complete" "$HOME/log" && break; sleep 1; done
	sleep 3; kill -INT $p; wait $p' || status=$?
grep -E "^info: OBS|dummytuber|leaks|[Ff]ailed" "$home/log" || true
if [ $status != 0 ] || ! grep -q "info:     dummytuber.so" "$home/log"; then
	tail -40 "$home/log"
	echo "OBS didn't load the plugin and close cleanly (exit code $status)"
	exit 1
fi
echo "OBS loads the plugin"
