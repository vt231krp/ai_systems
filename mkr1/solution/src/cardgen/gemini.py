"""Minimal Gemini client: JSON-mode generateContent with retries and usage."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from . import config


class GeminiError(RuntimeError):
    pass


def _url(model: str) -> str:
    return f"{config.BASE_URL}/models/{model}:generateContent?key={config.API_KEY}"


async def generate_json(
    parts: list[dict[str, Any]],
    *,
    model: str | None = None,
    temperature: float = 0.35,
    attempts: int = 3,
    client: httpx.AsyncClient | None = None,
) -> tuple[dict[str, Any], dict[str, int]]:
    if not config.API_KEY:
        raise GeminiError("GEMINI_API_KEY is not set (see solution/.env.example)")

    models = [model or config.MODEL] + [m for m in config.MODEL_FALLBACKS if m != (model or config.MODEL)]
    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
            "maxOutputTokens": 2048,
        },
    }
    if config.THINKING_LEVEL:
        payload["generationConfig"]["thinkingConfig"] = {"thinkingLevel": config.THINKING_LEVEL}

    owns = client is None
    client = client or httpx.AsyncClient(timeout=90.0)
    last: Exception | None = None
    try:
        for attempt in range(attempts):
            current = models[min(attempt, len(models) - 1)]
            try:
                resp = await client.post(_url(current), json=payload)
                if resp.status_code in (429, 500, 503):
                    raise GeminiError(f"HTTP {resp.status_code} ({current})")
                resp.raise_for_status()
                data = resp.json()
                text = data["candidates"][0]["content"]["parts"][0]["text"]
                usage_raw = data.get("usageMetadata") or {}
                usage = {
                    "prompt": int(usage_raw.get("promptTokenCount") or 0),
                    "output": int(usage_raw.get("candidatesTokenCount") or 0),
                }
                import json as _json

                return _json.loads(text), usage
            except (httpx.HTTPError, KeyError, IndexError, ValueError, GeminiError) as exc:
                last = exc
                await asyncio.sleep(2.0 * (attempt + 1))
    finally:
        if owns:
            await client.aclose()
    raise GeminiError(f"Gemini request failed: {last}")


def cost_usd(usage: dict[str, int]) -> float:
    return round(
        usage.get("prompt", 0) / 1_000_000 * config.PRICE_INPUT
        + usage.get("output", 0) / 1_000_000 * config.PRICE_OUTPUT,
        6,
    )
