@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-resilio.ps1"
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo RESILIO launcher exited with error code %ERRORLEVEL%.
    pause
)
