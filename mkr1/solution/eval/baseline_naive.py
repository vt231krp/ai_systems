"""Baseline: one naive LLM prompt, no attribute extraction and no validator.

This is what a person gets by asking a chatbot "describe this product photo".
The exact same external checks are then applied to its output, so the comparison
with CardGen is fair.

Usage:
    uv run python eval/baseline_naive.py
"""

from __future__ import annotations

import asyncio
import base64
import csv
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from PIL import Image  # noqa: E402

import common  # noqa: E402
from cardgen.gemini import generate_json  # noqa: E402

PROMPT = """Ти копірайтер інтернет-магазину. Подивись на фото товару і напиши картку українською.
Поверни JSON: {"title": "...", "description": "400-800 символів", "specs": {"Характеристика": "значення"}}
(4-6 характеристик)."""


def image_part(path: Path) -> dict:
    image = Image.open(path).convert("RGB")
    image.thumbnail((1024, 1024))
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=85)
    return {
        "inline_data": {
            "mime_type": "image/jpeg",
            "data": base64.b64encode(buf.getvalue()).decode("ascii"),
        }
    }


async def run() -> None:
    labels = common.load_labels()
    rows: list[dict] = []
    clean = 0
    cat_ok = color_ok = 0
    length_ok = 0

    for i, label in enumerate(labels, 1):
        photo = Path("eval/set") / label["file"]
        payload, _ = await generate_json(
            [{"text": PROMPT}, image_part(photo)], temperature=0.6
        )
        card = {
            "title": payload.get("title", ""),
            "description": payload.get("description", ""),
            "specs": payload.get("specs") or {},
            "alt_texts": [],
            "faq": [],
        }
        text = common.card_text(card)
        brands = common.brands_mentioned(text)
        wrong_brand = sorted(b for b in brands if b not in set(label["brand"]))
        numbers = sorted(common.numbers_in(text))
        material_issue = common.unsupported_material(card, label)
        unsupported = bool(wrong_brand or numbers or material_issue)
        clean += int(not unsupported)

        cat = common.category_family(text)
        gt_categories = {common.category_family(c) for c in label["category"]}
        hit = cat in gt_categories
        cat_ok += int(hit)

        colors = common.color_families(text)
        chit = bool(colors & set(label["colors"]))
        color_ok += int(chit)
        length_ok += int(length_ok)

        title_len = len(card["title"])
        desc_len = len(card["description"])
        length_ok = (30 <= title_len <= 90) and (350 <= desc_len <= 900)
        rows.append(
            {
                "file": label["file"],
                "title": card["title"],
                "title_len": title_len,
                "desc_len": desc_len,
                "length_ok": int(length_ok),
                "category_ok": int(hit),
                "color_ok": int(chit),
                "wrong_brands": ",".join(wrong_brand),
                "numbers": ",".join(numbers),
                "material_issue": material_issue or "",
                "unsupported": int(unsupported),
            }
        )
        print(f"[{i}/{len(labels)}] {label['file']:<26} unsupported={int(unsupported)}")

    n = len(rows)
    metrics = {
        "n": n,
        "category_accuracy": round(cat_ok / n, 3),
        "color_accuracy": round(color_ok / n, 3),
        "cards_without_unsupported_claims": round(clean / n, 3),
        "cards_with_unsupported_claims": n - clean,
        "format_compliance": round(length_ok / n, 3),
    }
    with open("eval/baseline_cards.csv", "w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    Path("eval/baseline_metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(metrics, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(run())
