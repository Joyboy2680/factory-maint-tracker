@echo off
REM ============================================================
REM  Daily Check Machine - server with AUTO-RESTART
REM
REM  Double-click this instead of start.bat to keep the server
REM  alive: if node crashes, watchdog.ps1 starts it again.
REM
REM  Run it on every boot : install_autostart.bat  (once)
REM  Stop it for good     : uninstall_autostart.bat, then close
REM                         this window.
REM
REM  Thai notes: docs/auto-restart.md
REM ============================================================
cd /d "%~dp0"
title Daily Check Machine Server (auto-restart)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0watchdog.ps1"
echo.
echo [!] Watchdog stopped.
pause
