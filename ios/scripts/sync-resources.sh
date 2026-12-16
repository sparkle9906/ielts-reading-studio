#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
WEB_DIR="$ROOT_DIR/web"
RES_DIR="$ROOT_DIR/ios/Resources"

mkdir -p "$RES_DIR/audio/uk" "$RES_DIR/audio/us"

rm -f "$RES_DIR/passages.json" "$RES_DIR/attempts.json"
cp "$WEB_DIR/src/data/audio-manifest.json" "$RES_DIR/audio-manifest.json"

rsync -a --delete "$WEB_DIR/public/audio/uk/" "$RES_DIR/audio/uk/"
rsync -a --delete "$WEB_DIR/public/audio/us/" "$RES_DIR/audio/us/"

echo "Synced audio-manifest.json and $(ls "$RES_DIR/audio/uk" | wc -l | tr -d ' ')x2 MP3 files."
