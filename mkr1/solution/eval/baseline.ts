/**
 * Baseline: one naive LLM prompt per photo (no attribute extraction, no validator).
 * The same external checks are applied, so the comparison is fair.
 *
 *   npm run eval:baseline
 */
import fs from "node:fs";
import path from "node:path";
import { stringify } from "csv-stringify/sync";
import { EVAL, EVAL_PHOTOS, brandsMentioned, categoryFamily, colorFamilies, loadLabels, numbersIn, round, unsupportedMaterial } from "./common";

import { generateJson } from "../shared/gemini";

const PROMPT = `Ти копірайтер інтернет-магазину. Подивись на фото товару і напиши картку українською.
Поверни JSON: {"title": "...", "description": "400-800 символів", "specs": {"Характеристика": "значення"}}
(4-6 характеристик).`;

async function naiveCard(photo: string) {
  const bytes = await fs.promises.readFile(photo);
  const { data } = await generateJson(
    [
      { text: PROMPT },
      { inline_data: { mime_type: "image/jpeg", data: bytes.toString("base64") } },
    ],
    { temperature: 0.6 }
  );
  return {
    title: String(data?.title ?? ""),
    description: String(data?.description ?? ""),
    specs: (data?.specs ?? {}) as Record<string, string>,
    alt_texts: [] as string[],
    faq: [] as Array<{ q: string; a: string }>,
  };
}

async function main() {
  const labels = loadLabels();
  const rows: Array<Record<string, string | number>> = [];
  let clean = 0;
  let catOk = 0;
  let colorOk = 0;
  let lengthOk = 0;

  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    const photo = path.join(EVAL_PHOTOS, label.file);
    const card = await naiveCard(photo);
    const text = [card.title, card.description, ...Object.values(card.specs)].join(" ");

    const wrongBrand = brandsMentioned(text).filter((b) => !label.brand.includes(b));
    const numbers = numbersIn(text);
    const materialIssue = unsupportedMaterial(card, label);
    const unsupported = wrongBrand.length > 0 || numbers.length > 0 || !!materialIssue;
    clean += Number(!unsupported);

    const cat = categoryFamily(text);
    const gtCategories = new Set(label.category.map((c) => categoryFamily(c)));
    const catHit = cat !== null && gtCategories.has(cat);
    catOk += Number(catHit);

    const colors = colorFamilies(text);
    const colorHit = label.colors.some((c) => colors.has(c));
    colorOk += Number(colorHit);

    const lenOk = card.title.length >= 30 && card.title.length <= 90 && card.description.length >= 350 && card.description.length <= 900;
    lengthOk += Number(lenOk);

    rows.push({
      file: label.file,
      title: card.title,
      title_len: card.title.length,
      desc_len: card.description.length,
      length_ok: Number(lenOk),
      category_ok: Number(catHit),
      color_ok: Number(colorHit),
      wrong_brands: wrongBrand.join(","),
      numbers: numbers.join(","),
      material_issue: materialIssue ?? "",
      unsupported: Number(unsupported),
    });
    console.log(`[${i + 1}/${labels.length}] ${label.file.padEnd(26)} unsupported=${Number(unsupported)}`);
  }

  const n = rows.length;
  const metrics = {
    n,
    category_accuracy: round(catOk / n),
    color_accuracy: round(colorOk / n),
    cards_without_unsupported_claims: round(clean / n),
    cards_with_unsupported_claims: n - clean,
    format_compliance: round(lengthOk / n),
  };
  fs.writeFileSync(path.join(EVAL, "baseline_cards.csv"), stringify(rows, { header: true }), "utf8");
  fs.writeFileSync(path.join(EVAL, "baseline_metrics.json"), JSON.stringify(metrics, null, 2), "utf8");
  console.log(JSON.stringify(metrics, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
