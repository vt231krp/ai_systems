"""Shared helpers for the evaluation: labels, family matching, groundedness checks."""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVAL = ROOT / "eval"
CARDS = ROOT / "fixtures" / "cards"

CATEGORY_MAP = {
    "кросівки": ["кросівк", "кед", "снікер", "sneaker"],
    "рюкзак": ["рюкзак", "ранець", "backpack"],
    "сумка": ["сумк", "bag"],
    "кепка": ["кепк", "бейсболк", "cap"],
    "худі": ["худі", "толстов", "hoodie"],
    "куртка": ["куртк", "пуховик", "вітровк", "jacket"],
    "футболка": ["футболк", "майк", "t-shirt", "tshirt"],
}

COLOR_MAP = {
    "black": ["чорн", "black"],
    "white": ["біл", "білосніж", "white"],
    "beige": ["беж", "крем", "молоч", "пісоч", "світло-коричн"],
    "blue": ["син", "блакит", "голуб", "індиго", "navy", "blue"],
    "grey": ["сір", "графіт", "grey", "gray"],
    "red": ["червон", "red"],
    "yellow": ["жовт", "yellow"],
    "green": ["зелен", "green"],
    "pink": ["рожев", "pink"],
    "purple": ["фіолет", "бузков", "purple"],
    "brown": ["коричн", "шоколад", "brown"],
}

BRANDS = [
    "nike", "adidas", "puma", "reebok", "new balance", "asics", "lacoste", "guess",
    "michael kors", "levis", "levi's", "zara", "h&m", "tommy hilfiger", "calvin klein",
    "vans", "converse", "jordan", "skechers", "polo sport", "under armour",
    "patrizia pepe", "furla", "coach", "marc jacobs", "diesel", "boss", "hugo boss",
]

NUM_RE = re.compile(r"\d+(?:[.,]\d+)?")
WORD_RE = re.compile(r"[\w'’\-]+")


def load_labels(path: Path | None = None) -> list[dict]:
    path = path or EVAL / "labels.csv"
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    out = []
    for row in rows:
        out.append(
            {
                "file": row["file"],
                "stem": Path(row["file"]).stem,
                "category": [c.strip() for c in row["category"].split("|")],
                "colors": [c.strip() for c in row["color_families"].split("|")],
                "gender": row.get("gender", "unknown").strip() or "unknown",
                "materials": [m.strip().lower() for m in row.get("material_allowed", "").split("|") if m.strip()],
                "brand": [b.strip().lower() for b in (row.get("brand") or "").split("|") if b.strip()],
                "note": row.get("note", ""),
            }
        )
    return out


def category_family(value: str | None) -> str | None:
    if not value:
        return None
    text = value.lower()
    for family, keys in CATEGORY_MAP.items():
        if any(key in text for key in keys):
            return family
    return None


def color_families(value: str | None) -> set[str]:
    if not value:
        return set()
    text = value.lower()
    return {family for family, keys in COLOR_MAP.items() if any(key in text for key in keys)}


def jaccard(a: str, b: str, size: int = 3) -> float:
    def shingles(text: str) -> set[str]:
        words = WORD_RE.findall(text.lower())
        return {" ".join(words[i : i + size]) for i in range(max(0, len(words) - size + 1))}

    sa, sb = shingles(a), shingles(b)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def brands_mentioned(text: str) -> set[str]:
    low = text.lower()
    return {b for b in BRANDS if re.search(rf"\b{re.escape(b)}\b", low)}


def numbers_in(text: str) -> set[str]:
    return set(NUM_RE.findall(text))


def allowed_material_tokens(label: dict) -> set[str]:
    return {m.lower() for m in label["materials"]}


def load_card(stem: str) -> dict | None:
    path = CARDS / f"{stem}.json"
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def card_text(card: dict) -> str:
    parts = [card.get("title", ""), card.get("description", "")]
    parts += [str(v) for v in (card.get("specs") or {}).values()]
    parts += card.get("alt_texts") or []
    for item in card.get("faq") or []:
        parts += [item.get("q", ""), item.get("a", "")]
    return " ".join(parts)


def unsupported_material(card: dict, label: dict) -> str | None:
    allowed = allowed_material_tokens(label)
    specs = card.get("specs") or {}
    material = ""
    for key, value in specs.items():
        if "матер" in key.lower() or "material" in key.lower():
            material = str(value).lower()
    if not material:
        return None
    if any(token in material for token in allowed):
        return None
    return material
