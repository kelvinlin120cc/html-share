@echo off
setlocal EnableExtensions DisableDelayedExpansion

REM Auto-elevate to admin (UAC) - required for killing SYSTEM-owned node process
net session >nul 2>&1
if %errorLevel% == 0 goto :run

echo Admin rights required, requesting elevation...
powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
exit /b

:run
set "PY=C:\Users\Kelvinlin\.workbuddy\binaries\python\versions\3.13.12\python.exe"
set "GUARD=D:\Tool\html-share\scripts\guard.py"
set "BASE=D:\Tool\html-share"
set "PORT=8787"
set "KILLPS=%BASE%\data\_kill_node.ps1"
set PYTHONUTF8=1

echo ========================================
echo  html-share Stop (Server + Guard)
echo ========================================
echo.

cd /d "%BASE%"

REM 1) Stop guard first (so it does not re-spawn node after we kill it)
echo [1/3] Stopping auto-restart guard...
"%PY%" "%GUARD%" stop --human
echo.

REM 2) Write a temp PowerShell script to find and kill node processes running server.js
echo [2/3] Killing html-share server process(es)...

REM Write the kill script to a temp file (avoids quoting issues in for /f)
> "%KILLPS%" echo $ErrorActionPreference = 'SilentlyContinue'
>> "%KILLPS%" echo $procs = Get-WmiObject -Class Win32_Process -Filter "Name = 'node.exe'" ^|
>> "%KILLPS%" echo     Where-Object { $_.CommandLine -like '*server.js*' }
>> "%KILLPS%" echo if ($procs) {
>> "%KILLPS%" echo     foreach ($p in $procs) {
>> "%KILLPS%" echo         Write-Host "       Killing PID $($p.ProcessId)..."
>> "%KILLPS%" echo         taskkill /PID $p.ProcessId /F 2^>^&1 ^| Out-Null
>> "%KILLPS%" echo     }
>> "%KILLPS%" echo } else {
>> "%KILLPS%" echo     Write-Host "       No server.js process found."
>> "%KILLPS%" echo }

REM Execute the kill script
powershell -NoProfile -ExecutionPolicy Bypass -File "%KILLPS%"

REM Clean up temp script
del "%KILLPS%" >nul 2>&1

REM Give the OS a few seconds to release the port
echo       Waiting 5 seconds for port release...
timeout /t 5 >nul

REM 3) Verify the server is down
echo [3/3] Verifying server stopped...
powershell -NoProfile -Command "$c=New-Object Net.Sockets.TcpClient; try{$c.Connect('127.0.0.1',%PORT%);$c.Close();exit 1}catch{exit 0}"
if %errorLevel% == 0 (
    echo       OK. Port %PORT% closed - server stopped.
) else (
    echo       WARNING: Port %PORT% is still occupied.
    echo       Showing current listeners:
    netstat -ano | findstr ":8787.*LISTENING"
)

echo.
echo Done. Press any key to exit...
pause >nul
