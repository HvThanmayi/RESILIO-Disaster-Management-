$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "===============================================" -ForegroundColor Cyan
Write-Host "   RESILIO - Predictive Flood Resilience       " -ForegroundColor Cyan
Write-Host "===============================================" -ForegroundColor Cyan

# 1. Ensure Docker Desktop is running
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[1/4] Starting Docker Desktop..." -ForegroundColor Yellow
    $dockerPaths = @(
        "C:\Program Files\Docker\Docker\Docker Desktop.exe",
        "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe"
    )
    $dockerExe = $dockerPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $dockerExe) {
        Write-Host "ERROR: Docker Desktop executable not found. Please install or start Docker Desktop manually." -ForegroundColor Red
        exit 1
    }
    Start-Process $dockerExe

    $ready = $false
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 2
        docker info *> $null
        if ($LASTEXITCODE -eq 0) {
            $ready = $true
            break
        }
    }
    if (-not $ready) {
        Write-Host "ERROR: Timed out waiting for Docker Desktop engine." -ForegroundColor Red
        exit 1
    }
}
Write-Host "[1/4] Docker Desktop is running." -ForegroundColor Green

# 2. Stop any stray local dev servers holding ports 8000 or 5173
Write-Host "[2/4] Checking for stray local processes on ports 8000 and 5173..." -ForegroundColor Yellow
foreach ($port in @(8000, 5173)) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    foreach ($conn in $conns) {
        $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
        if ($proc -and ($proc.ProcessName -like "python*" -or $proc.ProcessName -like "node*")) {
            Write-Host "      Stopping local $($proc.ProcessName) (PID $($proc.Id)) on port $port..." -ForegroundColor DarkYellow
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
    }
}

# 3. Build and start full stack via Docker Compose
Write-Host "[3/4] Building and starting PostGIS, FastAPI backend, and Vite frontend..." -ForegroundColor Yellow
docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: docker compose up failed." -ForegroundColor Red
    exit 1
}

# 4. Poll backend /health and frontend :5173 until HTTP 200
Write-Host "[4/4] Waiting for RESILIO services to become ready..." -ForegroundColor Yellow
$backendUp = $false
$frontendUp = $false
for ($i = 0; $i -lt 45; $i++) {
    if (-not $backendUp) {
        try {
            $r1 = Invoke-WebRequest -Uri "http://localhost:8000/health" -UseBasicParsing -TimeoutSec 3
            if ($r1.StatusCode -eq 200) { $backendUp = $true }
        } catch {}
    }
    if (-not $frontendUp) {
        try {
            $r2 = Invoke-WebRequest -Uri "http://localhost:5173" -UseBasicParsing -TimeoutSec 3
            if ($r2.StatusCode -eq 200) { $frontendUp = $true }
        } catch {}
    }
    if ($backendUp -and $frontendUp) { break }
    Start-Sleep -Seconds 2
}

if ($backendUp -and $frontendUp) {
    Write-Host "RESILIO is live! Opening http://localhost:5173 ..." -ForegroundColor Green
    Start-Process "http://localhost:5173"
} else {
    Write-Host "WARNING: Services started, but health check timed out (Backend=$backendUp, Frontend=$frontendUp)." -ForegroundColor Yellow
    Write-Host "Check logs with: docker compose logs -f" -ForegroundColor Yellow
}
