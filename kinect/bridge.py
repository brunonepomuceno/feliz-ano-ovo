#!/usr/bin/env python3
"""
Ponte Kinect (somente Depth / Stream 80) -> WebSocket -> Servidor Node.js
Usa libfreenect_sync via ctypes (sem depender de bindings compilados para a versao exata do Python)
e possui auto-reconexao caso o hub USB oscile.
"""

import asyncio
import ctypes
import json
import os
import time
import websockets

WS_URL = os.environ.get("WS_URL", "ws://localhost:3000")
LIB_PATHS = [
    "/opt/homebrew/lib/libfreenect_sync.dylib",
    "/usr/local/lib/libfreenect_sync.dylib",
]

# Dimensoes nativas do Kinect v1 Depth (640x480) e grade reduzida (32x24)
RAW_W = 640
RAW_H = 480
GRID_W = 32
GRID_H = 24
STEP_X = RAW_W // GRID_W
STEP_Y = RAW_H // GRID_H

# Faixa de distancia util (valores 11-bit: ~380 = ~0.4m, ~1020 = ~3.5m, 2047 = invalido)
MIN_DEPTH = 380
MAX_DEPTH = 1020


def load_freenect():
    for path in LIB_PATHS:
        if os.path.exists(path):
            lib = ctypes.CDLL(path)
            lib.freenect_sync_get_depth.argtypes = [
                ctypes.POINTER(ctypes.c_void_p),
                ctypes.POINTER(ctypes.c_uint32),
                ctypes.c_int,
                ctypes.c_int,
            ]
            lib.freenect_sync_get_depth.restype = ctypes.c_int
            lib.freenect_sync_stop.argtypes = []
            lib.freenect_sync_stop.restype = None
            return lib
    raise FileNotFoundError("libfreenect_sync.dylib nao encontrada em /opt/homebrew/lib ou /usr/local/lib")


def read_depth_grid(lib):
    depth_ptr = ctypes.c_void_p()
    ts = ctypes.c_uint32()
    # fmt=0 => FREENECT_DEPTH_11BIT
    ret = lib.freenect_sync_get_depth(ctypes.byref(depth_ptr), ctypes.byref(ts), 0, 0)
    if ret != 0 or not depth_ptr.value:
        return None

    buf = (ctypes.c_uint16 * (RAW_W * RAW_H)).from_address(depth_ptr.value)
    grid = []
    sum_x = 0.0
    sum_y = 0.0
    active_count = 0

    for gy in range(GRID_H):
        ry = gy * STEP_Y + STEP_Y // 2
        row_offset = ry * RAW_W
        for gx in range(GRID_W):
            # Espelha horizontalmente para combinar com a projecao
            rx = (GRID_W - 1 - gx) * STEP_X + STEP_X // 2
            d = buf[row_offset + rx]
            if MIN_DEPTH <= d <= MAX_DEPTH:
                # Mais perto = valor maior (0..1)
                val = 1.0 - (d - MIN_DEPTH) / (MAX_DEPTH - MIN_DEPTH)
                val = round(max(0.0, min(1.0, val)), 2)
            else:
                val = 0.0
            grid.append(val)
            if val > 0.2:
                sum_x += gx / GRID_W
                sum_y += gy / GRID_H
                active_count += 1

    center = {
        "x": round(sum_x / active_count, 3) if active_count > 2 else 0.5,
        "y": round(sum_y / active_count, 3) if active_count > 2 else 0.5,
        "energy": round(min(1.0, active_count / 140.0), 3),
    }
    return {
        "type": "kinect_frame",
        "source": "kinect",
        "cols": GRID_W,
        "rows": GRID_H,
        "grid": grid,
        "center": center,
        "active": active_count,
    }


async def run_bridge():
    lib = load_freenect()
    print(f"[Kinect] Biblioteca carregada. Conectando em {WS_URL}...")

    while True:
        try:
            async with websockets.connect(WS_URL, ping_interval=20, ping_timeout=20) as ws:
                print("[Kinect] Conectado ao servidor WebSocket!")
                fail_streak = 0
                frame_count = 0
                while True:
                    payload = await asyncio.to_thread(read_depth_grid, lib)
                    if payload is None:
                        fail_streak += 1
                        if fail_streak >= 10:
                            print("[Kinect] Perda de sinal USB — reiniciando stream...")
                            await asyncio.to_thread(lib.freenect_sync_stop)
                            fail_streak = 0
                            await asyncio.sleep(1.5)
                        else:
                            await asyncio.sleep(0.05)
                        continue

                    fail_streak = 0
                    frame_count += 1
                    if frame_count % 48 == 0:
                        print(f"[Kinect] OK | pontos ativos: {payload['active']}/{GRID_W * GRID_H} | centro: ({payload['center']['x']}, {payload['center']['y']})")
                    await ws.send(json.dumps(payload))
                    await asyncio.sleep(1 / 24)
        except Exception as exc:
            print(f"[Kinect] Erro/Desconexao ({exc}). Tentando novamente em 2s...")
            try:
                await asyncio.to_thread(lib.freenect_sync_stop)
            except Exception:
                pass
            await asyncio.sleep(2.0)


if __name__ == "__main__":
    try:
        asyncio.run(run_bridge())
    except KeyboardInterrupt:
        print("\n[Kinect] Encerrado.")
