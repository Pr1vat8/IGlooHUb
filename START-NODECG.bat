@echo off
setlocal EnableExtensions

set "HOST_DIR=%~dp0nodecg"
set "DASHBOARD_URL=http://127.0.0.1:9090/dashboard/"
set "NODECG_CLI=%HOST_DIR%\node_modules\nodecg\cli.mjs"

if not exist "%NODECG_CLI%" (
  echo NodeCG was not found in "%HOST_DIR%".
  echo Install NodeCG in that folder, then run this launcher again.
  pause
  exit /b 1
)

where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js is not available on PATH. Install Node.js, then try again.
  pause
  exit /b 1
)

call :check_dashboard
if not errorlevel 1 goto ready

call :port_in_use
if not errorlevel 1 (
  call :wait_for_dashboard 8
  if not errorlevel 1 goto ready
  echo Port 9090 is already occupied, but the dashboard did not respond.
  echo Check the existing server window before starting another NodeCG copy.
  pause
  exit /b 1
)

echo Starting NodeCG for the VCT Team Showcase...
start "NodeCG Server" /D "%HOST_DIR%" "%ComSpec%" /k "node_modules\.bin\nodecg.cmd start"

call :wait_for_dashboard 90
if not errorlevel 1 goto ready

echo.
echo NodeCG did not become ready within 90 seconds.
echo Read the error in the "NodeCG Server" window, then try again.
pause
exit /b 1

:ready
echo NodeCG is ready at %DASHBOARD_URL%
start "" "%DASHBOARD_URL%"
exit /b 0

:check_dashboard
if not exist "%SystemRoot%\System32\curl.exe" goto powershell_check
"%SystemRoot%\System32\curl.exe" --silent --fail --max-time 1 --output NUL "%DASHBOARD_URL%" >nul 2>&1
exit /b %errorlevel%

:port_in_use
netstat -ano -p tcp | findstr /C:":9090" | findstr /C:"LISTENING" >nul
exit /b %errorlevel%

:powershell_check
powershell -NoProfile -Command "try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:9090/dashboard/' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){ exit 0 } } catch {}; exit 1"
exit /b %errorlevel%

:wait_for_dashboard
powershell -NoProfile -Command "$limit=[int]'%~1'; $watch=[Diagnostics.Stopwatch]::StartNew(); while($watch.Elapsed.TotalSeconds -lt $limit){ try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:9090/dashboard/' -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){ exit 0 } } catch {}; Start-Sleep -Milliseconds 250 }; exit 1"
exit /b %errorlevel%
