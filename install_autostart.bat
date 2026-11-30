@echo off
REM ============================================================
REM  Register the server to start automatically at logon,
REM  with the auto-restart watchdog.
REM
REM  Run this ONCE on the PC that hosts the server. No admin
REM  rights needed: the task runs as the logged-in user, which is
REM  what we want anyway - the shop-floor PC stays logged in.
REM
REM  The task launches wscript.exe + run_hidden.vbs (NOT powershell
REM  directly), because a powershell action still owns a console and
REM  an empty CMD window once ended up on the desktop after a reboot.
REM  Someone closed it and that killed the watchdog and the server.
REM  It also repeats every 10 minutes, so a watchdog that gets killed
REM  comes back by itself. See install_task.ps1 for the details.
REM
REM  Undo with uninstall_autostart.bat.
REM  Thai notes: docs/auto-restart.md
REM ============================================================
cd /d "%~dp0"
echo Registering scheduled task "MaintTracker" ...

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_task.ps1" -Name "MaintTracker" -Script "watchdog.ps1"

if errorlevel 1 (
    echo.
    echo [X] Could not register the task. Read the message above.
    pause
    exit /b 1
)

echo Starting it now ...
schtasks /run /tn "MaintTracker" >nul 2>&1

echo.
echo [OK] Done. The server starts by itself at every logon,
echo      restarts on its own if it crashes, and the task re-launches
echo      the watchdog every 10 minutes if anything kills it.
echo.
echo      Check it   : server_status.bat
echo      Start now  : schtasks /run   /tn "MaintTracker"
echo      Remove     : uninstall_autostart.bat
echo.
pause
