"""Tests for the anti-hallucination guardrails."""

from __future__ import annotations

from cardgen.models import Attribute, Attributes, Card, FaqItem
from cardgen.validate import fallback, jaccard, validate


def attrs(**kwargs) -> Attributes:
    base = {
        "category": Attribute(value="кросівки", confidence="high"),
        "gender": Attribute(value=None, confidence="unknown"),
        "color_primary": Attribute(value="білий", confidence="high"),
        "material": Attribute(value=None, confidence="unknown"),
        "style": Attribute(value="кежуал", confidence="medium"),
        "season": Attribute(value="демісезон", confidence="medium"),
        "details": ["шнурівка"],
    }
    base.update(kwargs)
    return Attributes(**base)


def good_card(**kwargs) -> Card:
    data = dict(
        title="Білі кросівки кежуал зі шнурівкою",
        description=(
            "Білі кросівки у кежуал стилі зі шнурівкою. "
            "Демісезонна модель добре поєднується з повсякденним гардеробом. "
            "Догляд — згідно з рекомендаціями на ярлику виробника, без агресивних засобів. "
            "Перед замовленням зверніть увагу на таблицю розмірів у картці товару. "
            "Модель має зручну посадку, невелику вагу та підходить для щоденного носіння у місті й на прогулянці."
        ),
        specs={"Тип": "кросівки", "Колір": "білий", "Стиль": "кежуал", "Сезон": "демісезон"},
        seo_title="Білі кросівки кежуал зі шнурівкою — купити в Україні",
        meta_description=(
            "Білі кросівки у кежуал стилі зі шнурівкою, демісезонна модель. "
            "Детальні характеристики, склад і таблиця розмірів — у картці товару на сайті."
        ),
        alt_texts=["Білі кросівки — вигляд спереду", "Білі кросівки — збоку", "Білі кросівки — деталі"],
        faq=[FaqItem(q="Як доглядати?", a="За інструкцією на ярлику.")] * 3,
    )
    data.update(kwargs)
    return Card(**data)


def errors(card: Card, attributes: Attributes) -> list[str]:
    return [i.code for i in validate(card, attributes) if i.severity == "error"]


def test_clean_card_passes():
    assert errors(good_card(), attrs()) == []


def test_low_confidence_is_not_grounded():
    assert not Attribute(value="замша", confidence="low").grounded()
    assert Attribute(value="замша", confidence="medium").grounded()


def test_invented_number_is_caught():
    card = good_card(description=good_card().description + " Термін доставки 30 днів.")
    assert "invented_number" in errors(card, attrs())


def test_invented_brand_is_caught():
    card = good_card(title="Кросівки Nike білі кежуал зі шнурівкою")
    assert "invented_brand" in errors(card, attrs())


def test_material_is_caught_when_not_visible():
    card = good_card(specs={**good_card().specs, "Матеріал": "натуральна шкіра"})
    assert "invented_material" in errors(card, attrs())


def test_banned_claim_is_caught():
    card = good_card(description=good_card().description + " Гарантія якості 100%.")
    assert "banned_claim" in errors(card, attrs())


def test_duplicate_descriptions_are_caught():
    card = good_card()
    issues = validate(card, attrs(), previous_descriptions=[card.description])
    assert "too_similar" in [i.code for i in issues]


def test_fallback_always_produces_a_valid_card():
    broken = Card(title="x", description="коротко", specs={"Матеріал": "шкіра"})
    repaired = fallback(broken, attrs())
    assert not [i for i in validate(repaired, attrs()) if i.severity == "error"]
    assert repaired.title and len(repaired.description) > 300


def test_jaccard_detects_similarity():
    a = "білі кросівки кежуал зі шнурівкою для повсякденного носіння"
    b = "білі кросівки кежуал зі шнурівкою для повсякденного носіння"
    assert jaccard(a, b) > 0.9
