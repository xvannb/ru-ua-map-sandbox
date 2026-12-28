@echo off
setlocal
title ru-ua-map-sandbox Local Launcher
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
set EXITCODE=%ERRORLEVEL%
if not "%EXITCODE%"=="0" (
  echo.
  echo [ERROR] Launcher exited with code %EXITCODE%.
  pause
)
exit /b %EXITCODE%
