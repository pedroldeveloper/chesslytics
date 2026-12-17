#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
./scripts/setup-engine.sh
python3 local_server.py
