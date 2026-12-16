#!/bin/zsh
set -euo pipefail

if [[ $# -lt 1 || -z "${1:-}" ]]; then
  echo "Usage: $0 <TELEGRAM_BOT_TOKEN>"
  exit 1
fi

TG_TOKEN="$1"
REMOTE="${REMOTE:-sparkle9906@35.194.132.233}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"

ssh -i "$SSH_KEY" -o BatchMode=yes -o IPQoS=throughput "$REMOTE" "bash -s" <<EOF
set -euo pipefail
ENV_FILE="/opt/ielts-sync/.env"
sudo touch "\$ENV_FILE"
if sudo grep -q '^TG_BOT_TOKEN=' "\$ENV_FILE"; then
  sudo sed -i "s|^TG_BOT_TOKEN=.*|TG_BOT_TOKEN=${TG_TOKEN}|" "\$ENV_FILE"
else
  echo "TG_BOT_TOKEN=${TG_TOKEN}" | sudo tee -a "\$ENV_FILE" >/dev/null
fi
sudo chmod 600 "\$ENV_FILE"
sudo systemctl restart ielts-sync
sleep 1
curl -sS http://127.0.0.1:8787/api/health
echo ""
EOF
