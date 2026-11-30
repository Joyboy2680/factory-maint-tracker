@echo off
cd /d "%~dp0"
title Daily Check Machine Server - Maint
echo ========================================
echo   Machine Maintenance Tracker Server
echo ========================================
echo.

REM 1. Check if Node.js is installed
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] ยังไม่ได้ติดตั้ง Node.js ในเครื่องคอมพิวเตอร์!
    echo กรุณาดาวน์โหลดและติดตั้ง Node.js (แนะนำ v20 หรือ v22 LTS) จาก https://nodejs.org
    echo เมื่อติดตั้งเสร็จแล้ว ให้เปิดไฟล์ start.bat นี้ใหม่อีกครั้ง
    echo.
    pause
    exit /b 1
)

REM 2. Check if node_modules exists, install automatically if missing
if not exist "node_modules" (
    echo [INFO] เริ่มต้นติดตั้ง Library สำหรับการใช้งานครั้งแรก...
    call npm install --omit=dev
    if %errorlevel% neq 0 (
        echo [ERROR] ติดตั้ง Library ไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต
        pause
        exit /b 1
    )
    echo [INFO] ติดตั้ง Library เรียบร้อยแล้ว
    echo.
)

echo Starting server...
echo กำลังเปิดเว็บเบราว์เซอร์ที่ http://localhost:3000 ...

REM Wait 3 seconds for server to boot, then open browser
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000"

node --max-old-space-size=8192 server.js

echo.
echo [!] Server stopped.
pause
