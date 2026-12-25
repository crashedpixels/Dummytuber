#!/bin/bash
# Builds dist/dummytuber.so. Needs g++, curl and Qt 6's headers (Ubuntu: qt6-base-dev).
#
# It isn't linked to libobs: OBS has that loaded already, and its file name differs between versions and packages. So one
# file works in a normal OBS and in the Flatpak, from version 30 (whose headers are used here) on. For the same reason,
# build releases on an old system: they run with the same or a newer glibc and Qt 6.
set -euo pipefail
cd "$(dirname "$0")"
OBS=30.0.2
headers=build/obs-$OBS
if [ ! -d "$headers" ]; then
	rm -rf build/fetch && mkdir -p build/fetch
	curl -fsSL "https://codeload.github.com/obsproject/obs-studio/tar.gz/refs/tags/$OBS" |
		tar xz -C build/fetch --strip-components=1 --wildcards '*/libobs/*.h' '*/UI/obs-frontend-api/*.h'
	printf '#pragma once\n#define OBS_RELEASE_CANDIDATE 0\n#define OBS_BETA 0\n' > build/fetch/libobs/obsconfig.h
	mv build/fetch "$headers"
fi
qmake=$(command -v qmake6 || command -v qmake-qt6 || command -v qmake)
qt=$("$qmake" -query QT_INSTALL_HEADERS)
libs=$("$qmake" -query QT_INSTALL_LIBS)
mkdir -p dist
g++ -std=c++17 -O2 -Wall -Wextra -fPIC -shared -fvisibility=hidden -pthread \
	-isystem "$headers/libobs" -isystem "$headers/UI/obs-frontend-api" \
	-isystem "$qt" -isystem "$qt/QtCore" -isystem "$qt/QtGui" -isystem "$qt/QtWidgets" \
	plugin.cpp link.cpp avatar_source.cpp panel.cpp -L"$libs" -lQt6Widgets -lQt6Gui -lQt6Core \
	-Wl,-z,lazy -s -o dist/dummytuber.so
echo "Built $(pwd)/dist/dummytuber.so"
