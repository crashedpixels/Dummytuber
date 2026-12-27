#!/bin/sh
cd "$(dirname "$0")" || exit 1
echo "Starting DummyTuber (Ctrl+C to stop)"
python3 editor_server.py
