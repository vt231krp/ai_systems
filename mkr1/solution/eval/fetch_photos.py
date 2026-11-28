"""Download openly licensed product photos (Openverse API, no key required).

Saves images to ``fixtures/photos/`` and an attribution table to
``fixtures/photos_source.csv`` (title, author, licence, source URL) — required by
the CC BY / CC BY-SA licences.

Usage:
    uv run python eval/fetch_photos.py --per-query 6
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import re
from pathlib import Path

import httpx

API = "https://api.openverse.org/v1/images/"
HEADERS = {"User-Agent": "cardgen-student-project/0.1"}

QUERIES = {
    "white_sneakers": "white sneakers shoes product",
    "black_sneakers": "black sneakers shoes",
    "hoodie": "hoodie sweatshirt",
    "puffer_jacket": "puffer jacket winter",
    "backpack": "backpack rucksack",
    "tshirt": "t-shirt clothing",
    "leggings": "sports leggings",
    "cap": "baseball cap hat",
}


def slug(text: str, limit: int = 40) -> str:
    text = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return text[:limit]


async def fetch(client: httpx.AsyncClient, key: str, query: str, per_query: int, out_dir: Path) -> list[dict]:
    rows: list[dict] = []
    try:
        resp = await client.get(
            API,
            params={
                "q": query,
                "page_size": per_query * 3,
                "license_type": "commercial",
                "extension": "jpg",
            },
            headers=HEADERS,
            timeout=30,
        )
        resp.raise_for_status()
        results = resp.json().get("results", [])
    except httpx.HTTPError as exc:
        print(f"[warn] {query}: {exc}")
        return rows

    saved = 0
    for item in results:
        if saved >= per_query:
            break
        url = item.get("url")
        width, height = item.get("width") or 0, item.get("height") or 0
        if not url or width < 500 or height < 500:
            continue
        if width > height * 1.9:  # skip panoramas
            continue
        name = f"{key}_{saved + 1:02d}.jpg"
        try:
            img = await client.get(url, headers=HEADERS, timeout=40)
            img.raise_for_status()
        except httpx.HTTPError:
            continue
        (out_dir / name).write_bytes(img.content)
        rows.append(
            {
                "file": name,
                "query": key,
                "title": item.get("title") or "",
                "creator": item.get("creator") or "",
                "license": f"{item.get('license')} {item.get('license_version') or ''}".strip(),
                "source": item.get("foreign_landing_url") or url,
            }
        )
        saved += 1
    print(f"{key}: {saved} фото")
    return rows


async def main_async(args: argparse.Namespace) -> None:
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    async with httpx.AsyncClient() as client:
        rows: list[dict] = []
        for key, query in QUERIES.items():
            rows += await fetch(client, key, query, args.per_query, out_dir)
    with (out_dir.parent / "photos_source.csv").open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=["file", "query", "title", "creator", "license", "source"])
        writer.writeheader()
        writer.writerows(rows)
    print(f"всього: {len(rows)}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="fixtures/photos")
    parser.add_argument("--per-query", type=int, default=6)
    args = parser.parse_args()
    asyncio.run(main_async(args))


if __name__ == "__main__":
    main()
