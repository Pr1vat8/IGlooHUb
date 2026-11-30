@echo off
title Deploy IGlooHUb 24/7 to Cloudflare Workers
set NPM_CONFIG_CACHE=D:\DevTools\gemini\npm-cache
set NPM_CONFIG_PREFIX=D:\DevTools\gemini\npm-global
set TEMP=D:\DevTools\gemini\tmp
set TMP=D:\DevTools\gemini\tmp
set XDG_CONFIG_HOME=D:\DevTools\gemini\xdg-config
set APPDATA=D:\DevTools\gemini\xdg-config
set LOCALAPPDATA=D:\DevTools\gemini\xdg-config
set USERPROFILE=D:\DevTools\gemini
set WRANGLER_LOG_PATH=D:\DevTools\gemini\wrangler-logs

cd /d "%~dp0vct-broadcast-cloud"
echo ============================================================================
echo Step 1: Authenticating with your Cloudflare Account (opens browser)...
echo ============================================================================
call npx --yes wrangler login

echo.
echo ============================================================================
echo Step 2: Deploying IGlooHUb 24/7 to Cloudflare Workers + Durable Objects...
echo ============================================================================
call npx --yes wrangler deploy
pause
