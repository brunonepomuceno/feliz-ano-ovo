#!/usr/bin/env bash
set -u

echo "[stop.sh] Encerrando servidores e pontes..."
pkill -f "start.sh" 2>/dev/null || true
pkill -f "npm run dev" 2>/dev/null || true
pkill -f "node --watch server/index.js" 2>/dev/null || true
pkill -f "server/index.js" 2>/dev/null || true
pkill -f "kinect/bridge.py" 2>/dev/null || true
pkill -f "uno_ws_bridge.py" 2>/dev/null || true

LISTEN_PIDS=$(lsof -nP -iTCP:3000 -sTCP:LISTEN -t 2>/dev/null || true)
if [ -n "$LISTEN_PIDS" ]; then
  kill $LISTEN_PIDS 2>/dev/null || true
fi

sleep 0.5

# Force-kill se algum processo ainda estiver segurando a porta 3000
LISTEN_PIDS=$(lsof -nP -iTCP:3000 -sTCP:LISTEN -t 2>/dev/null || true)
if [ -n "$LISTEN_PIDS" ]; then
  kill -9 $LISTEN_PIDS 2>/dev/null || true
  sleep 0.2
fi

echo "[stop.sh] Todos os processos encerrados (porta 3000 livre)."
