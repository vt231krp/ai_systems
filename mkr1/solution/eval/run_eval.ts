/**
 * Evaluate CardGen against the hand-labelled set (eval/labels.csv).
 * Writes eval/results.csv and eval/metrics.json.
 */
import fs from "node:fs";
import path from "node:path";
import { stringify } from "csv-stringify/sync";
import { EVAL, jaccard, loadCard, loadLabels, brandsMentioned, numbersIn, unsupportedMaterial, categoryFamily, colorFamilies, round } from "./common";

function main() {
  const labels = loadLabels();
  const rows: Array<Record<string, string | number>> = [];

  let catOk = 0;
  let colorOk = 0;
  let genderDet = 0;
  let genderCorrect = 0;
  let genderOverclaims = 0;
  let clean = 0;
  let validatorPass = 0;
  let fallbacks = 0;
  const times: number[] = [];
  const costs: number[] = [];
  const descriptions: string[] = [];

  for (const label of labels) {
    const card = loadCard(label.stem);
    if (!card) {
      console.warn(`[warn] немає картки для ${label.stem}`);
      continue;
    }
    const attrs = card.attributes;
    const body = card.card;

    const modelCategory = categoryFamily(attrs.category?.value);
    const gtCategories = new Set(label.category.map((c) => categoryFamily(c)));
    const catHit = modelCategory !== null && gtCategories.has(modelCategory);
    catOk += Number(catHit);

    const modelColors = colorFamilies(attrs.color_primary?.value);
    const colorHit = label.colors.some((c) => modelColors.has(c));
    colorOk += Number(colorHit);

    const modelGender = attrs.gender?.confidence && ["high", "medium"].includes(attrs.gender.confidence) && attrs.gender.value ? attrs.gender.value : "";
    if (label.gender !== "unknown") {
      genderDet++;
      genderCorrect += Number(!!modelGender && modelGender === label.gender);
    } else if (modelGender) {
      genderOverclaims++;
    }

    const text = [
      body.title,
      body.description,
      ...Object.values(body.specs ?? {}),
      ...(body.alt_texts ?? []),
      ...(body.faq ?? []).flatMap((f) => [f.q, f.a]),
    ].join(" ");

    const wrongBrand = brandsMentioned(text).filter((b) => !label.brand.includes(b));
    const numbers = numbersIn(text);
    const materialIssue = unsupportedMaterial(body, label);
    const unsupported = wrongBrand.length > 0 || numbers.length > 0 || !!materialIssue;
    clean += Number(!unsupported);

    const errors = card.validation.filter((v) => v.severity === "error");
    validatorPass += Number(errors.length === 0);
    fallbacks += Number(card.fallback_used);

    const t = Object.values(card.timings ?? {}).reduce((a, b) => a + b, 0);
    times.push(t);
    costs.push(card.cost_usd ?? 0);
    descriptions.push(body.description ?? "");

    rows.push({
      file: label.file,
      category_gt: label.category.join("/"),
      category_model: attrs.category?.value ?? "",
      category_ok: Number(catHit),
      color_gt: label.colors.join("/"),
      color_model: attrs.color_primary?.value ?? "",
      color_ok: Number(colorHit),
      gender_gt: label.gender,
      gender_model: modelGender,
      brand_wrong: wrongBrand.join(","),
      numbers: numbers.join(","),
      material_issue: materialIssue ?? "",
      unsupported: Number(unsupported),
      validator_pass: Number(errors.length === 0),
      fallback: Number(card.fallback_used),
      time_s: round(t, 2),
      cost_usd: card.cost_usd ?? 0,
    });
  }

  const n = rows.length;
  const pairs: number[] = [];
  for (let i = 0; i < descriptions.length; i++)
    for (let j = i + 1; j < descriptions.length; j++) pairs.push(jaccard(descriptions[i], descriptions[j]));

  const sortedTimes = [...times].sort((a, b) => a - b);
  const metrics = {
    n,
    category_accuracy: round(catOk / n),
    color_accuracy: round(colorOk / n),
    gender_accuracy_on_determinate: genderDet ? round(genderCorrect / genderDet) : null,
    gender_overclaim_rate_on_ambiguous: n - genderDet ? round(genderOverclaims / (n - genderDet)) : null,
    cards_without_unsupported_claims: round(clean / n),
    validator_pass_rate: round(validatorPass / n),
    fallback_rate: round(fallbacks / n),
    uniqueness_mean_jaccard: round(pairs.reduce((a, b) => a + b, 0) / pairs.length),
    uniqueness_max_jaccard: round(Math.max(...pairs)),
    mean_time_s: round(times.reduce((a, b) => a + b, 0) / n, 2),
    median_time_s: round(sortedTimes[Math.floor(n / 2)], 2),
    total_cost_usd: round(costs.reduce((a, b) => a + b, 0), 4),
    cost_per_card_usd: round(costs.reduce((a, b) => a + b, 0) / n, 5),
  };

  fs.writeFileSync(path.join(EVAL, "results.csv"), stringify(rows, { header: true }), "utf8");
  fs.writeFileSync(path.join(EVAL, "metrics.json"), JSON.stringify(metrics, null, 2), "utf8");
  console.log(JSON.stringify(metrics, null, 2));
  console.log(`\n-> eval/results.csv`);
}

main();
