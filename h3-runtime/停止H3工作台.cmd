@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-h3.ps1"
echo.
pause
exit /b %ERRORLEVEL%
