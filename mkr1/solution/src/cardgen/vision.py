"""Step 1: photo -> visible attributes with per-field confidence."""

from __future__ import annotations

import base64
import io
from pathlib import Path

from PIL import Image

from .gemini import generate_json
from .models import Attribute, Attributes

MAX_SIDE = 1024

VISION_PROMPT = """You extract product attributes from a photo for a Ukrainian online store.

Return STRICT JSON with exactly these keys, each an object {"value": <string|null>, "confidence": "high"|"medium"|"low"|"unknown"}:
category, gender, color_primary, color_secondary, material, style, season, pattern, brand_visible.
Also return "details": [<short Ukrainian phrases for clearly visible parts>].

Hard rules:
- Extract ONLY what is clearly visible in the photo. Never guess.
- If a property is not visible or you are unsure, set "value": null and "confidence": "unknown".
- Material: only if the texture is clearly recognisable (шкіра, текстиль, поліестер, замша, хутро). Otherwise null.
- brand_visible: only if the brand name is printed/embroidered in LARGE, CLEARLY READABLE letters on the product.
  If you merely recognise a design, logo shape or a tiny label, or you are not 100% sure — use null with confidence "unknown". Never guess.
- gender: set a value ONLY when a person of that gender is clearly wearing the item on the photo.
  For flat product shots (item only, or on an invisible mannequin) always use null with confidence "unknown".
- season: only if the item itself implies it (puffer jacket, winter boots, shorts). Otherwise null.
- Values in Ukrainian, lowercase, short: "кросівки", "чоловічі", "жіночі", "унісекс", "чорний", "білий",
  "спортивний", "кежуал", "класичний", "літо", "демісезон", "зима", "однотонний", "принт".
- category is a plain product noun ("кросівки", "худі", "куртка", "рюкзак", "кепка", "футболка", "штани", "шорти").
- details examples: "шнурівка", "капюшон", "блискавка", "бічні кишені", "гумка на поясі", "логотип".
"""


def prepare_image(path: Path) -> tuple[bytes, str]:
    """Downscale to a sane size and return (bytes, mime)."""
    image = Image.open(path).convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=85, optimize=True)
    return buffer.getvalue(), "image/jpeg"


_CONFUSABLES = str.maketrans({
    "a": "а", "c": "с", "e": "е", "i": "і", "k": "к", "o": "о",
    "p": "р", "x": "х", "y": "у", "t": "т", "h": "н", "b": "в",
})


def _fix_mixed(text: str) -> str:
    """'футболka' -> 'футболка': repair Latin look-alikes mixed into Ukrainian words."""
    if not text or not any("a" <= ch.lower() <= "z" for ch in text):
        return text
    words = []
    for word in text.split():
        latin = sum(1 for ch in word if "a" <= ch.lower() <= "z")
        cyr = sum(1 for ch in word if "а" <= ch.lower() <= "я" or ch in "іїєґ")
        words.append(word.translate(_CONFUSABLES) if latin and cyr else word)
    return " ".join(words)


def _attr(payload: dict, key: str) -> Attribute:
    raw = payload.get(key)
    if isinstance(raw, str):
        return Attribute(value=_fix_mixed(raw) if raw else None, confidence="medium" if raw else "unknown")
    if isinstance(raw, dict):
        value = raw.get("value")
        confidence = raw.get("confidence") or ("medium" if value else "unknown")
        if confidence not in {"high", "medium", "low", "unknown"}:
            confidence = "medium"
        return Attribute(value=_fix_mixed(value) if value else None, confidence=confidence)
    return Attribute()


def parse_attributes(payload: dict) -> Attributes:
    details = payload.get("details") or []
    if not isinstance(details, list):
        details = []
    return Attributes(
        category=_attr(payload, "category"),
        gender=_attr(payload, "gender"),
        color_primary=_attr(payload, "color_primary"),
        color_secondary=_attr(payload, "color_secondary"),
        material=_attr(payload, "material"),
        style=_attr(payload, "style"),
        season=_attr(payload, "season"),
        pattern=_attr(payload, "pattern"),
        brand_visible=_attr(payload, "brand_visible"),
        details=[str(d) for d in details if d][:8],
    )


async def extract(path: Path) -> tuple[Attributes, dict[str, int]]:
    image_bytes, mime = prepare_image(path)
    parts = [
        {"text": VISION_PROMPT},
        {"inline_data": {"mime_type": mime, "data": base64.b64encode(image_bytes).decode("ascii")}},
    ]
    payload, usage = await generate_json(parts, temperature=0.1)
    return parse_attributes(payload), usage
