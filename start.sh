#!/usr/bin/env bash
cd "$(dirname "$0")"
export TZ="${TZ:-Asia/Bangkok}"
export PORT="${PORT:-8000}"

echo "=========================================================="
echo " Starting Smart Factory Maintenance Tracker (v2.0 Standalone)"
echo " Stack: FastAPI (Python 3.12) + SQLite WAL + React (Vite)"
echo " Port: $PORT | Timezone: $TZ"
echo " Web UI: http://localhost:$PORT"
echo " API Docs: http://localhost:$PORT/docs"
echo "=========================================================="

if [ ! -d "frontend/dist" ]; then
    echo "[INFO] Building frontend assets..."
    (cd frontend && npm install && npm run build)
fi

exec uvicorn backend.main:app --host 0.0.0.0 --port "$PORT"
