#!/usr/bin/env python3
"""
Ponte WebSocket -> USB Serial para o Arduino UNO (fita LED WS2812B).
"""

import asyncio
import json
import os
import time
import serial
import websockets

WS_URL = os.environ.get("WS_URL", "ws://localhost:3000")
SERIAL_PORT = os.environ.get("SERIAL_PORT", "/dev/cu.usbmodem1401")
BAUD = 115200

PALETTE_MAP = {"dourado": 0, "neon": 1, "aurora": 2, "fogo": 3}


async def main():
    print(f"[Arduino UNO] Iniciando ponte para {SERIAL_PORT} -> {WS_URL}...")

    while True:
        ser = None
        try:
            ser = serial.Serial(SERIAL_PORT, BAUD, timeout=0.1)
            print(f"[Arduino UNO] Serial aberta em {SERIAL_PORT}.")
            async with websockets.connect(WS_URL, ping_interval=20, ping_timeout=20) as ws:
                print("[Arduino UNO] Conectado ao servidor visual!")
                act = 1
                pal = 0
                led_fx = 0
                last_kinect_send = 0.0
                async for raw in ws:
                    msg = json.loads(raw)
                    t = msg.get("type")
                    if t == "state":
                        st = msg.get("state", {})
                        act = st.get("act", act)
                        pal = PALETTE_MAP.get(st.get("palette", "dourado"), 0)
                        new_fx = int(st.get("ledEffect", led_fx))
                        if new_fx != led_fx:
                            led_fx = new_fx
                            ser.write(f"L:{led_fx}\n".encode())
                        ser.write(f"E:{act},{pal},120\n".encode())
                    elif t == "audio_energy":
                        act = msg.get("act", act)
                        pal = PALETTE_MAP.get(msg.get("palette", "dourado"), 0)
                        energy = int(min(1.0, max(0.0, msg.get("bass", 0.0))) * 255)
                        ser.write(f"E:{act},{pal},{energy}\n".encode())
                    elif t == "kinect_frame":
                        now = time.monotonic()
                        if now - last_kinect_send >= 0.05:
                            last_kinect_send = now
                            center = msg.get("center", {})
                            pos = int(min(1.0, max(0.0, center.get("x", 0.5))) * 255)
                            k_energy = int(min(1.0, max(0.0, center.get("energy", 0.0))) * 255)
                            ser.write(f"K:{pos},{k_energy}\n".encode())
                    elif t == "burst":
                        ser.write(b"B:255,209,102\n")
        except Exception as exc:
            print(f"[Arduino UNO] Reconectando ({exc})...")
            await asyncio.sleep(2.0)
        finally:
            if ser is not None:
                try:
                    ser.close()
                except Exception:
                    pass


if __name__ == "__main__":
    asyncio.run(main())
