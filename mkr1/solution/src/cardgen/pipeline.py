"""Orchestration: photo -> attributes -> copy -> validation -> (retry) -> result."""

from __future__ import annotations

import json
import time
from pathlib import Path

from . import config, copywriter, vision
from .gemini import cost_usd
from .models import CardResult
from .validate import fallback, validate


def _card_path(photo: Path) -> Path:
    return config.FIXTURES / "cards" / f"{photo.stem}.json"


def save_result(result: CardResult) -> Path:
    path = _card_path(Path(result.photo))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(result.model_dump_json(indent=2), encoding="utf-8")
    return path


def load_result(photo: Path) -> CardResult | None:
    path = _card_path(photo)
    if not path.exists():
        return None
    return CardResult.model_validate_json(path.read_text(encoding="utf-8"))


async def generate(
    photo: Path,
    *,
    previous_descriptions: list[str] | None = None,
    offline: bool = False,
    save: bool = True,
) -> CardResult:
    photo = Path(photo)
    if offline:
        cached = load_result(photo)
        if cached is None:
            raise FileNotFoundError(f"немає збереженої картки для {photo.name} (offline)")
        return cached

    timings: dict[str, float] = {}
    usage = {"prompt": 0, "output": 0}

    started = time.perf_counter()
    attributes, u1 = await vision.extract(photo)
    timings["vision_s"] = round(time.perf_counter() - started, 2)
    usage["prompt"] += u1.get("prompt", 0)
    usage["output"] += u1.get("output", 0)

    started = time.perf_counter()
    card, u2 = await copywriter.write_card(attributes)
    timings["copy_s"] = round(time.perf_counter() - started, 2)
    usage["prompt"] += u2.get("prompt", 0)
    usage["output"] += u2.get("output", 0)

    issues = validate(card, attributes, previous_descriptions)
    attempts = 1
    errors = [i for i in issues if i.severity == "error"]

    if errors:
        notes = [f"{i.message}" for i in errors[:6]]
        started = time.perf_counter()
        card2, u3 = await copywriter.write_card(attributes, fix_notes=notes)
        timings["retry_s"] = round(time.perf_counter() - started, 2)
        usage["prompt"] += u3.get("prompt", 0)
        usage["output"] += u3.get("output", 0)
        attempts = 2
        issues2 = validate(card2, attributes, previous_descriptions)
        # keep the better attempt: fewer hard errors wins
        if len([i for i in issues2 if i.severity == "error"]) <= len(errors):
            card, issues = card2, issues2

    fallback_used = False
    if any(i.severity == "error" for i in issues):
        card = fallback(card, attributes)
        issues = validate(card, attributes, previous_descriptions)
        fallback_used = True

    return CardResult(
        photo=str(photo),
        attributes=attributes,
        card=card,
        validation=issues,
        fallback_used=fallback_used,
        attempts=attempts,
        timings=timings,
        usage=usage,
        cost_usd=cost_usd(usage),
    )


async def generate_and_save(photo: Path, **kwargs) -> CardResult:
    result = await generate(photo, **kwargs)
    save_result(result)
    return result
