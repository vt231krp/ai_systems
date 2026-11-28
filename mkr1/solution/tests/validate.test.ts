import { describe, expect, it } from "vitest";
import type { Attributes, Card } from "../shared/types";
import { fallback, jaccard, validate } from "../shared/validate";

const attr = (value: string | null, confidence: "high" | "medium" | "low" | "unknown" = "high") => ({
  value,
  confidence,
});

function attrs(overrides: Partial<Attributes> = {}): Attributes {
  return {
    category: attr("кросівки"),
    gender: attr(null, "unknown"),
    color_primary: attr("білий"),
    color_secondary: attr(null, "unknown"),
    material: attr(null, "unknown"),
    style: attr("кежуал", "medium"),
    season: attr("демісезон", "medium"),
    pattern: attr(null, "unknown"),
    brand_visible: attr(null, "unknown"),
    details: ["шнурівка"],
    ...overrides,
  };
}

function goodCard(overrides: Partial<Card> = {}): Card {
  return {
    title: "Білі кросівки кежуал зі шнурівкою",
    description:
      "Білі кросівки у кежуал стилі зі шнурівкою. Демісезонна модель добре поєднується з повсякденним гардеробом. " +
      "Догляд — згідно з рекомендаціями на ярлику виробника, без агресивних засобів. " +
      "Перед замовленням зверніть увагу на таблицю розмірів у картці товару. " +
      "Модель має зручну посадку, невелику вагу та підходить для щоденного носіння у місті й на прогулянці.",
    specs: { Тип: "кросівки", Колір: "білий", Стиль: "кежуал", Сезон: "демісезон" },
    seo_title: "Білі кросівки кежуал зі шнурівкою — купити в Україні",
    meta_description:
      "Білі кросівки у кежуал стилі зі шнурівкою, демісезонна модель. Детальні характеристики, склад і таблиця розмірів — у картці товару на сайті.",
    alt_texts: ["Білі кросівки — вигляд спереду", "Білі кросівки — збоку", "Білі кросівки — деталі"],
    faq: [
      { q: "Як доглядати?", a: "За інструкцією на ярлику." },
      { q: "Як доглядати?", a: "За інструкцією на ярлику." },
      { q: "Як доглядати?", a: "За інструкцією на ярлику." },
    ],
    ...overrides,
  };
}

const errorCodes = (card: Card, attributes: Attributes) =>
  validate(card, attributes).filter((i) => i.severity === "error").map((i) => i.code);

describe("validator", () => {
  it("passes a clean card", () => {
    expect(errorCodes(goodCard(), attrs())).toEqual([]);
  });

  it("treats low confidence as not grounded", () => {
    expect(validate(goodCard({ specs: { ...goodCard().specs, Матеріал: "шкіра" } }), attrs({ material: attr("шкіра", "low") })).map((i) => i.code)).toContain("invented_material");
  });

  it("catches an invented number", () => {
    const card = goodCard({ description: goodCard().description + " Термін доставки 30 днів." });
    expect(errorCodes(card, attrs())).toContain("invented_number");
  });

  it("catches an invented brand", () => {
    expect(errorCodes(goodCard({ title: "Кросівки Nike білі кежуал зі шнурівкою" }), attrs())).toContain("invented_brand");
  });

  it("catches material that is not visible", () => {
    const card = goodCard({ specs: { ...goodCard().specs, Матеріал: "натуральна шкіра" } });
    expect(errorCodes(card, attrs())).toContain("invented_material");
  });

  it("catches banned marketing claims", () => {
    const card = goodCard({ description: goodCard().description + " Гарантія якості 100%." });
    expect(errorCodes(card, attrs())).toContain("banned_claim");
  });

  it("catches duplicate descriptions", () => {
    const card = goodCard();
    const codes = validate(card, attrs(), [card.description]).map((i) => i.code);
    expect(codes).toContain("too_similar");
  });

  it("fallback always produces a valid card", () => {
    const broken: Card = { ...goodCard(), title: "x", description: "коротко", specs: { Матеріал: "шкіра" } };
    const repaired = fallback(broken, attrs());
    expect(errorCodes(repaired, attrs())).toEqual([]);
    expect(repaired.description.length).toBeGreaterThan(300);
  });

  it("jaccard detects similarity", () => {
    const a = "білі кросівки кежуал зі шнурівкою для повсякденного носіння";
    expect(jaccard(a, a)).toBeGreaterThan(0.9);
  });
});
