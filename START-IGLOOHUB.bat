@echo off
title IglooHub Cloud Broadcast Server (Port 9090)
cd /d "%~dp0vct-broadcast-cloud"
set NODE_OPTIONS=--max-old-space-size=256
echo Starting IglooHub Standalone Cloud Broadcast Server on http://127.0.0.1:9090 ...
echo Requires AUTH_SECRET and ADMIN_PASSWORD environment variables on first run.
node --max-old-space-size=256 src/local-server.js
pause
