"""Step 3: guardrails. The model writes, the validator decides what survives."""

from __future__ import annotations

import re

from .models import Attributes, Card, ValidationIssue

BANNED = [
    "100%", "гарант", "найкращ", "унікальн", "лікує", "схудн", "оригінал",
    "преміум якість", "безкоштовн", "акція", "хіт продаж", "топ якість",
]

KNOWN_BRANDS = [
    "nike", "adidas", "puma", "reebok", "new balance", "asics", "lacoste",
    "under armour", "guess", "michael kors", "levis", "levi's", "zara", "h&m",
    "tommy hilfiger", "calvin klein", "vans", "converse", "jordan", "skechers",
]

NUM_RE = re.compile(r"\d+(?:[.,]\d+)?")


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower().replace("’", "'")).strip()


def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[\w'’\-]+", _norm(text)) if len(t) > 2}


def _shingles(text: str, size: int = 3) -> set[str]:
    words = re.findall(r"[\w'’\-]+", _norm(text))
    return {" ".join(words[i : i + size]) for i in range(max(0, len(words) - size + 1))}


def jaccard(a: str, b: str) -> float:
    sa, sb = _shingles(a), _shingles(b)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def _texts(card: Card) -> list[str]:
    parts = [card.title, card.description, card.seo_title, card.meta_description]
    parts += card.alt_texts
    for item in card.faq:
        parts += [item.q, item.a]
    return [p for p in parts if p]


def validate(
    card: Card,
    attributes: Attributes,
    previous_descriptions: list[str] | None = None,
) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []
    previous_descriptions = previous_descriptions or []

    def add(code: str, severity: str, message: str) -> None:
        issues.append(ValidationIssue(code=code, severity=severity, message=message))  # type: ignore[arg-type]

    # --- lengths ---
    if not (30 <= len(card.title) <= 90):
        add("title_length", "error", f"Назва {len(card.title)} символів (треба 30–90)")
    if not (350 <= len(card.description) <= 900):
        add("description_length", "error", f"Опис {len(card.description)} символів (треба 350–900)")
    if not (40 <= len(card.seo_title) <= 65):
        add("seo_title_length", "warning", f"SEO-title {len(card.seo_title)} символів (треба 40–65)")
    if not (130 <= len(card.meta_description) <= 175):
        add("meta_length", "warning", f"Meta description {len(card.meta_description)} символів (треба 130–175)")
    if len(card.alt_texts) < 3:
        add("alt_count", "error", f"Alt-текстів {len(card.alt_texts)} (треба 3)")
    if len(card.faq) < 3:
        add("faq_count", "error", f"Питань у FAQ {len(card.faq)} (треба 3)")
    if not (4 <= len(card.specs) <= 8):
        add("specs_count", "warning", f"Характеристик {len(card.specs)} (треба 4–8)")

    # --- banned marketing claims ---
    joined = " ".join(_texts(card)).lower()
    for phrase in BANNED:
        if phrase in joined:
            add("banned_claim", "error", f"Заборонене формулювання: «{phrase}»")

    # --- invented numbers ---
    allowed_numbers: set[str] = set()
    for value in attributes.grounded_values():
        allowed_numbers |= set(NUM_RE.findall(value))
    for text in _texts(card) + list(card.specs.values()):
        for number in NUM_RE.findall(text):
            if number not in allowed_numbers:
                add("invented_number", "error", f"Вигадане число «{number}» — його немає у фактах")
                break

    # --- invented brand ---
    brand = (attributes.brand_visible.value or "").lower()
    if not attributes.brand_visible.grounded():
        for name in KNOWN_BRANDS:
            if re.search(rf"\b{re.escape(name)}\b", joined):
                add("invented_brand", "error", f"Згадано бренд «{name}», якого не видно на фото")
                break

    # --- spec grounding: every token must exist in the visible facts ---
    allowed_tokens: set[str] = set()
    for value in attributes.grounded_values():
        allowed_tokens |= _tokens(value)
    allowed_tokens |= _tokens(brand)
    for key, value in card.specs.items():
        unknown = {t for t in _tokens(value) if t not in allowed_tokens}
        if unknown:
            add(
                "ungrounded_spec",
                "error",
                f"Характеристика «{key}: {value}» містить невідоме: {', '.join(sorted(unknown))}",
            )
        if key.lower() in {"матеріал", "material"} and not attributes.material.grounded():
            add("invented_material", "error", "Матеріал згадано, хоча на фото його не видно")

    # --- uniqueness across the batch ---
    for prev in previous_descriptions:
        score = jaccard(card.description, prev)
        if score > 0.7:
            add("too_similar", "error", f"Опис занадто схожий на інший товар (Jaccard {score:.2f})")
            break

    return issues


def fallback(card: Card, attributes: Attributes) -> Card:
    """Deterministic repair: keep only grounded facts, never invent anything."""
    def value(name: str) -> str | None:
        attr = getattr(attributes, name)
        return attr.value if attr.grounded() else None

    category = value("category") or "товар"
    gender = value("gender")
    color = value("color_primary")
    style = value("style")
    season = value("season")
    pattern = value("pattern")
    details = [d for d in attributes.details if d][:4]

    parts = [category.capitalize()]
    if gender:
        parts.append(gender)
    if color:
        parts.append(color)
    title = " ".join(parts)
    if len(title) < 30:
        title = f"{title} {('з деталями: ' + ', '.join(details[:2])) if details else '— практична модель на щодень'}"
    title = title[:90]

    sentences = [f"{title}."]
    if details:
        sentences.append(f"Особливості моделі: {', '.join(details)}.")
    if style:
        sentences.append(f"Стиль — {style}, добре поєднується з повсякденним гардеробом.")
    if season:
        sentences.append(f"Сезон: {season}.")
    if pattern:
        sentences.append(f"Візерунок: {pattern}.")
    sentences.append(
        "Догляд — згідно з рекомендаціями на ярлику виробника: делікатне прання або "
        "сухе чищення залежно від матеріалу, без агресивних засобів."
    )
    sentences.append(
        "Перед замовленням зверніть увагу на таблицю розмірів у картці товару: "
        "вона допоможе вибрати відповідний варіант."
    )
    description = " ".join(sentences)[:880]

    specs: dict[str, str] = {}
    for key, val in {
        "Тип": category,
        "Стать": gender,
        "Колір": color,
        "Стиль": style,
        "Сезон": season,
        "Візерунок": pattern,
    }.items():
        if val:
            specs[key] = val

    seo_title = f"{title} — купити в Україні"[:65]
    while len(seo_title) < 40:
        seo_title += " · доставка"
    meta = (
        f"{title}. {', '.join(filter(None, [style, season, color]))}. "
        "Детальні характеристики та таблиця розмірів у картці товару."
    )[:175]
    while len(meta) < 130:
        meta += " Доставка по Україні."

    return Card(
        title=title,
        description=description,
        specs=specs,
        seo_title=seo_title,
        meta_description=meta,
        alt_texts=[
            f"{title} — загальний вигляд",
            f"{title} — вигляд спереду",
            f"{title} — деталі моделі",
        ],
        faq=[
            {"q": "Чи можна повернути товар?", "a": "Так, протягом двох тижнів згідно із законодавством."},
            {"q": "Як доглядати?", "a": "Дотримуйтесь інструкцій на ярлику виробника."},
            {"q": "Як вибрати розмір?", "a": "Орієнтуйтесь на таблицю розмірів у картці товару."},
        ],
    )
