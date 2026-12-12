#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

npm ci --prefix frontend
npm run build --prefix frontend
python3 -m pip install -e .
exec python3 -m ytdlpx.app "$@"
