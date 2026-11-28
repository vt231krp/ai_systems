"""Configuration: .env loading without extra dependencies."""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def load_env(path: Path | None = None) -> None:
    path = path or ROOT / ".env"
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


load_env()

API_KEY = os.environ.get("GEMINI_API_KEY", "")
MODEL = os.environ.get("CARDGEN_MODEL", "gemini-3.6-flash")
MODEL_FALLBACKS = [m for m in os.environ.get("CARDGEN_FALLBACKS", "gemini-3.5-flash-lite").split(",") if m]
VISION_MODEL = os.environ.get("CARDGEN_VISION_MODEL", MODEL)
BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
THINKING_LEVEL = os.environ.get("CARDGEN_THINKING", "low")
CACHE_DIR = Path(os.environ.get("CARDGEN_CACHE", ROOT / ".cache"))
FIXTURES = ROOT / "fixtures"

# Prices for the cost estimate in the report (USD per 1M tokens), Gemini 2.5 Flash.
PRICE_INPUT = 0.30
PRICE_OUTPUT = 2.50
