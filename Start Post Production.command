#!/bin/bash
# Double-click launcher for Bang On Entertainment — Post-Production Studio
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

echo "Starting Bang On Post-Production Studio..."
npm run db:migrate
npm run db:seed

# Build web UI if dist/ does not exist yet
if [ ! -d "apps/web/dist" ]; then
  npm run build:web
fi

# Start Media Worker in background (prefers APFS venv with OpenCV YuNet face tracking + Whisper Metal)
WORKER_PYTHON="python3"
if [ -x "$HOME/.bangon-postprod-runtime/venv/bin/python3" ]; then
  WORKER_PYTHON="$HOME/.bangon-postprod-runtime/venv/bin/python3"
fi
"$WORKER_PYTHON" services/media-worker/worker.py &
WORKER_PID=$!

cleanup() {
  echo ""
  echo "Stopping Bang On Media Worker (PID $WORKER_PID)..."
  kill "$WORKER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# Open browser after server warms up
(sleep 2 && open "http://127.0.0.1:4000") &

echo "Studio available at http://127.0.0.1:4000 (Ctrl+C to stop)"
npx tsx apps/api/src/server.ts
