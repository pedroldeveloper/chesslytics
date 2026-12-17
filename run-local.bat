@echo off
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo Python 3 nao foi encontrado. Instale o Python para executar o servidor local.
  pause
  exit /b 1
)
where powershell >nul 2>nul
if errorlevel 1 (
  echo Windows PowerShell nao foi encontrado. Ele e necessario para preparar o Stockfish local.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-engine.ps1"
if errorlevel 1 (
  echo.
  echo Nao foi possivel preparar o Stockfish. Corrija a conexao e execute novamente.
  pause
  exit /b 1
)
start "ChessLytics Server" /min cmd /k python local_server.py
timeout /t 2 >nul
start "" http://127.0.0.1:8000
