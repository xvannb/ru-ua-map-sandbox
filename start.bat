@echo off
chcp 65001 >nul
title 俄乌冲突历史态势地图沙盘 (ru-ua-map-sandbox)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 (
  echo.
  echo [启动失败] 请查看上方报错信息，按任意键关闭窗口。
  pause >nul
)
