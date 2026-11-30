#!/usr/bin/env bash
cd "$(dirname "$0")"
export TZ="${TZ:-Asia/Bangkok}"
export PORT="${PORT:-3000}"

if ! command -v node >/dev/null 2>&1; then
    echo "[ERROR] Node.js is not installed! Please install Node.js 20 or 22 LTS."
    exit 1
fi

if [ ! -d "node_modules" ]; then
    echo "[INFO] First time setup: Installing dependencies..."
    npm install --omit=dev
fi

echo "=========================================================="
echo " Starting Machine Maintenance Tracker (ระบบต้นฉบับแท้)"
echo " Node version: $(node -v)"
echo " Port: $PORT | Timezone: $TZ"
echo " Web UI: http://localhost:$PORT"
echo "=========================================================="
exec node --max-old-space-size=8192 server.js
