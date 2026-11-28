"""CSV export in a shape that marketplaces accept (Prom / Shopify / WooCommerce)."""

from __future__ import annotations

import csv
import json
from pathlib import Path

from .models import CardResult

FIELDS = [
    "file", "title", "description", "specs", "seo_title", "meta_description",
    "alt_texts", "faq", "attributes", "unknown_fields", "errors", "warnings",
    "attempts", "fallback", "cost_usd", "time_s",
]


def write_csv(results: list[CardResult], path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=FIELDS)
        writer.writeheader()
        for result in results:
            card = result.card
            writer.writerow(
                {
                    "file": Path(result.photo).name,
                    "title": card.title,
                    "description": card.description,
                    "specs": json.dumps(card.specs, ensure_ascii=False),
                    "seo_title": card.seo_title,
                    "meta_description": card.meta_description,
                    "alt_texts": " | ".join(card.alt_texts),
                    "faq": json.dumps([f.model_dump() for f in card.faq], ensure_ascii=False),
                    "attributes": json.dumps(result.attributes.model_dump(mode="json"), ensure_ascii=False),
                    "unknown_fields": ",".join(result.attributes.unknown_fields()),
                    "errors": sum(1 for v in result.validation if v.severity == "error"),
                    "warnings": sum(1 for v in result.validation if v.severity == "warning"),
                    "attempts": result.attempts,
                    "fallback": result.fallback_used,
                    "cost_usd": result.cost_usd,
                    "time_s": round(sum(result.timings.values()), 2),
                }
            )
    return path
