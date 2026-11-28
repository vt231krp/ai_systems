export type Confidence = "high" | "medium" | "low" | "unknown";
export type Severity = "error" | "warning";

export interface Attribute {
  value: string | null;
  confidence: Confidence;
}

export interface Attributes {
  category: Attribute;
  gender: Attribute;
  color_primary: Attribute;
  color_secondary: Attribute;
  material: Attribute;
  style: Attribute;
  season: Attribute;
  pattern: Attribute;
  brand_visible: Attribute;
  details: string[];
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface Card {
  title: string;
  description: string;
  specs: Record<string, string>;
  seo_title: string;
  meta_description: string;
  alt_texts: string[];
  faq: FaqItem[];
}

export interface ValidationIssue {
  code: string;
  severity: Severity;
  message: string;
}

export interface CardResult {
  file: string;
  photo: string;
  attributes: Attributes;
  card: Card;
  validation: ValidationIssue[];
  fallback_used: boolean;
  attempts: number;
  timings: Record<string, number>;
  usage: { prompt: number; output: number };
  cost_usd: number;
  provider: string;
}

export const ATTRIBUTE_LABELS: Record<keyof Omit<Attributes, "details">, string> = {
  category: "Тип",
  gender: "Стать",
  color_primary: "Колір",
  color_secondary: "Другий колір",
  material: "Матеріал",
  style: "Стиль",
  season: "Сезон",
  pattern: "Візерунок",
  brand_visible: "Бренд",
};

export const ATTRIBUTE_KEYS = Object.keys(ATTRIBUTE_LABELS) as Array<keyof typeof ATTRIBUTE_LABELS>;

export function grounded(attr: Attribute | undefined): boolean {
  return !!attr?.value && (attr.confidence === "high" || attr.confidence === "medium");
}

export function groundedValues(a: Attributes): string[] {
  return ATTRIBUTE_KEYS.filter((k) => grounded(a[k])).map((k) => a[k].value as string).concat(a.details ?? []);
}

export function unknownFields(a: Attributes): string[] {
  return ATTRIBUTE_KEYS.filter((k) => !grounded(a[k])).map((k) => ATTRIBUTE_LABELS[k]);
}
