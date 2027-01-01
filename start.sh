#!/usr/bin/env bash
set -u

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

PYTHON_BIN="${PYTHON_BIN:-$ROOT_DIR/.venv/bin/python}"
if [ -z "${SERIAL_PORT:-}" ]; then
  SERIAL_PORT=$(ls /dev/cu.usbmodem* /dev/cu.usbserial* 2>/dev/null | head -n 1 || true)
fi

PIDS=()

cleanup() {
  echo ""
  echo "[start.sh] Encerrando todos os processos..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
  echo "[start.sh] Tudo encerrado."
}

trap cleanup EXIT INT TERM

echo "========================================"
echo "  ECOS DA VIRADA — Iniciando Tudo"
echo "========================================"

# 1. Servidor Node.js (Projecao + Tablets + WebSocket)
npm run dev &
PIDS+=($!)

sleep 1.5

# 2. Ponte Kinect primeiro (pule com --sem-kinect se nao for usar)
if [[ "${1:-}" != "--sem-kinect" ]]; then
  echo "[start.sh] Iniciando ponte Kinect..."
  WS_URL="ws://localhost:3000" "$PYTHON_BIN" kinect/bridge.py &
  PIDS+=($!)
  sleep 3.0
else
  echo "[start.sh] Modo --sem-kinect ativo (usando Webcam)."
fi

# 3. Ponte LEDs (Arduino UNO) — só sobe se a porta USB existir
if [ -n "$SERIAL_PORT" ] && [ -e "$SERIAL_PORT" ]; then
  echo "[start.sh] Arduino detectado em $SERIAL_PORT. Iniciando ponte LED..."
  WS_URL="ws://localhost:3000" SERIAL_PORT="$SERIAL_PORT" "$PYTHON_BIN" arduino/uno_ws_bridge.py &
  PIDS+=($!)
else
  echo "[start.sh] Aviso: Arduino nao encontrado em /dev/cu.usb* (rodando sem LEDs)."
fi

echo "[start.sh] Todos os servicos iniciados. Pressione Ctrl+C para parar tudo."
wait
