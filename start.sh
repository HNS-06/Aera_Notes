#!/usr/bin/env bash
# AeraNotes — Start all services
# Usage: ./start.sh [--no-preview]

set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"

PREVIEW_FLAG=""
if [[ "$1" == "--no-preview" ]]; then
  PREVIEW_FLAG="--no-preview"
fi

echo "╔══════════════════════════════════════╗"
echo "║          ✋ AeraNotes v1.0           ║"
echo "╚══════════════════════════════════════╝"
echo ""

# ── Start gesture engine ──────────────────────────────────────────────────
echo "▶  Starting gesture engine..."
cd "$ROOT/gesture-engine"
if ! python -c "import mediapipe" 2>/dev/null; then
  echo "   Installing Python dependencies..."
  pip install -r requirements.txt -q
fi

python gesture_engine.py $PREVIEW_FLAG &
GESTURE_PID=$!
echo "   Gesture engine PID: $GESTURE_PID"

sleep 2

# ── Start Electron overlay ────────────────────────────────────────────────
echo "▶  Starting Electron overlay..."
cd "$ROOT/desktop-app"
if [ ! -d "node_modules" ]; then
  echo "   Installing npm dependencies..."
  npm install -q
fi

npm start &
ELECTRON_PID=$!
echo "   Electron PID: $ELECTRON_PID"

echo ""
echo "✅ AeraNotes running!"
echo "   Press Ctrl+C to stop all services."
echo ""
echo "   Shortcuts:"
echo "   Ctrl+Shift+N  →  toggle overlay"
echo "   Ctrl+Shift+I  →  DevTools"
echo "   Q (in camera preview)  →  quit gesture engine"

# ── Cleanup on exit ───────────────────────────────────────────────────────
cleanup() {
  echo ""
  echo "Shutting down..."
  kill $GESTURE_PID 2>/dev/null || true
  kill $ELECTRON_PID 2>/dev/null || true
  exit 0
}

trap cleanup SIGINT SIGTERM
wait
