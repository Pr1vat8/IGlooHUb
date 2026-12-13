@echo off
title IglooHub USB Mirror Helper (Auto-ADB Reverse)
set "ADB=D:\Desktop\platform-tools\adb.exe"
if not exist "%ADB%" set "ADB=adb"

echo ============================================================================
echo IglooHub Wired USB Mirror Helper (Slots 1-8 : Ports 19001-19008)
echo Keep this window minimized while mirroring over USB. Plug in any Android
echo phone and its USB tunnel will auto-connect to OBS Studio.
echo ============================================================================

:loop
for /f "skip=1 tokens=1,2" %%A in ('"%ADB%" devices 2^>nul') do (
  if "%%B"=="device" (
    "%ADB%" -s %%A reverse --list 2>nul | findstr /C:"tcp:19001" >nul
    if errorlevel 1 (
      echo [%TIME%] Enabling USB mirror tunnels (19001-19008) for device %%A ...
      for /L %%P in (19001,1,19008) do "%ADB%" -s %%A reverse tcp:%%P tcp:%%P >nul 2>&1
    )
  )
)
timeout /t 3 /nobreak >nul
goto loop
