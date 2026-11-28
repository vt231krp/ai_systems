import { stringify } from "csv-stringify/sync";
import fs from "node:fs/promises";
import path from "node:path";
import { CardResult, unknownFields } from "./types";

export const CSV_FIELDS = [
  "file", "title", "description", "specs", "seo_title", "meta_description",
  "alt_texts", "faq", "attributes", "unknown_fields", "errors", "warnings",
  "attempts", "fallback", "cost_usd", "time_s",
];

export function toRows(results: CardResult[]) {
  return results.map((r) => ({
    file: path.basename(r.photo),
    title: r.card.title,
    description: r.card.description,
    specs: JSON.stringify(r.card.specs),
    seo_title: r.card.seo_title,
    meta_description: r.card.meta_description,
    alt_texts: r.card.alt_texts.join(" | "),
    faq: JSON.stringify(r.card.faq),
    attributes: JSON.stringify(r.attributes),
    unknown_fields: unknownFields(r.attributes).join(","),
    errors: r.validation.filter((v) => v.severity === "error").length,
    warnings: r.validation.filter((v) => v.severity === "warning").length,
    attempts: r.attempts,
    fallback: r.fallback_used,
    cost_usd: r.cost_usd,
    time_s: round(Object.values(r.timings).reduce((a, b) => a + b, 0)),
  }));
}

export async function writeCsv(results: CardResult[], file: string): Promise<void> {
  const csv = stringify(toRows(results), { header: true, columns: CSV_FIELDS });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, csv, "utf8");
}

const round = (n: number) => Math.round(n * 100) / 100;
