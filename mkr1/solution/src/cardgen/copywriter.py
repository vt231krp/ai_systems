"""Step 2: attributes -> Ukrainian product card (text only, no new facts)."""

from __future__ import annotations

import json

from .gemini import generate_json
from .models import Attributes, Card, FaqItem

CARD_PROMPT = """Ти — копірайтер українського інтернет-магазину одягу та взуття.

Тобі дано JSON із характеристиками товару, які побачив фотограф-аналітик.
Напиши картку товару УКРАЇНСЬКОЮ і поверни СТРОГО JSON:

{
  "title": "назва товару, 30–90 символів, без CAPS, без бренду, якщо він невідомий",
  "description": "опис 400–800 символів: що це, для кого, з чим носити, догляд",
  "specs": {"Характеристика": "значення", "...": "..."},
  "seo_title": "РІВНО 50–60 символів",
  "meta_description": "РІВНО 145–160 символів",
  "alt_texts": ["3 різні описи фото для alt, 30–100 символів"],
  "faq": [{"q": "питання", "a": "відповідь"}, "... (3 items)"]
}

ЖОРСТКІ ПРАВИЛА:
- Використовуй ТІЛЬКИ факти з наданого JSON. Не додавай матеріал, бренд, країну, розміри, вагу чи інші характеристики, яких немає в даних.
- Якщо матеріал невідомий — не згадуй його взагалі.
- Не вигадуй цифри (відсотки, кількість днів, гарантії, грамів).
- Заборонені формулювання: "100%", "гарантія", "найкращий", "унікальний", "лікує", "схуднення", "оригінал", "преміум якість".
- Без SEO-спаму та повторів ключових слів.
- Тон: спокійний, конкретний, без маркетингових перебільшень.
- specs: 4–6 полів, тільки з відомих фактів (тип, стать, колір, сезон, стиль, візерунок).
- Назва починається з великої літери, без крапки в кінці.
- Перевір довжини перед відповіддю: title 30–90, seo_title 50–60, meta_description 145–160, description 400–800.
"""


def _clean_specs(raw: object) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key, value in raw.items():
        if key and value:
            out[str(key)[:40]] = str(value)[:120]
    return dict(list(out.items())[:8])


def parse_card(payload: dict) -> Card:
    faq: list[FaqItem] = []
    for item in payload.get("faq") or []:
        if isinstance(item, dict) and item.get("q") and item.get("a"):
            faq.append(FaqItem(q=str(item["q"])[:160], a=str(item["a"])[:400]))
    alt = [str(a)[:160] for a in (payload.get("alt_texts") or []) if a][:4]
    title = str(payload.get("title") or "").strip()
    if title:
        title = title[0].upper() + title[1:]
    return Card(
        title=title,
        description=str(payload.get("description") or "").strip(),
        specs=_clean_specs(payload.get("specs")),
        seo_title=str(payload.get("seo_title") or "").strip(),
        meta_description=str(payload.get("meta_description") or "").strip(),
        alt_texts=alt,
        faq=faq[:4],
    )


async def write_card(
    attributes: Attributes,
    *,
    fix_notes: list[str] | None = None,
) -> tuple[Card, dict[str, int]]:
    facts = {
        "attributes": attributes.model_dump(mode="json"),
        "known_values": attributes.grounded_values(),
        "unknown_fields": attributes.unknown_fields(),
    }
    prompt = CARD_PROMPT + "\n\nДАНІ:\n" + json.dumps(facts, ensure_ascii=False, indent=1)
    if fix_notes:
        prompt += (
            "\n\nПОПЕРЕДНЯ ВЕРСІЯ ВІДХИЛЕНА ВАЛІДАТОРОМ. Виправ: \n- "
            + "\n- ".join(fix_notes)
        )
    payload, usage = await generate_json([{"text": prompt}], temperature=0.5)
    return parse_card(payload), usage
