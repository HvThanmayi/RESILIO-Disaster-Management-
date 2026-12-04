@echo off
cd /d "%~dp0"
echo Stopping RESILIO Docker containers...
docker compose down
if %ERRORLEVEL% EQU 0 (
    echo RESILIO containers stopped.
) else (
    echo Failed to stop RESILIO containers.
    pause
)
