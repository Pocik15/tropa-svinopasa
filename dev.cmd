@echo off
rem Запуск игры в режиме разработки: http://localhost:5173
set PATH=%~dp0tools\node\node-v22.14.0-win-x64;%PATH%
cd /d "%~dp0"
start "" http://localhost:5173
call tools\node\node-v22.14.0-win-x64\npm.cmd run dev
