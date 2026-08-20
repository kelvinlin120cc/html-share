@echo off
setlocal EnableExtensions DisableDelayedExpansion

REM Auto-elevate to admin (UAC) - required for scheduled task registration
net session >nul 2>&1
if %errorLevel% == 0 goto :run

echo Admin rights required, requesting elevation...
powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
exit /b

:run
set "NODE=C:\Program Files\nodejs\node.exe"
set "BASE=D:\Tool\html-share"
set "PY=C:\Users\Kelvinlin\.workbuddy\binaries\python\versions\3.13.12\python.exe"
set "GUARD=%BASE%\scripts\guard.py"
set "PORT=8787"
set "WAIT=0"
set PYTHONUTF8=1

echo ========================================
echo  html-share Start (Server + Guard)
echo ========================================
echo.

cd /d "%BASE%"

REM 1) Check if server is already running
powershell -NoProfile -Command "$c=New-Object Net.Sockets.TcpClient; try{$c.Connect('127.0.0.1',%PORT%);$c.Close();exit 0}catch{exit 1}"
if %errorLevel% == 0 goto :already

echo [1/2] Starting html-share server...
if not exist "%NODE%" (
    echo       ERROR: node not found: %NODE%
    goto :guard
)
start "" /min cmd /c ""%NODE%" server.js ^>^> "%BASE%\data\server.out.log" 2^>^&1"
echo       Launch issued, waiting for port %PORT% to become ready...
goto :wait

:already
echo [1/2] Server already running (port %PORT% occupied), skip start.
goto :guard

:wait
powershell -NoProfile -Command "$c=New-Object Net.Sockets.TcpClient; try{$c.Connect('127.0.0.1',%PORT%);$c.Close();exit 0}catch{exit 1}"
if %errorLevel% == 0 goto :up
set /a WAIT+=1
if %WAIT% lss 30 (
    timeout /t 1 >nul
    goto :wait
)
echo       (Timeout waiting for port. Check %BASE%\data\server.out.log)
goto :guard

:up
echo       Server ready (port %PORT%).

:guard
echo [2/2] Starting auto-restart guard...
"%PY%" "%GUARD%" start --human

echo.
echo Done. Press any key to exit...
pause >nul
