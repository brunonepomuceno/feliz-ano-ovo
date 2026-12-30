#!/usr/bin/env python3
"""
Ponte Kinect -> WebSocket -> Servidor Node.js
- Por padrao le apenas Depth (Stream 70/80) para economizar banda USB.
- Quando "Kinect Real" (> 0%) e ativado no painel /vj, passa a enviar tambem
  a imagem RGB real (120x90 RGBA) com recorte opcional de fundo via profundidade.
"""

import asyncio
import base64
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

RAW_W = 640
RAW_H = 480
GRID_W = 32
GRID_H = 24
STEP_X = RAW_W // GRID_W
STEP_Y = RAW_H // GRID_H

RGB_W = 120
RGB_H = 90
RGB_STEP_X = RAW_W // RGB_W
RGB_STEP_Y = RAW_H // RGB_H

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
            lib.freenect_sync_get_video.argtypes = [
                ctypes.POINTER(ctypes.c_void_p),
                ctypes.POINTER(ctypes.c_uint32),
                ctypes.c_int,
                ctypes.c_int,
            ]
            lib.freenect_sync_get_video.restype = ctypes.c_int
            lib.freenect_sync_set_tilt_degs.argtypes = [ctypes.c_int, ctypes.c_int]
            lib.freenect_sync_set_tilt_degs.restype = ctypes.c_int
            lib.freenect_sync_stop.argtypes = []
            lib.freenect_sync_stop.restype = None
            return lib
    raise FileNotFoundError("libfreenect_sync.dylib nao encontrada em /opt/homebrew/lib ou /usr/local/lib")


def read_kinect(lib, want_rgb=False, cutout=True):
    depth_ptr = ctypes.c_void_p()
    ts = ctypes.c_uint32()
    # fmt=0 => FREENECT_DEPTH_11BIT
    ret = lib.freenect_sync_get_depth(ctypes.byref(depth_ptr), ctypes.byref(ts), 0, 0)
    if ret != 0 or not depth_ptr.value:
        return None, None

    depth_buf = (ctypes.c_uint16 * (RAW_W * RAW_H)).from_address(depth_ptr.value)
    grid = []
    sum_x = 0.0
    sum_y = 0.0
    active_count = 0

    for gy in range(GRID_H):
        ry = gy * STEP_Y + STEP_Y // 2
        row_offset = ry * RAW_W
        for gx in range(GRID_W):
            rx = (GRID_W - 1 - gx) * STEP_X + STEP_X // 2
            d = depth_buf[row_offset + rx]
            if MIN_DEPTH <= d <= MAX_DEPTH:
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
    depth_payload = {
        "type": "kinect_frame",
        "source": "kinect",
        "cols": GRID_W,
        "rows": GRID_H,
        "grid": grid,
        "center": center,
        "active": active_count,
    }

    rgb_payload = None
    if want_rgb:
        video_ptr = ctypes.c_void_p()
        v_ts = ctypes.c_uint32()
        # fmt=0 => FREENECT_VIDEO_RGB (640x480x3)
        v_ret = lib.freenect_sync_get_video(ctypes.byref(video_ptr), ctypes.byref(v_ts), 0, 0)
        rgba = bytearray(RGB_W * RGB_H * 4)
        out_idx = 0

        if v_ret == 0 and video_ptr.value:
            rgb_buf = (ctypes.c_uint8 * (RAW_W * RAW_H * 3)).from_address(video_ptr.value)
            for gy in range(RGB_H):
                ry = gy * RGB_STEP_Y + RGB_STEP_Y // 2
                row_px = ry * RAW_W
                for gx in range(RGB_W):
                    rx = (RGB_W - 1 - gx) * RGB_STEP_X + RGB_STEP_X // 2
                    px = (row_px + rx) * 3
                    rgba[out_idx] = rgb_buf[px]
                    rgba[out_idx + 1] = rgb_buf[px + 1]
                    rgba[out_idx + 2] = rgb_buf[px + 2]
                    if cutout:
                        d = depth_buf[row_px + rx]
                        rgba[out_idx + 3] = 255 if (MIN_DEPTH <= d <= MAX_DEPTH) else 0
                    else:
                        rgba[out_idx + 3] = 255
                    out_idx += 4
            cam_mode = "rgb"
        else:
            # Fallback: se o stream RGB (Stream 70) falhar no USB-C do Mac, gera imagem da camera Depth
            for gy in range(RGB_H):
                ry = gy * RGB_STEP_Y + RGB_STEP_Y // 2
                row_px = ry * RAW_W
                for gx in range(RGB_W):
                    rx = (RGB_W - 1 - gx) * RGB_STEP_X + RGB_STEP_X // 2
                    d = depth_buf[row_px + rx]
                    if MIN_DEPTH <= d <= MAX_DEPTH:
                        v = int(255 * (1.0 - (d - MIN_DEPTH) / (MAX_DEPTH - MIN_DEPTH)))
                        rgba[out_idx] = v
                        rgba[out_idx + 1] = min(255, int(v * 1.15))
                        rgba[out_idx + 2] = 255
                        rgba[out_idx + 3] = 255
                    else:
                        rgba[out_idx] = 0
                        rgba[out_idx + 1] = 0
                        rgba[out_idx + 2] = 0
                        rgba[out_idx + 3] = 0 if cutout else 255
                    out_idx += 4
            cam_mode = "depth_cam"

        rgb_payload = {
            "type": "kinect_video",
            "mode": cam_mode,
            "w": RGB_W,
            "h": RGB_H,
            "rgba": base64.b64encode(bytes(rgba)).decode("ascii"),
        }

    return depth_payload, rgb_payload


async def run_bridge():
    lib = load_freenect()
    print(f"[Kinect] Biblioteca carregada. Conectando em {WS_URL}...")

    remote_state = {"kinectBlend": 0.0, "kinectCutout": True, "kinectAutoTilt": True}
    tilt_state = {"angle": 0, "last_move": 0.0, "reset_requested": False, "manual_target": None}

    async def listen_state(ws):
        async for raw in ws:
            try:
                msg = json.loads(raw)
                t = msg.get("type")
                if t == "state":
                    st = msg.get("state", {})
                    remote_state["kinectBlend"] = float(st.get("kinectBlend", 0.0))
                    remote_state["kinectCutout"] = bool(st.get("kinectCutout", True))
                    remote_state["kinectAutoTilt"] = bool(st.get("kinectAutoTilt", True))
                elif t == "kinect_reset_tilt":
                    tilt_state["reset_requested"] = True
                elif t == "kinect_set_tilt":
                    angle = max(-25, min(25, int(round(float(msg.get("angle", 0))))))
                    tilt_state["manual_target"] = angle
            except Exception:
                pass

    while True:
        listener_task = None
        try:
            async with websockets.connect(WS_URL, ping_interval=20, ping_timeout=20) as ws:
                print("[Kinect] Conectado ao servidor WebSocket!")
                listener_task = asyncio.create_task(listen_state(ws))
                fail_streak = 0
                frame_count = 0

                while True:
                    # Aguarda 30 frames de Depth antes de abrir a camera RGB do Kinect
                    want_rgb = (
                        remote_state["kinectBlend"] > 0.02
                        and frame_count > 30
                        and (frame_count % 2 == 0)
                    )
                    cutout = remote_state["kinectCutout"]

                    depth_payload, rgb_payload = await asyncio.to_thread(
                        read_kinect, lib, want_rgb, cutout
                    )
                    if depth_payload is None:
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
                        rgb_status = "RGB+Depth" if remote_state["kinectBlend"] > 0.02 else "Depth"
                        print(f"[Kinect] OK ({rgb_status}) | pontos: {depth_payload['active']}/{GRID_W * GRID_H}")

                    await ws.send(json.dumps(depth_payload))
                    if rgb_payload is not None:
                        await ws.send(json.dumps(rgb_payload))

                    # Controle suave do motor vertical (tilt) para seguir a pessoa
                    now_t = time.monotonic()
                    if tilt_state["reset_requested"]:
                        tilt_state["reset_requested"] = False
                        tilt_state["manual_target"] = None
                        tilt_state["angle"] = 0
                        tilt_state["last_move"] = now_t
                        await asyncio.to_thread(lib.freenect_sync_set_tilt_degs, 0, 0)
                        await ws.send(json.dumps({"type": "kinect_tilt_update", "angle": 0}))
                        print("[Kinect] Motor centralizado (0°)")
                    elif tilt_state["manual_target"] is not None and (now_t - tilt_state["last_move"] >= 0.25):
                        target = tilt_state["manual_target"]
                        tilt_state["manual_target"] = None
                        if target != tilt_state["angle"]:
                            tilt_state["angle"] = target
                            tilt_state["last_move"] = now_t
                            await asyncio.to_thread(lib.freenect_sync_set_tilt_degs, target, 0)
                            await ws.send(json.dumps({"type": "kinect_tilt_update", "angle": target}))
                            print(f"[Kinect] Motor manual -> {target}°")
                    elif (
                        remote_state["kinectAutoTilt"]
                        and depth_payload["active"] > 10
                        and (now_t - tilt_state["last_move"] >= 0.65)
                    ):
                        err_y = 0.5 - depth_payload["center"]["y"]
                        if abs(err_y) > 0.12:
                            delta = max(-5, min(5, int(round(err_y * 22))))
                            new_angle = max(-25, min(25, tilt_state["angle"] + delta))
                            if new_angle != tilt_state["angle"]:
                                tilt_state["angle"] = new_angle
                                tilt_state["last_move"] = now_t
                                await asyncio.to_thread(lib.freenect_sync_set_tilt_degs, new_angle, 0)
                                await ws.send(json.dumps({"type": "kinect_tilt_update", "angle": new_angle}))
                                print(f"[Kinect] Motor tilt -> {new_angle}°")

                    await asyncio.sleep(1 / 24)
        except Exception as exc:
            print(f"[Kinect] Erro/Desconexao ({exc}). Tentando novamente em 2s...")
            if listener_task:
                listener_task.cancel()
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
