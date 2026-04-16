"""
AeraNotes AI Integration (Optional)
Enhances notes with AI-powered summaries and task extraction.
Set OPENAI_API_KEY or GEMINI_API_KEY in your environment.
"""

import os
import json
import asyncio
from typing import Optional

# ─── Provider selection ───────────────────────────────────────────────────────

OPENAI_KEY = os.environ.get("OPENAI_API_KEY")
GEMINI_KEY = os.environ.get("GEMINI_API_KEY")


async def enhance_note(note_text: str, mode: str = "summarize") -> Optional[str]:
    """
    Enhance a note using an AI backend.

    modes:
      - "summarize" : condense long note text
      - "tasks"     : extract action items
      - "expand"    : flesh out a brief note
    """
    if not note_text.strip():
        return None

    if OPENAI_KEY:
        return await _openai_enhance(note_text, mode)
    elif GEMINI_KEY:
        return await _gemini_enhance(note_text, mode)
    else:
        print("[AI] No API key set. Skipping enhancement.")
        return None


SYSTEM_PROMPTS = {
    "summarize": "You are a concise note assistant. Summarize the following note in 1-2 sentences.",
    "tasks":     "You are a productivity assistant. Extract a bullet-point task list from the following note. Return only the bullet points.",
    "expand":    "You are a creative writing assistant. Expand the following brief note into a more detailed version while preserving the original intent.",
}


async def _openai_enhance(text: str, mode: str) -> Optional[str]:
    try:
        import httpx
        prompt = SYSTEM_PROMPTS.get(mode, SYSTEM_PROMPTS["summarize"])
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {OPENAI_KEY}"},
                json={
                    "model": "gpt-4o-mini",
                    "messages": [
                        {"role": "system", "content": prompt},
                        {"role": "user",   "content": text},
                    ],
                    "max_tokens": 200,
                },
                timeout=10,
            )
            data = resp.json()
            return data["choices"][0]["message"]["content"].strip()
    except Exception as e:
        print(f"[AI/OpenAI] Error: {e}")
        return None


async def _gemini_enhance(text: str, mode: str) -> Optional[str]:
    try:
        import httpx
        prompt = SYSTEM_PROMPTS.get(mode, SYSTEM_PROMPTS["summarize"])
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key={GEMINI_KEY}",
                json={
                    "contents": [
                        {"parts": [{"text": f"{prompt}\n\n{text}"}]}
                    ]
                },
                timeout=10,
            )
            data = resp.json()
            return data["candidates"][0]["content"]["parts"][0]["text"].strip()
    except Exception as e:
        print(f"[AI/Gemini] Error: {e}")
        return None


# ─── CLI test ─────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    sample = "Meeting with design team tomorrow. Need to review the new mockups, check if budget is approved, and send the updated timeline to stakeholders."
    for mode in ["summarize", "tasks", "expand"]:
        result = asyncio.run(enhance_note(sample, mode))
        print(f"\n── {mode.upper()} ──")
        print(result or "(no result — check API key)")
