@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8000
set TZ=Asia/Bangkok

echo ==========================================================
echo  Starting Smart Factory Maintenance Tracker (v2.0 Standalone)
echo  Stack: FastAPI (Python 3.12) + SQLite WAL + React (Vite)
echo  Web UI: http://localhost:8000
echo  API Docs: http://localhost:8000/docs
echo ==========================================================

if not exist "frontend\dist" (
    echo [INFO] Building frontend assets...
    cd frontend
    call npm install
    call npm run build
    cd ..
)

python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
pause
