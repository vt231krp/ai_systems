/**
 * Generate cards for every photo in a folder (default: fixtures/photos).
 *
 *   npm run eval:gen -- --limit 18 --delay 2500
 */
import fs from "node:fs/promises";
import path from "node:path";
import { EVAL_PHOTOS } from "../shared/config";
import { writeCsv } from "../shared/exportCsv";
import { generate } from "../shared/pipeline";
import type { CardResult } from "../shared/types";

const args = process.argv.slice(2);
const arg = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};

const limit = arg("limit", 0);
const delay = arg("delay", 2500);
const dirArg = args.indexOf("--dir");
const dir = dirArg >= 0 ? args[dirArg + 1] : EVAL_PHOTOS;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let files = (await fs.readdir(dir)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
  if (limit) files = files.slice(0, limit);

  const results: CardResult[] = [];
  const previous: string[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = path.join(dir, files[i]);
    const started = performance.now();
    try {
      const result = await generate(file, { previous });
      results.push(result);
      previous.push(result.card.description);
      const errors = result.validation.filter((v) => v.severity === "error").length;
      console.log(
        `[${i + 1}/${files.length}] ${files[i].padEnd(28)} ${result.card.title.slice(0, 36).padEnd(36)} ` +
          `err=${errors} ${((performance.now() - started) / 1000).toFixed(1)}s`
      );
    } catch (err) {
      console.error(`[${i + 1}/${files.length}] ${files[i]} ПОМИЛКА ${err instanceof Error ? err.message : err}`);
    }
    if (i < files.length - 1) await sleep(delay);
  }

  await writeCsv(results, path.join("eval", "cards.csv"));
  const totalCost = results.reduce((sum, r) => sum + r.cost_usd, 0);
  const totalTime = results.reduce((sum, r) => sum + Object.values(r.timings).reduce((a, b) => a + b, 0), 0);
  const fallbacks = results.filter((r) => r.fallback_used).length;
  console.log(`\nГотово: ${results.length} карток -> eval/cards.csv`);
  console.log(`Час: ${totalTime.toFixed(1)} с · вартість: $${totalCost.toFixed(4)} · fallback: ${fallbacks}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
