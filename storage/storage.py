"""
AeraNotes Storage Layer
Manages note persistence using JSON (easily swappable to SQLite).
"""

import json
import os
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional


STORAGE_PATH = Path.home() / ".aeranotes" / "notes.json"


def _load() -> dict:
    STORAGE_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not STORAGE_PATH.exists():
        return {"notes": {}}
    with open(STORAGE_PATH) as f:
        return json.load(f)


def _save(data: dict):
    STORAGE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(STORAGE_PATH, "w") as f:
        json.dump(data, f, indent=2)


def create_note(text: str = "", x: float = 0.5, y: float = 0.5, color: str = "#ffffff") -> dict:
    data = _load()
    note_id = str(uuid.uuid4())
    note = {
        "id": note_id,
        "text": text,
        "x": x,
        "y": y,
        "color": color,
        "pinned": False,
        "created_at": datetime.utcnow().isoformat(),
        "updated_at": datetime.utcnow().isoformat(),
    }
    data["notes"][note_id] = note
    _save(data)
    return note


def get_all_notes() -> list:
    data = _load()
    return list(data["notes"].values())


def update_note(note_id: str, **kwargs) -> Optional[dict]:
    data = _load()
    if note_id not in data["notes"]:
        return None
    data["notes"][note_id].update(kwargs)
    data["notes"][note_id]["updated_at"] = datetime.utcnow().isoformat()
    _save(data)
    return data["notes"][note_id]


def delete_note(note_id: str) -> bool:
    data = _load()
    if note_id not in data["notes"]:
        return False
    del data["notes"][note_id]
    _save(data)
    return True


def pin_note(note_id: str, pinned: bool = True) -> Optional[dict]:
    return update_note(note_id, pinned=pinned)


if __name__ == "__main__":
    # Quick smoke test
    n = create_note("Hello AeraNotes!", 0.3, 0.4)
    print("Created:", n)
    all_notes = get_all_notes()
    print("All notes:", len(all_notes))
    updated = update_note(n["id"], text="Updated text")
    print("Updated:", updated)
    deleted = delete_note(n["id"])
    print("Deleted:", deleted)
