@echo off
setlocal EnableExtensions DisableDelayedExpansion

REM Auto-elevate to admin if not running as admin (UAC)
net session >nul 2>&1
if %errorLevel% == 0 goto :run

echo Admin rights required, requesting elevation...
powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
exit /b

:run
set "PY=C:\Users\Kelvinlin\.workbuddy\binaries\python\versions\3.13.12\python.exe"
set "GUARD=D:\Tool\html-share\scripts\guard.py"
set PYTHONUTF8=1

echo ========================================
echo  html-share Guard Start
echo ========================================
echo.
"%PY%" "%GUARD%" start --human
echo.
echo Press any key to exit...
pause >nul
