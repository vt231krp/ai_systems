import { generateJson, Usage } from "./gemini";
import { Attributes, Card, FaqItem, groundedValues, unknownFields } from "./types";

export const CARD_PROMPT = `Ти — копірайтер українського інтернет-магазину одягу та взуття.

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
- Перевір довжини перед відповіддю: title 30–90, seo_title 50–60, meta_description 145–160, description 400–800.`;

function cleanSpecs(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key && value) out[String(key).slice(0, 40)] = String(value).slice(0, 120);
  }
  return Object.fromEntries(Object.entries(out).slice(0, 8));
}

export function parseCard(payload: any): Card {
  let title = String(payload?.title ?? "").trim();
  if (title) title = title[0].toUpperCase() + title.slice(1);
  const faq: FaqItem[] = Array.isArray(payload?.faq)
    ? payload.faq
        .filter((x: any) => x && x.q && x.a)
        .slice(0, 4)
        .map((x: any) => ({ q: String(x.q).slice(0, 160), a: String(x.a).slice(0, 400) }))
    : [];
  const alt = Array.isArray(payload?.alt_texts)
    ? payload.alt_texts.filter(Boolean).slice(0, 4).map((a: any) => String(a).slice(0, 160))
    : [];
  return {
    title,
    description: String(payload?.description ?? "").trim(),
    specs: cleanSpecs(payload?.specs),
    seo_title: String(payload?.seo_title ?? "").trim(),
    meta_description: String(payload?.meta_description ?? "").trim(),
    alt_texts: alt,
    faq,
  };
}

export async function writeCard(
  attributes: Attributes,
  fixNotes: string[] = []
): Promise<{ card: Card; usage: Usage }> {
  const facts = {
    attributes,
    known_values: groundedValues(attributes),
    unknown_fields: unknownFields(attributes),
  };
  let prompt = `${CARD_PROMPT}\n\nДАНІ:\n${JSON.stringify(facts, null, 1)}`;
  if (fixNotes.length) {
    prompt += `\n\nПОПЕРЕДНЯ ВЕРСІЯ ВІДХИЛЕНА ВАЛІДАТОРОМ. Виправ: \n- ${fixNotes.join("\n- ")}`;
  }
  const { data, usage } = await generateJson([{ text: prompt }], { temperature: 0.5 });
  return { card: parseCard(data), usage };
}
