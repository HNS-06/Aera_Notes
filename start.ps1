# AeraNotes — Windows Startup Script
# Usage: .\start.ps1 [--no-preview]
# Requires: Python 3 (via `py` launcher) and Node.js

$ROOT = Split-Path -Parent $MyInvocation.MyCommand.Path
$PREVIEW_FLAG = ""
if ($args[0] -eq "--no-preview") { $PREVIEW_FLAG = "--no-preview" }

Write-Host ""
Write-Host "╔══════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║          ✋ AeraNotes v1.0           ║" -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

# ── Check Python ──────────────────────────────────────────────────────────────
try {
    $pyVer = & py --version 2>&1
    Write-Host "✅ Python found: $pyVer" -ForegroundColor Green
} catch {
    Write-Host "❌ Python not found! Install Python 3 from https://python.org" -ForegroundColor Red
    exit 1
}

# ── Install Python dependencies if needed ─────────────────────────────────────
Write-Host ""
Write-Host "▶  Checking Python dependencies..." -ForegroundColor Yellow
Set-Location "$ROOT\gesture-engine"

$mediapipeCheck = & py -c "import mediapipe" 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "   Installing Python dependencies (this may take a minute)..." -ForegroundColor Yellow
    & py -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) {
        Write-Host "❌ Failed to install Python dependencies!" -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "   Python dependencies OK ✓" -ForegroundColor Green
}

# ── Install npm dependencies if needed ───────────────────────────────────────
Write-Host ""
Write-Host "▶  Checking Node.js dependencies..." -ForegroundColor Yellow
Set-Location "$ROOT\desktop-app"

if (-not (Test-Path "node_modules")) {
    Write-Host "   Installing npm dependencies..." -ForegroundColor Yellow
    & npm install
    if ($LASTEXITCODE -ne 0) {
        Write-Host "❌ Failed to install npm dependencies!" -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "   Node.js dependencies OK ✓" -ForegroundColor Green
}

# ── Start Gesture Engine in a new window ─────────────────────────────────────
Write-Host ""
Write-Host "▶  Starting gesture engine..." -ForegroundColor Yellow
$gestureArgs = "gesture_engine.py"
if ($PREVIEW_FLAG) { $gestureArgs += " $PREVIEW_FLAG" }

$gestureProcess = Start-Process -FilePath "py" `
    -ArgumentList $gestureArgs `
    -WorkingDirectory "$ROOT\gesture-engine" `
    -PassThru `
    -WindowStyle Normal

Write-Host "   Gesture engine PID: $($gestureProcess.Id)" -ForegroundColor Green

# Give the WebSocket server a moment to start
Write-Host "   Waiting for gesture engine to initialize..." -ForegroundColor DarkGray
Start-Sleep -Seconds 3

# ── Start Electron Overlay ────────────────────────────────────────────────────
Write-Host ""
Write-Host "▶  Starting Electron overlay..." -ForegroundColor Yellow

$electronProcess = Start-Process -FilePath "npm" `
    -ArgumentList "start" `
    -WorkingDirectory "$ROOT\desktop-app" `
    -PassThru `
    -WindowStyle Normal

Write-Host "   Electron PID: $($electronProcess.Id)" -ForegroundColor Green

# ── Status ───────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "✅ AeraNotes is running!" -ForegroundColor Green
Write-Host ""
Write-Host "   Shortcuts:" -ForegroundColor Cyan
Write-Host "   Ctrl+Shift+N  →  toggle overlay" -ForegroundColor White
Write-Host "   Ctrl+Shift+I  →  DevTools" -ForegroundColor White
Write-Host "   Q (in camera window)  →  quit gesture engine" -ForegroundColor White
Write-Host ""
Write-Host "Press Enter to stop all services..." -ForegroundColor DarkGray
Read-Host | Out-Null

# ── Cleanup ───────────────────────────────────────────────────────────────────
Write-Host ""
Write-Host "Shutting down AeraNotes..." -ForegroundColor Yellow
try { Stop-Process -Id $gestureProcess.Id -Force -ErrorAction SilentlyContinue } catch {}
try { Stop-Process -Id $electronProcess.Id -Force -ErrorAction SilentlyContinue } catch {}

# Kill any child electron/python processes
Get-Process -Name "python","py","electron" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

Write-Host "✅ Shutdown complete." -ForegroundColor Green
