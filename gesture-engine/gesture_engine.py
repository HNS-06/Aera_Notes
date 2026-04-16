"""
AeraNotes Gesture Detection Engine
Uses MediaPipe Tasks API — compatible with mediapipe >= 0.10.x
"""

import asyncio
import json
import time
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision
import websockets
import numpy as np
import pygetwindow as gw
import speech_recognition as sr
import threading
import sys
import os
import urllib.request
from collections import deque
from dataclasses import dataclass, asdict
from typing import Optional

# Setup imports for sibling AI module
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
from ai_layer.ai_integration import enhance_note


# ─── Gesture Types ────────────────────────────────────────────────────────────
GESTURE_OPEN_PALM   = "OPEN_PALM"
GESTURE_PINCH       = "PINCH"
GESTURE_FIST        = "FIST"
GESTURE_SWIPE_LEFT  = "SWIPE_LEFT"
GESTURE_SWIPE_RIGHT = "SWIPE_RIGHT"
GESTURE_POINT       = "POINT"
GESTURE_NONE        = "NONE"

# ─── Hand skeleton connections (MediaPipe standard) ───────────────────────────
HAND_CONNECTIONS = [
    (0,1),(1,2),(2,3),(3,4),          # thumb
    (0,5),(5,6),(6,7),(7,8),          # index
    (5,9),(9,10),(10,11),(11,12),     # middle
    (9,13),(13,14),(14,15),(15,16),   # ring
    (13,17),(17,18),(18,19),(19,20),  # pinky
    (0,17),                           # palm base
]

# ─── Model download ───────────────────────────────────────────────────────────
MODELS_DIR      = os.path.join(os.path.dirname(__file__), "models")
HAND_MODEL_PATH = os.path.join(MODELS_DIR, "hand_landmarker.task")
FACE_MODEL_PATH = os.path.join(MODELS_DIR, "face_landmarker.task")

HAND_MODEL_URL  = (
    "https://storage.googleapis.com/mediapipe-models/"
    "hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task"
)
FACE_MODEL_URL  = (
    "https://storage.googleapis.com/mediapipe-models/"
    "face_landmarker/face_landmarker/float16/latest/face_landmarker.task"
)


def _progress_hook(block, block_size, total):
    downloaded = block * block_size
    if total > 0:
        pct = min(downloaded / total * 100, 100)
        bar = int(pct / 5) * "█" + int((100 - pct) / 5) * "░"
        print(f"\r   [{bar}] {pct:5.1f}%", end="", flush=True)


def ensure_models():
    os.makedirs(MODELS_DIR, exist_ok=True)
    for path, url, name in [
        (HAND_MODEL_PATH, HAND_MODEL_URL, "hand_landmarker"),
        (FACE_MODEL_PATH, FACE_MODEL_URL, "face_landmarker"),
    ]:
        if not os.path.exists(path):
            print(f"[MODEL] Downloading {name} (~30 MB)...")
            urllib.request.urlretrieve(url, path, reporthook=_progress_hook)
            print(f"\n[MODEL] {name} ready ✓")


# ─── Gesture Event ────────────────────────────────────────────────────────────
@dataclass
class GestureEvent:
    type:           str
    gesture:        str
    confidence:     float
    hand_x:         float
    hand_y:         float
    pinch_distance: float
    timestamp:      float
    hand_label:     str


# ─── Gesture Detector ─────────────────────────────────────────────────────────
class GestureDetector:
    def __init__(self):
        ensure_models()

        hand_opts = mp_vision.HandLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=HAND_MODEL_PATH),
            running_mode=mp_vision.RunningMode.VIDEO,
            num_hands=2,
            min_hand_detection_confidence=0.7,
            min_hand_presence_confidence=0.6,
            min_tracking_confidence=0.6,
        )
        self.hand_landmarker = mp_vision.HandLandmarker.create_from_options(hand_opts)

        face_opts = mp_vision.FaceLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=FACE_MODEL_PATH),
            running_mode=mp_vision.RunningMode.VIDEO,
            num_faces=1,
            min_face_detection_confidence=0.5,
            min_face_presence_confidence=0.5,
            min_tracking_confidence=0.5,
        )
        self.face_landmarker = mp_vision.FaceLandmarker.create_from_options(face_opts)

        self.prev_positions    = deque(maxlen=10)
        self.last_gesture      = GESTURE_NONE
        self.last_gesture_time = 0
        self.gesture_cooldown  = 0.4
        self.pointer_path      = []
        self.is_drawing        = False

    # ── Shape recognition ────────────────────────────────────────────────────
    def _recognize_shape(self):
        if len(self.pointer_path) < 15:
            return None
        xs = [p[0] for p in self.pointer_path]
        ys = [p[1] for p in self.pointer_path]
        w  = max(xs) - min(xs)
        h  = max(ys) - min(ys)
        if w < 0.08 and h < 0.08:
            return None
        start, end = self.pointer_path[0], self.pointer_path[-1]
        dist_se = float(np.linalg.norm([start[0]-end[0], start[1]-end[1]]))
        if dist_se < (w + h) * 0.25 and 0.4 < (w / max(h, 0.001)) < 2.5:
            return "CIRCLE"
        if 0.5 < (w / max(h, 0.001)) < 2.0 and dist_se > (w + h) * 0.3:
            return "CHECKBOX"
        if w > h * 2 or h > w * 2:
            return "ARROW"
        return None

    # ── Finger helpers ───────────────────────────────────────────────────────
    def _finger_extended(self, lms, tip, pip):
        return lms[tip][1] < lms[pip][1]

    def _count_extended_fingers(self, lms):
        fingers = [abs(lms[4][0] - lms[2][0]) > 0.04]
        for tip, pip in [(8,6),(12,10),(16,14),(20,18)]:
            fingers.append(self._finger_extended(lms, tip, pip))
        return fingers

    def _pinch_distance(self, lms):
        return float(np.linalg.norm(lms[4][:2] - lms[8][:2]))

    def _swipe_delta(self):
        if len(self.prev_positions) < 5:
            return 0.0
        return self.prev_positions[-1][0] - self.prev_positions[0][0]

    # ── Classification ───────────────────────────────────────────────────────
    def classify(self, lms: np.ndarray, hand_label: str) -> GestureEvent:
        fingers  = self._count_extended_fingers(lms)
        extended = sum(fingers)
        wrist_x  = float(lms[0][0])
        wrist_y  = float(lms[0][1])
        self.prev_positions.append((wrist_x, wrist_y))
        pinch_d  = self._pinch_distance(lms)
        now      = time.time()
        gesture  = GESTURE_NONE

        if extended == 5:
            gesture = GESTURE_OPEN_PALM
        elif extended == 0:
            gesture = GESTURE_FIST

        if fingers[1] and not fingers[2] and not fingers[3] and not fingers[4]:
            self.is_drawing = True
            self.pointer_path.append((float(lms[8][0]), float(lms[8][1])))
            swipe = self._swipe_delta()
            if abs(swipe) > 0.15 and (now - self.last_gesture_time) > self.gesture_cooldown:
                gesture = GESTURE_SWIPE_LEFT if swipe < 0 else GESTURE_SWIPE_RIGHT
                self.pointer_path.clear()
                self.is_drawing = False
            else:
                gesture = GESTURE_POINT
        else:
            if pinch_d < 0.06:
                gesture = GESTURE_PINCH
            elif extended == 5:
                gesture = GESTURE_OPEN_PALM
            elif extended == 0:
                gesture = GESTURE_FIST

            if self.is_drawing:
                shape = self._recognize_shape()
                self.pointer_path.clear()
                self.is_drawing = False
                if shape:
                    return GestureEvent(
                        type="SHAPE", gesture=shape, confidence=1.0,
                        hand_x=wrist_x, hand_y=wrist_y,
                        pinch_distance=pinch_d, timestamp=now,
                        hand_label=hand_label,
                    )

        if gesture != GESTURE_NONE and gesture != self.last_gesture:
            self.last_gesture      = gesture
            self.last_gesture_time = now
        elif gesture == self.last_gesture and (now - self.last_gesture_time) < self.gesture_cooldown:
            gesture = GESTURE_NONE

        return GestureEvent(
            type="GESTURE", gesture=gesture, confidence=1.0,
            hand_x=wrist_x, hand_y=wrist_y,
            pinch_distance=pinch_d, timestamp=now,
            hand_label=hand_label,
        )

    # ── Frame processing ─────────────────────────────────────────────────────
    def process_frame(self, frame: np.ndarray, timestamp_ms: int):
        rgb      = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

        hand_result = self.hand_landmarker.detect_for_video(mp_image, timestamp_ms)
        face_result = self.face_landmarker.detect_for_video(mp_image, timestamp_ms)

        is_present = bool(face_result.face_landmarks)
        events     = []
        h, w       = frame.shape[:2]

        if hand_result.hand_landmarks and hand_result.handedness:
            for hand_lms, handedness in zip(hand_result.hand_landmarks, hand_result.handedness):
                label   = handedness[0].category_name   # "Left" / "Right"
                lms_arr = np.array([[lm.x, lm.y, lm.z] for lm in hand_lms])
                evt     = self.classify(lms_arr, label)
                events.append(evt)

                # Draw dots
                for lm in hand_lms:
                    cv2.circle(frame, (int(lm.x * w), int(lm.y * h)), 5, (0, 255, 120), -1)
                # Draw skeleton
                for a, b in HAND_CONNECTIONS:
                    p1 = (int(hand_lms[a].x * w), int(hand_lms[a].y * h))
                    p2 = (int(hand_lms[b].x * w), int(hand_lms[b].y * h))
                    cv2.line(frame, p1, p2, (0, 180, 255), 1)

        return events, frame, is_present


# ─── WebSocket Server ─────────────────────────────────────────────────────────
CLIENTS: set = set()


def _listen_worker(loop):
    r = sr.Recognizer()
    with sr.Microphone() as source:
        try:
            print("[VOICE] Listening...")
            audio = r.listen(source, timeout=3, phrase_time_limit=10)
            text  = r.recognize_google(audio)
            print(f"[VOICE] Heard: {text}")
            asyncio.run_coroutine_threadsafe(
                broadcast(json.dumps({"type": "VOICE_TEXT", "text": text})),
                loop,
            )
        except Exception as e:
            print(f"[VOICE] Error: {e}")


async def ws_handler(websocket):
    print(f"[WS] Client connected: {websocket.remote_address}")
    CLIENTS.add(websocket)
    try:
        async for message in websocket:
            try:
                data   = json.loads(message)
                action = data.get("action")

                if action == "enhance_note":
                    note_id = data.get("note_id")
                    text    = data.get("text")
                    mode    = data.get("mode", "tasks")

                    async def run_enhance():
                        res = await enhance_note(text, mode)
                        if res:
                            await websocket.send(json.dumps({
                                "type":    "AI_ENHANCED",
                                "note_id": note_id,
                                "text":    res,
                            }))
                    asyncio.create_task(run_enhance())

                elif action == "start_voice":
                    loop = asyncio.get_running_loop()
                    threading.Thread(
                        target=_listen_worker, args=(loop,), daemon=True
                    ).start()

            except Exception as e:
                print(f"[WS] Error handling message: {e}")
    finally:
        CLIENTS.discard(websocket)
        print("[WS] Client disconnected")


async def broadcast(message: str):
    if CLIENTS:
        websockets.broadcast(CLIENTS, message)


# ─── Camera Loop ──────────────────────────────────────────────────────────────
async def camera_loop(detector: GestureDetector, show_preview: bool = True):
    cap = cv2.VideoCapture(0)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    if not cap.isOpened():
        print("[ERROR] Cannot open camera.")
        return

    print("[CAM] Camera started.")

    last_broadcast:    dict = {}
    last_active_window = ""
    last_presence      = None
    start_time         = time.time()

    while True:
        # ── Context detection ──────────────────────────────────────────────
        try:
            active_win = gw.getActiveWindow()
            if active_win and active_win.title and active_win.title != last_active_window:
                last_active_window = active_win.title
                await broadcast(json.dumps({"type": "CONTEXT", "app": last_active_window}))
                print(f"[CONTEXT] {last_active_window}")
        except Exception:
            pass

        ret, frame = cap.read()
        if not ret:
            await asyncio.sleep(0.05)
            continue

        frame        = cv2.flip(frame, 1)
        timestamp_ms = int((time.time() - start_time) * 1000)

        # ── Gesture + presence ────────────────────────────────────────────
        events, annotated, is_present = detector.process_frame(frame, timestamp_ms)

        if is_present != last_presence:
            last_presence = is_present
            await broadcast(json.dumps({"type": "PRESENCE", "present": is_present}))
            print(f"[PRESENCE] User present: {is_present}")

        for evt in events:
            if evt.gesture != GESTURE_NONE:
                key = evt.hand_label
                if (last_broadcast.get(key) != evt.gesture
                        or evt.gesture in (GESTURE_SWIPE_LEFT, GESTURE_SWIPE_RIGHT)):
                    await broadcast(json.dumps(asdict(evt)))
                    last_broadcast[key] = evt.gesture
                    print(f"[GESTURE] {evt.hand_label}: {evt.gesture} "
                          f"@ ({evt.hand_x:.2f}, {evt.hand_y:.2f})")

        if show_preview:
            cv2.imshow("AeraNotes — Gesture Engine (Q to quit)", annotated)
            if cv2.waitKey(1) & 0xFF == ord("q"):
                break

        await asyncio.sleep(0.016)   # ~60 fps cap

    cap.release()
    cv2.destroyAllWindows()


# ─── Entry Point ──────────────────────────────────────────────────────────────
async def main():
    detector = GestureDetector()
    host, port = "localhost", 8765
    print(f"[WS] Starting WebSocket server on ws://{host}:{port}")
    async with websockets.serve(ws_handler, host, port):
        await camera_loop(detector, show_preview=True)


if __name__ == "__main__":
    asyncio.run(main())
