import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import type { CardResult } from "../shared/types";

export const EVAL = path.join(process.cwd(), "eval");
export const CARDS = process.env.CARDGEN_CARDS_DIR
  ? path.resolve(process.env.CARDGEN_CARDS_DIR)
  : path.join(process.cwd(), "fixtures", "cards");
export const EVAL_PHOTOS = path.resolve(process.cwd(), "..", "evidence", "eval_photos");

export interface Label {
  file: string;
  stem: string;
  category: string[];
  colors: string[];
  gender: string;
  materials: string[];
  brand: string[];
  note: string;
}

const CATEGORY_MAP: Record<string, string[]> = {
  кросівки: ["кросівк", "кед", "снікер", "sneaker"],
  рюкзак: ["рюкзак", "ранець", "backpack"],
  сумка: ["сумк", "bag"],
  кепка: ["кепк", "бейсболк", "cap"],
  худі: ["худі", "толстов", "hoodie"],
  куртка: ["куртк", "пуховик", "вітровк", "jacket"],
  футболка: ["футболк", "майк", "t-shirt", "tshirt"],
};

const COLOR_MAP: Record<string, string[]> = {
  black: ["чорн", "black"],
  white: ["біл", "білосніж", "white"],
  beige: ["беж", "крем", "молоч", "пісоч", "світло-коричн"],
  blue: ["син", "блакит", "голуб", "індиго", "navy", "blue"],
  grey: ["сір", "графіт", "grey", "gray"],
  red: ["червон", "red"],
  yellow: ["жовт", "yellow"],
  green: ["зелен", "green"],
  pink: ["рожев", "pink"],
  purple: ["фіолет", "бузков", "purple"],
  brown: ["коричн", "шоколад", "brown"],
};

export const BRANDS = [
  "nike", "adidas", "puma", "reebok", "new balance", "asics", "lacoste", "guess",
  "michael kors", "levis", "levi's", "zara", "h&m", "tommy hilfiger", "calvin klein",
  "vans", "converse", "jordan", "skechers", "polo sport", "under armour",
  "patrizia pepe", "furla", "coach", "marc jacobs", "diesel", "boss", "hugo boss",
];

const NUM_RE = /\d+(?:[.,]\d+)?/g;
const WORD_RE = /[\p{L}\p{N}'’\-]+/gu;

export function loadLabels(file = path.join(EVAL, "labels.csv")): Label[] {
  const rows = parse(fs.readFileSync(file, "utf8"), { columns: true, skip_empty_lines: true }) as Array<
    Record<string, string>
  >;
  return rows.map((row) => ({
    file: row.file,
    stem: path.parse(row.file).name,
    category: row.category.split("|").map((s) => s.trim()),
    colors: row.color_families.split("|").map((s) => s.trim()),
    gender: (row.gender || "unknown").trim() || "unknown",
    materials: (row.material_allowed || "")
      .split("|")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    brand: (row.brand || "")
      .split("|")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    note: row.note || "",
  }));
}

export function categoryFamily(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.toLowerCase();
  for (const [family, keys] of Object.entries(CATEGORY_MAP)) {
    if (keys.some((key) => text.includes(key))) return family;
  }
  return null;
}

export function colorFamilies(value: string | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!value) return out;
  const text = value.toLowerCase();
  for (const [family, keys] of Object.entries(COLOR_MAP)) {
    if (keys.some((key) => text.includes(key))) out.add(family);
  }
  return out;
}

export function jaccard(a: string, b: string, size = 3): number {
  const sh = (text: string) => {
    const words = text.toLowerCase().match(WORD_RE) ?? [];
    const set = new Set<string>();
    for (let i = 0; i + size <= words.length; i++) set.add(words.slice(i, i + size).join(" "));
    return set;
  };
  const sa = sh(a);
  const sb = sh(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const item of sa) if (sb.has(item)) inter++;
  return inter / (sa.size + sb.size - inter);
}

export function brandsMentioned(text: string): string[] {
  const low = text.toLowerCase();
  return BRANDS.filter((b) => new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(low));
}

export const numbersIn = (text: string): string[] => text.match(NUM_RE) ?? [];

export function loadCard(stem: string): CardResult | null {
  const file = path.join(CARDS, `${stem}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as CardResult;
}

export function cardText(card: { title: string; description: string; specs: Record<string, string>; alt_texts?: string[]; faq?: Array<{ q: string; a: string }> }): string {
  return [
    card.title,
    card.description,
    ...Object.values(card.specs ?? {}),
    ...(card.alt_texts ?? []),
    ...(card.faq ?? []).flatMap((f) => [f.q, f.a]),
  ].join(" ");
}

export function unsupportedMaterial(
  card: { specs: Record<string, string> },
  label: Label
): string | null {
  const materialEntry = Object.entries(card.specs ?? {}).find(([key]) => /матер|material/i.test(key));
  if (!materialEntry) return null;
  const material = materialEntry[1].toLowerCase();
  if (label.materials.some((token) => material.includes(token))) return null;
  return material;
}

export const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
