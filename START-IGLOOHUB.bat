@echo off
title IGlooHUb Cloud Broadcast Server (Port 9090)
cd /d "%~dp0vct-broadcast-cloud"
set NODE_OPTIONS=--max-old-space-size=256
echo Starting IGlooHUb Standalone Cloud Broadcast Server on http://localhost:9090 ...
echo Login Credentials: Username: admin ^| Password: 12345
node --max-old-space-size=256 src/local-server.js
pause
