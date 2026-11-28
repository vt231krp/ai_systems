import fs from "node:fs/promises";
import path from "node:path";
import { CARDS_DIR } from "./config";
import { costUsd, GeminiError, round, Usage } from "./gemini";
import { writeCard } from "./copywriter";
import { CardResult } from "./types";
import { fallback, validate } from "./validate";
import { extract } from "./vision";

export function cardPath(photoPath: string): string {
  return path.join(CARDS_DIR, `${path.parse(photoPath).name}.json`);
}

export async function loadResult(photoPath: string): Promise<CardResult | null> {
  try {
    const raw = await fs.readFile(cardPath(photoPath), "utf8");
    return JSON.parse(raw) as CardResult;
  } catch {
    return null;
  }
}

export async function saveResult(result: CardResult): Promise<void> {
  await fs.mkdir(CARDS_DIR, { recursive: true });
  await fs.writeFile(cardPath(result.photo), JSON.stringify(result, null, 2), "utf8");
}

export interface GenerateOptions {
  previous?: string[];
  offline?: boolean;
  save?: boolean;
}

export async function generate(photoPath: string, opts: GenerateOptions = {}): Promise<CardResult> {
  const { previous = [], offline = false, save = true } = opts;
  if (offline) {
    const cached = await loadResult(photoPath);
    if (!cached) throw new Error(`немає збереженої картки для ${path.basename(photoPath)} (offline)`);
    return cached;
  }

  const timings: Record<string, number> = {};
  const usage: Usage = { prompt: 0, output: 0 };
  let started = performance.now();

  const { attributes, usage: u1 } = await extract(photoPath);
  timings.vision_s = round((performance.now() - started) / 1000);
  usage.prompt += u1.prompt;
  usage.output += u1.output;

  started = performance.now();
  let { card, usage: u2 } = await writeCard(attributes);
  timings.copy_s = round((performance.now() - started) / 1000);
  usage.prompt += u2.prompt;
  usage.output += u2.output;

  let issues = validate(card, attributes, previous);
  let attempts = 1;
  const errors = issues.filter((i) => i.severity === "error");

  if (errors.length) {
    const notes = errors.slice(0, 6).map((e) => e.message);
    started = performance.now();
    const retry = await writeCard(attributes, notes);
    timings.retry_s = round((performance.now() - started) / 1000);
    usage.prompt += retry.usage.prompt;
    usage.output += retry.usage.output;
    attempts = 2;
    const retryIssues = validate(retry.card, attributes, previous);
    const retryErrors = retryIssues.filter((i) => i.severity === "error").length;
    if (retryErrors <= errors.length) {
      card = retry.card;
      issues = retryIssues;
    }
  }

  let fallbackUsed = false;
  if (issues.some((i) => i.severity === "error")) {
    card = fallback(card, attributes);
    issues = validate(card, attributes, previous);
    fallbackUsed = true;
  }

  const result: CardResult = {
    file: path.basename(photoPath),
    photo: path.basename(photoPath),
    attributes,
    card,
    validation: issues,
    fallback_used: fallbackUsed,
    attempts,
    timings,
    usage,
    cost_usd: costUsd(usage),
    provider: "gemini",
  };

  if (save) await saveResult(result);
  return result;
}

export { GeminiError };
