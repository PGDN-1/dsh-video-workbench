@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-h3.ps1"
set RC=%ERRORLEVEL%
echo.
if not "%RC%"=="0" echo [ERROR] Startup failed with code %RC%.
pause
exit /b %RC%
