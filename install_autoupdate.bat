@echo off
REM ============================================================
REM  Turn on auto-update. Run this ONCE, on the SERVER PC only.
REM
REM  Registers the task "MaintAutoUpdate": every 3 minutes
REM  auto_update.ps1 looks for a new update file on the factory
REM  shared drive (folder named in update_share.txt). When the
REM  development PC has sent one (update_send.bat) it brings this
REM  PC up to date and restarts the server if needed.
REM
REM  Before running this the server PC needs (docs/git-update.md):
REM    - Git for Windows and Node installed
REM    - this folder copied WITH its hidden .git folder
REM    - config.local.json copied from the development PC (the key
REM      that opens the update file lives in it)
REM    - update_share.txt, and that shared folder reachable
REM    - install_autostart.bat already run (task MaintTracker)
REM  This script checks all of them and stops if one is missing.
REM
REM  No admin rights needed. Undo with uninstall_autoupdate.bat.
REM ============================================================
cd /d "%~dp0"

where git >nul 2>&1
if errorlevel 1 (
    echo [X] Git is not installed on this PC. Install "Git for Windows" first.
    pause
    exit /b 1
)
where node >nul 2>&1
if errorlevel 1 (
    echo [X] Node is not installed on this PC.
    pause
    exit /b 1
)
if not exist "%~dp0.git" (
    echo [X] This folder has no .git folder. Copy the folder again, hidden folders included.
    pause
    exit /b 1
)
if not exist "%~dp0config.local.json" (
    echo [X] config.local.json is missing. Copy it from the development PC.
    pause
    exit /b 1
)
if not exist "%~dp0update_share.txt" (
    echo [X] update_share.txt is missing. Copy it from the development PC.
    pause
    exit /b 1
)
schtasks /query /tn "MaintTracker" >nul 2>&1
if errorlevel 1 (
    echo [X] The server task "MaintTracker" is not registered. Run install_autostart.bat first.
    pause
    exit /b 1
)
git status --short >nul 2>&1
if errorlevel 1 (
    echo [X] git cannot read this folder. Open PowerShell here, type:  git status
    echo     and do what the message says ^(usually one "safe.directory" command^).
    pause
    exit /b 1
)

set /p SHARE=<"%~dp0update_share.txt"
echo Shared folder for updates:
echo    %SHARE%
if not exist "%SHARE%\" (
    echo.
    echo [X] This PC cannot open that folder. Open it once in File Explorer
    echo     ^(sign in if it asks, tick "remember"^) and run this again.
    pause
    exit /b 1
)
echo [OK] reachable
echo.
echo This PC will now take every update the development PC sends.
echo Only do this on the SERVER PC, never on the development PC.
set /p ANS=Turn on auto-update here? (y/n)
if /i not "%ANS%"=="y" (
    echo Cancelled. Nothing was changed.
    pause
    exit /b 0
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_task.ps1" -Name "MaintAutoUpdate" -Script "auto_update.ps1" -Minutes 3
if errorlevel 1 (
    echo.
    echo [X] Could not register the task. Read the message above.
    pause
    exit /b 1
)
schtasks /run /tn "MaintAutoUpdate" >nul 2>&1

echo.
echo [OK] Auto-update is on. It checks every 3 minutes.
echo.
echo      What it did : auto_update.log  (in this folder; empty until the first update)
echo      Check now   : schtasks /run /tn "MaintAutoUpdate"
echo      Turn off    : uninstall_autoupdate.bat
echo.
pause
