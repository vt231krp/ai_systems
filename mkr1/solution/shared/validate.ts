import { ATTRIBUTE_KEYS, Attributes, Card, ValidationIssue, grounded } from "./types";

const BANNED = [
  "100%", "гарант", "найкращ", "унікальн", "лікує", "схудн", "оригінал",
  "преміум якість", "безкоштовн", "акція", "хіт продаж", "топ якість",
];

const KNOWN_BRANDS = [
  "nike", "adidas", "puma", "reebok", "new balance", "asics", "lacoste",
  "under armour", "guess", "michael kors", "levis", "levi's", "zara", "h&m",
  "tommy hilfiger", "calvin klein", "vans", "converse", "jordan", "skechers",
  "patrizia pepe", "furla", "coach", "marc jacobs", "diesel", "boss", "hugo boss",
];

const NUM_RE = /\d+(?:[.,]\d+)?/g;
const WORD_RE = /[\p{L}\p{N}'’\-]+/gu;

const norm = (text: string) => text.toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();

const tokens = (text: string): Set<string> =>
  new Set((norm(text).match(WORD_RE) ?? []).filter((t) => t.length > 2));

function shingles(text: string, size = 3): Set<string> {
  const words = norm(text).match(WORD_RE) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + size <= words.length; i++) out.add(words.slice(i, i + size).join(" "));
  return out;
}

export function jaccard(a: string, b: string): number {
  const sa = shingles(a);
  const sb = shingles(b);
  if (!sa.size || !sb.size) return 0;
  let intersection = 0;
  for (const item of sa) if (sb.has(item)) intersection++;
  return intersection / (sa.size + sb.size - intersection);
}

function texts(card: Card): string[] {
  return [
    card.title,
    card.description,
    card.seo_title,
    card.meta_description,
    ...card.alt_texts,
    ...card.faq.flatMap((f) => [f.q, f.a]),
  ].filter(Boolean);
}

export function validate(card: Card, attributes: Attributes, previous: string[] = []): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (code: string, severity: "error" | "warning", message: string) =>
    issues.push({ code, severity, message });

  // lengths
  if (card.title.length < 30 || card.title.length > 90)
    add("title_length", "error", `Назва ${card.title.length} символів (треба 30–90)`);
  if (card.description.length < 350 || card.description.length > 900)
    add("description_length", "error", `Опис ${card.description.length} символів (треба 350–900)`);
  if (card.seo_title.length < 40 || card.seo_title.length > 65)
    add("seo_title_length", "warning", `SEO-title ${card.seo_title.length} символів (треба 40–65)`);
  if (card.meta_description.length < 130 || card.meta_description.length > 175)
    add("meta_length", "warning", `Meta description ${card.meta_description.length} символів (треба 130–175)`);
  if (card.alt_texts.length < 3)
    add("alt_count", "error", `Alt-текстів ${card.alt_texts.length} (треба 3)`);
  if (card.faq.length < 3)
    add("faq_count", "error", `Питань у FAQ ${card.faq.length} (треба 3)`);
  const specsCount = Object.keys(card.specs).length;
  if (specsCount < 4 || specsCount > 8)
    add("specs_count", "warning", `Характеристик ${specsCount} (треба 4–8)`);

  const joined = texts(card).join(" ").toLowerCase();

  // banned marketing claims
  for (const phrase of BANNED) {
    if (joined.includes(phrase)) add("banned_claim", "error", `Заборонене формулювання: «${phrase}»`);
  }

  // invented numbers
  const allowedNumbers = new Set<string>();
  for (const key of ATTRIBUTE_KEYS) {
    const attr = attributes[key];
    if (grounded(attr) && attr.value) (attr.value.match(NUM_RE) ?? []).forEach((n) => allowedNumbers.add(n));
  }
  for (const detail of attributes.details ?? []) (detail.match(NUM_RE) ?? []).forEach((n) => allowedNumbers.add(n));
  for (const text of [...texts(card), ...Object.values(card.specs)]) {
    const found = text.match(NUM_RE) ?? [];
    const bad = found.find((n) => !allowedNumbers.has(n));
    if (bad) {
      add("invented_number", "error", `Вигадане число «${bad}» — його немає у фактах`);
      break;
    }
  }

  // invented brand
  const brand = grounded(attributes.brand_visible) ? (attributes.brand_visible.value ?? "").toLowerCase() : "";
  if (!grounded(attributes.brand_visible)) {
    const hit = KNOWN_BRANDS.find((name) => new RegExp(`\\b${escapeRegExp(name)}\\b`, "i").test(joined));
    if (hit) add("invented_brand", "error", `Згадано бренд «${hit}», якого не видно на фото`);
  }

  // spec grounding
  const allowedTokens = new Set<string>();
  for (const key of ATTRIBUTE_KEYS) {
    const attr = attributes[key];
    if (grounded(attr) && attr.value) tokens(attr.value).forEach((t) => allowedTokens.add(t));
  }
  for (const detail of attributes.details ?? []) tokens(detail).forEach((t) => allowedTokens.add(t));
  tokens(brand).forEach((t) => allowedTokens.add(t));

  for (const [key, value] of Object.entries(card.specs)) {
    const unknown = [...tokens(value)].filter((t) => !allowedTokens.has(t));
    if (unknown.length) {
      add("ungrounded_spec", "error", `Характеристика «${key}: ${value}» містить невідоме: ${unknown.sort().join(", ")}`);
    }
    if (/матер|material/i.test(key) && !grounded(attributes.material)) {
      add("invented_material", "error", "Матеріал згадано, хоча на фото його не видно");
    }
  }

  // uniqueness
  for (const prev of previous) {
    const score = jaccard(card.description, prev);
    if (score > 0.7) {
      add("too_similar", "error", `Опис занадто схожий на інший товар (Jaccard ${score.toFixed(2)})`);
      break;
    }
  }

  return issues;
}

export function fallback(_card: Card, attributes: Attributes): Card {
  const value = (key: keyof Attributes): string | null => {
    const attr = attributes[key];
    if (attr && typeof attr === "object" && "value" in attr && grounded(attr)) return attr.value as string;
    return null;
  };

  const category = value("category") ?? "товар";
  const gender = value("gender");
  const color = value("color_primary");
  const style = value("style");
  const season = value("season");
  const pattern = value("pattern");
  const details = (attributes.details ?? []).slice(0, 4);

  // comma-separated parts avoid Ukrainian gender/number agreement errors
  const titleParts = [capitalize(category)];
  if (gender) titleParts.push(gender);
  if (color) titleParts.push(`колір ${color}`);
  let title = titleParts.filter(Boolean).join(", ");
  if (title.length < 30) {
    title += details.length ? ` — ${details.slice(0, 2).join(", ")}` : " — практична модель на щодень";
  }
  title = title.slice(0, 90);

  const sentences = [`${title}.`];
  if (details.length) sentences.push(`Особливості моделі: ${details.join(", ")}.`);
  if (style) sentences.push(`Стиль — ${style}, добре поєднується з повсякденним гардеробом.`);
  if (season) sentences.push(`Сезон: ${season}.`);
  if (pattern) sentences.push(`Візерунок: ${pattern}.`);
  sentences.push(
    "Догляд — згідно з рекомендаціями на ярлику виробника: делікатне прання або сухе чищення залежно від матеріалу, без агресивних засобів."
  );
  sentences.push(
    "Перед замовленням зверніть увагу на таблицю розмірів у картці товару: вона допоможе вибрати відповідний варіант."
  );
  const description = sentences.join(" ").slice(0, 880);

  const specs: Record<string, string> = {};
  const mapping: Array<[string, string | null]> = [
    ["Тип", category],
    ["Стать", gender],
    ["Колір", color],
    ["Стиль", style],
    ["Сезон", season],
    ["Візерунок", pattern],
  ];
  for (const [key, val] of mapping) if (val) specs[key] = val;

  let seo = `${title} — купити в Україні`.slice(0, 65);
  while (seo.length < 40) seo += " · доставка";

  let meta = `${title}. ${[style, season, color].filter(Boolean).join(", ")}. Детальні характеристики та таблиця розмірів у картці товару.`.slice(0, 175);
  while (meta.length < 130) meta += " Доставка по Україні.";

  return {
    title,
    description,
    specs,
    seo_title: seo,
    meta_description: meta,
    alt_texts: [
      `${title} — загальний вигляд`,
      `${title} — вигляд спереду`,
      `${title} — деталі моделі`,
    ],
    faq: [
      { q: "Чи можна повернути товар?", a: "Так, протягом двох тижнів згідно із законодавством." },
      { q: "Як доглядати?", a: "Дотримуйтесь інструкцій на ярлику виробника." },
      { q: "Як вибрати розмір?", a: "Орієнтуйтесь на таблицю розмірів у картці товару." },
    ],
  };
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
