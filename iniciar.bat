@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js no esta instalado. Descargalo en https://nodejs.org ^(version LTS^) e intenta de nuevo.
  pause
  exit /b
)
start "" http://localhost:8080
node server.js
pause
