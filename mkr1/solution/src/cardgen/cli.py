"""CLI: cardgen one / batch / serve."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import textwrap
import time
from pathlib import Path

from . import export, pipeline
from .models import CardResult

BOLD = "\033[1m"
DIM = "\033[2m"
GREEN = "\033[32m"
RED = "\033[31m"
YELLOW = "\033[33m"
CYAN = "\033[36m"
RESET = "\033[0m"


def _c(text: str, color: str) -> str:
    return f"{color}{text}{RESET}" if sys.stdout.isatty() else text


def render(result: CardResult) -> str:
    card, attrs = result.card, result.attributes
    lines: list[str] = [""]
    lines.append(_c("  CardGen", BOLD) + _c(f"  · {Path(result.photo).name}", DIM))
    lines.append("  " + "─" * 66)
    lines.append(f"  {_c(card.title, BOLD)}")
    lines.append("")
    lines.append(textwrap.fill(card.description, 74, initial_indent="  ", subsequent_indent="  "))
    lines.append("")
    if card.specs:
        lines.append(_c("  Характеристики", BOLD))
        for key, value in card.specs.items():
            lines.append(f"   {key:<14} {value}")
        lines.append("")
    lines.append(_c("  SEO", BOLD))
    lines.append(f"   title  ({len(card.seo_title):>2}): {card.seo_title}")
    lines.append(f"   meta   ({len(card.meta_description):>3}): {card.meta_description}")
    lines.append("")
    lines.append(_c("  Alt-тексти", BOLD))
    for alt in card.alt_texts:
        lines.append(f"   · {alt}")
    lines.append("")
    if card.faq:
        lines.append(_c("  FAQ", BOLD))
        for item in card.faq:
            lines.append(f"   {_c(item.q, CYAN)}")
            lines.append(textwrap.fill(item.a, 70, initial_indent="     ", subsequent_indent="     "))
    lines.append("")

    unknown = attrs.unknown_fields()
    if unknown:
        lines.append(_c(f"  Не видно на фото (не вигадуємо): {', '.join(unknown)}", DIM))
    errors = [v for v in result.validation if v.severity == "error"]
    warnings = [v for v in result.validation if v.severity == "warning"]
    status = _c("OK", GREEN) if not errors else _c(f"{len(errors)} помилок", RED)
    lines.append(f"  Валідатор: {status}  · попереджень: {len(warnings)}  · спроб: {result.attempts}")
    if result.fallback_used:
        lines.append(_c("  Застосовано безпечний шаблон (fallback)", YELLOW))
    for issue in errors[:5]:
        lines.append(f"   {_c('✗', RED)} {issue.message}")
    for issue in warnings[:3]:
        lines.append(f"   {_c('!', YELLOW)} {issue.message}")
    total = sum(result.timings.values())
    lines.append("")
    lines.append(
        _c(
            f"  {total:.1f} с  ·  токени: {result.usage.get('prompt', 0)} in / "
            f"{result.usage.get('output', 0)} out  ·  ${result.cost_usd:.5f}",
            DIM,
        )
    )
    return "\n".join(lines)


def _cmd_one(args: argparse.Namespace) -> int:
    photo = Path(args.photo)
    if not photo.exists():
        print(f"Немає файлу: {photo}", file=sys.stderr)
        return 2
    result = asyncio.run(
        pipeline.generate(photo, offline=args.offline, save=not args.no_save)
    )
    if not args.no_save and not args.offline:
        pipeline.save_result(result)
    if args.json:
        print(result.model_dump_json(indent=2))
    else:
        print(render(result))
    return 0


def _cmd_batch(args: argparse.Namespace) -> int:
    folder = Path(args.folder)
    photos = sorted(
        p for p in folder.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
    )
    if args.limit:
        photos = photos[: args.limit]
    if not photos:
        print("У папці немає фото", file=sys.stderr)
        return 2

    async def run() -> list[CardResult]:
        results: list[CardResult] = []
        previous: list[str] = []
        for i, photo in enumerate(photos, 1):
            started = time.perf_counter()
            try:
                result = await pipeline.generate(
                    photo, previous_descriptions=previous, offline=args.offline
                )
                if not args.offline:
                    pipeline.save_result(result)
                previous.append(result.card.description)
                errors = sum(1 for v in result.validation if v.severity == "error")
                print(
                    f"[{i}/{len(photos)}] {photo.name:<32} "
                    f"{result.card.title[:34]:<34} err={errors} "
                    f"{time.perf_counter() - started:.1f}s"
                )
                results.append(result)
            except Exception as exc:  # noqa: BLE001 - keep going
                print(f"[{i}/{len(photos)}] {photo.name}: ПОМИЛКА {exc}", file=sys.stderr)
            if i < len(photos):
                await asyncio.sleep(args.delay)
        return results

    results = asyncio.run(run())
    out = Path(args.out)
    export.write_csv(results, out)
    total_cost = sum(r.cost_usd for r in results)
    total_time = sum(sum(r.timings.values()) for r in results)
    fallbacks = sum(1 for r in results if r.fallback_used)
    print(
        f"\nГотово: {len(results)} карток -> {out}\n"
        f"Час: {total_time:.1f} с (без урахування пауз) · вартість: ${total_cost:.4f} · "
        f"fallback: {fallbacks}"
    )
    return 0


def _cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    uvicorn.run("cardgen.web:app", host=args.host, port=args.port, reload=args.reload)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cardgen", description="Фото товару -> готова картка українською."
    )
    sub = parser.add_subparsers(dest="command", required=True)

    one = sub.add_parser("one", help="згенерувати картку для одного фото")
    one.add_argument("photo")
    one.add_argument("--json", action="store_true")
    one.add_argument("--offline", action="store_true")
    one.add_argument("--no-save", action="store_true")
    one.set_defaults(func=_cmd_one)

    batch = sub.add_parser("batch", help="обробити папку з фото")
    batch.add_argument("folder")
    batch.add_argument("--out", default="cards.csv")
    batch.add_argument("--limit", type=int, default=0)
    batch.add_argument("--delay", type=float, default=2.0, help="пауза між фото, сек")
    batch.add_argument("--offline", action="store_true")
    batch.set_defaults(func=_cmd_batch)

    serve = sub.add_parser("serve", help="запустити веб-інтерфейс")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8000)
    serve.add_argument("--reload", action="store_true")
    serve.set_defaults(func=_cmd_serve)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
