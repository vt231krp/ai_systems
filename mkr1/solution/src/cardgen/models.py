"""Typed models for attributes, cards, validation and results."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Confidence = Literal["high", "medium", "low", "unknown"]
Severity = Literal["error", "warning"]


class Attribute(BaseModel):
    value: str | None = None
    confidence: Confidence = "unknown"

    def grounded(self) -> bool:
        # "low" is treated as not grounded on purpose: the copywriter must not
        # build claims on a guess, that is exactly how hallucinations appear.
        return bool(self.value) and self.confidence in {"high", "medium"}


class Attributes(BaseModel):
    """What the model actually sees on the photo, with per-field confidence."""

    category: Attribute = Attribute()
    gender: Attribute = Attribute()
    color_primary: Attribute = Attribute()
    color_secondary: Attribute = Attribute()
    material: Attribute = Attribute()
    style: Attribute = Attribute()
    season: Attribute = Attribute()
    pattern: Attribute = Attribute()
    details: list[str] = Field(default_factory=list)
    brand_visible: Attribute = Attribute()

    def grounded_values(self) -> list[str]:
        values: list[str] = []
        for name in (
            "category", "gender", "color_primary", "color_secondary",
            "material", "style", "season", "pattern", "brand_visible",
        ):
            attr: Attribute = getattr(self, name)
            if attr.grounded():
                values.append(attr.value or "")
        values += [d for d in self.details if d]
        return values

    def unknown_fields(self) -> list[str]:
        names = (
            "category", "gender", "color_primary", "color_secondary",
            "material", "style", "season", "pattern", "brand_visible",
        )
        return [n for n in names if not getattr(self, n).grounded()]


class FaqItem(BaseModel):
    q: str
    a: str


class Card(BaseModel):
    title: str
    description: str
    specs: dict[str, str] = Field(default_factory=dict)
    seo_title: str = ""
    meta_description: str = ""
    alt_texts: list[str] = Field(default_factory=list)
    faq: list[FaqItem] = Field(default_factory=list)


class ValidationIssue(BaseModel):
    code: str
    severity: Severity
    message: str


class CardResult(BaseModel):
    photo: str
    attributes: Attributes
    card: Card
    validation: list[ValidationIssue] = Field(default_factory=list)
    fallback_used: bool = False
    attempts: int = 1
    timings: dict[str, float] = Field(default_factory=dict)
    usage: dict[str, int] = Field(default_factory=dict)
    cost_usd: float = 0.0
    provider: str = "gemini"

    def errors(self) -> list[ValidationIssue]:
        return [v for v in self.validation if v.severity == "error"]
