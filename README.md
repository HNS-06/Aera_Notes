<<<<<<< HEAD
# Aera_Notes
=======
# ✋ AeraNotes

> **Gesture-controlled desktop overlay note system**
> Create, move, pin, and delete notes using hand gestures — no touch required.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Webcam  →  MediaPipe  →  Gesture Engine (Python)           │
│                              │  WebSocket :8765             │
│                              ▼                              │
│  Electron Overlay App  ←─── WS Client                      │
│       │                                                     │
│       ▼                                                     │
│  notes.json  (~/.aeranotes/)                                │
└─────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### 1 — Python Gesture Engine

```bash
cd gesture_engine
pip install -r requirements.txt
python gesture_engine.py
```

A webcam preview window opens.  Press **Q** to quit.

### 2 — Electron Overlay

```bash
cd overlay_app
npm install
npm start
```

The overlay is transparent and always-on-top.  Global shortcuts:
- `Ctrl+Shift+N` — toggle overlay visibility
- `Ctrl+Shift+I` — open DevTools

### 3 — Optional AI Enhancement

Set an API key:
```bash
export OPENAI_API_KEY=sk-...
# or
export GEMINI_API_KEY=AI...
```

Then call from Python:
```python
from ai_integration import enhance_note
result = await enhance_note("My note text", mode="tasks")
```

---

## Gesture Reference

| Gesture       | Action                          |
|---------------|---------------------------------|
| ✋ Open Palm  | Hold 1s → create note at position |
| 🤏 Pinch      | Grab nearest note / drag it     |
| ✊ Fist       | Drop grabbed note / delete nearest |
| 👆 Point      | Pointer cursor                  |
| 👈 Swipe Left | Navigate left                   |
| 👉 Swipe Right | Navigate right                 |

---

## Tech Stack

| Layer            | Technology                         |
|------------------|------------------------------------|
| Gesture CV       | Python, OpenCV, MediaPipe          |
| Communication    | WebSockets (websockets lib)        |
| Overlay UI       | Electron, HTML/CSS/JS              |
| Styling          | Glassmorphism, CSS variables       |
| Storage          | JSON (~/.aeranotes/notes.json)     |
| AI (optional)    | OpenAI GPT-4o-mini / Gemini Pro    |

---

## Project Structure

```
AeraNotes/
├── gesture_engine/
│   ├── gesture_engine.py    # MediaPipe + WebSocket server
│   ├── ai_integration.py    # Optional AI enhancement
│   └── requirements.txt
├── overlay_app/
│   ├── main.js              # Electron main process
│   ├── preload.js           # Secure IPC bridge
│   ├── package.json
│   ├── src/
│   │   ├── index.html
│   │   └── app.js           # Note rendering + gesture handling
│   └── assets/
│       └── styles.css       # Glassmorphism UI
├── storage/
│   └── storage.py           # Python storage utilities
└── README.md
```

---

## Keyboard Fallback (no gesture engine)

Press **N** in the overlay to create a note at a random position.  
Notes are always mouse-draggable.

---

## Roadmap

- [ ] Multi-device sync (Supabase/Firebase)
- [ ] Cloud backup
- [ ] Voice commands
- [ ] Note grouping & stacking
- [ ] Gesture-based locking
- [ ] AR/VR integration
>>>>>>> 4de4381 (initial commit)
