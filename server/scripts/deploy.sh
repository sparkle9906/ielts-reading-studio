#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
REMOTE="${REMOTE:-sparkle9906@35.194.132.233}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"
REMOTE_DIR="/opt/ielts-sync"
TMP_TAR="/tmp/ielts-sync-bundle.tgz"

echo "Packing server/ and shared web/src/core modules..."
tar -C "$ROOT_DIR" --exclude='server/node_modules' --exclude='server/data' -czf "$TMP_TAR" server web/src/core web/src/types

echo "Uploading to $REMOTE..."
scp -i "$SSH_KEY" -o BatchMode=yes -o IPQoS=throughput "$TMP_TAR" "$REMOTE:/tmp/ielts-sync-bundle.tgz"
rm -f "$TMP_TAR"

echo "Deploying and restarting systemd service..."
ssh -i "$SSH_KEY" -o BatchMode=yes -o IPQoS=throughput "$REMOTE" "set -euo pipefail; sudo mkdir -p $REMOTE_DIR && sudo chown -R \$(whoami):\$(whoami) $REMOTE_DIR && tar -xzf /tmp/ielts-sync-bundle.tgz -C $REMOTE_DIR && rm -f /tmp/ielts-sync-bundle.tgz && cd $REMOTE_DIR/server && npm install --omit=dev && sudo systemctl restart ielts-sync caddy && sleep 2 && sudo systemctl status ielts-sync --no-pager -n 10"
