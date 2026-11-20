@echo off
chcp 65001 >nul 2>&1
setlocal
cd /d "%~dp0"
title Defense Protocol - LAN Server

echo.
echo   ==========================================
echo       DEFENSE PROTOCOL  -  LAN Server
echo   ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 goto NONODE

echo   Starting server, the browser will open...
echo   Close this window to stop the server.
echo.

start "" "http://localhost:8080"
node "%~dp0server.js" --port 8080 --max 4

echo.
echo   Server stopped.
pause
exit /b 0

:NONODE
echo   [!] Node.js not found in PATH.
echo.
echo   Online multiplayer does NOT need Node.js:
echo     just open index.html and pick "Online".
echo   LAN mode needs Node.js: https://nodejs.org
echo.
pause
exit /b 1
