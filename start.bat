@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PORT=3000
set TZ=Asia/Bangkok

echo ==========================================================
echo  Starting Machine Maintenance Tracker (ระบบต้นฉบับแท้)
echo  Node.js + Express + SQLite Database
echo  http://localhost:3000
echo ==========================================================

if not exist "node_modules" (
    echo [INFO] First time setup: Installing dependencies...
    call npm install --omit=dev
)

start "" http://localhost:3000
node --max-old-space-size=8192 server.js
pause
