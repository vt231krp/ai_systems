import fs from "node:fs/promises";
import path from "node:path";
import { generateJson, Usage } from "./gemini";
import { Attribute, Attributes, Confidence } from "./types";

const VISION_PROMPT = `You extract product attributes from a photo for a Ukrainian online store.

Return STRICT JSON with exactly these keys, each an object {"value": <string|null>, "confidence": "high"|"medium"|"low"|"unknown"}:
category, gender, color_primary, color_secondary, material, style, season, pattern, brand_visible.
Also return "details": [<short Ukrainian phrases for clearly visible parts>].

Hard rules:
- Extract ONLY what is clearly visible in the photo. Never guess.
- If a property is not visible or you are unsure, set "value": null and "confidence": "unknown".
- Material: only if the texture is clearly recognisable (шкіра, текстиль, поліестер, замша, хутро). Otherwise null.
- brand_visible: only if the brand name is printed/embroidered in LARGE, CLEARLY READABLE letters on the product.
  If you merely recognise a design, logo shape or a tiny label, or you are not 100% sure — use null with confidence "unknown". Never guess.
- gender: set a value ONLY when a person of that gender is clearly wearing the item on the photo.
  For flat product shots (item only, or on an invisible mannequin) always use null with confidence "unknown".
- season: only if the item itself implies it (puffer jacket, winter boots, shorts). Otherwise null.
- Values in Ukrainian, lowercase, short: "кросівки", "чоловічі", "жіночі", "унісекс", "чорний", "білий",
  "спортивний", "кежуал", "класичний", "літо", "демісезон", "зима", "однотонний", "принт".
- category is a plain product noun ("кросівки", "худі", "куртка", "рюкзак", "кепка", "футболка", "штани", "шорти").
- details examples: "шнурівка", "капюшон", "блискавка", "бічні кишені", "гумка на поясі", "логотип".
`;

const CONFUSABLES: Record<string, string> = {
  a: "а", c: "с", e: "е", i: "і", k: "к", o: "о", p: "р", x: "х", y: "у", t: "т", h: "н", b: "в",
};

/** "футболka" -> "футболка": repair Latin look-alikes mixed into Ukrainian words. */
export function fixMixed(text: string | null | undefined): string | null {
  if (!text) return null;
  if (!/[a-z]/i.test(text)) return text;
  return text
    .split(/\s+/)
    .map((word) => {
      const latin = [...word].filter((ch) => /[a-z]/i.test(ch)).length;
      const cyr = [...word].filter((ch) => /[а-яїієґ]/i.test(ch)).length;
      if (!latin || !cyr) return word;
      return [...word].map((ch) => CONFUSABLES[ch] ?? ch).join("");
    })
    .join(" ");
}

function parseAttr(payload: any, key: string): Attribute {
  const raw = payload?.[key];
  if (typeof raw === "string") {
    return { value: fixMixed(raw) || null, confidence: raw ? "medium" : "unknown" };
  }
  if (raw && typeof raw === "object") {
    const value = typeof raw.value === "string" && raw.value.trim() ? raw.value : null;
    let confidence: Confidence = (raw.confidence ?? (value ? "medium" : "unknown")) as Confidence;
    if (!["high", "medium", "low", "unknown"].includes(confidence)) confidence = "medium";
    return { value: fixMixed(value), confidence };
  }
  return { value: null, confidence: "unknown" };
}

export function parseAttributes(payload: any): Attributes {
  const details = Array.isArray(payload?.details)
    ? payload.details.filter((d: unknown) => typeof d === "string" && d).slice(0, 8)
    : [];
  return {
    category: parseAttr(payload, "category"),
    gender: parseAttr(payload, "gender"),
    color_primary: parseAttr(payload, "color_primary"),
    color_secondary: parseAttr(payload, "color_secondary"),
    material: parseAttr(payload, "material"),
    style: parseAttr(payload, "style"),
    season: parseAttr(payload, "season"),
    pattern: parseAttr(payload, "pattern"),
    brand_visible: parseAttr(payload, "brand_visible"),
    details,
  };
}

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function extract(photoPath: string): Promise<{ attributes: Attributes; usage: Usage }> {
  const bytes = await fs.readFile(photoPath);
  const mime = MIME[path.extname(photoPath).toLowerCase()] ?? "image/jpeg";
  const { data, usage } = await generateJson(
    [
      { text: VISION_PROMPT },
      { inline_data: { mime_type: mime, data: bytes.toString("base64") } },
    ],
    { temperature: 0.1 }
  );
  return { attributes: parseAttributes(data), usage };
}
