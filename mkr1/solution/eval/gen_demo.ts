/**
 * Generate cards for the six demo photos (so the demo page opens instantly).
 *
 *   npm run gen:demo
 */
import path from "node:path";
import { PHOTOS } from "../shared/config";
import { generate } from "../shared/pipeline";

const DEMO = [
  "demo_sneakers",
  "demo_hoodie",
  "demo_jacket",
  "demo_tshirt",
  "demo_backpack",
  "demo_shorts",
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  for (let i = 0; i < DEMO.length; i++) {
    const file = path.join(PHOTOS, `${DEMO[i]}.jpg`);
    const started = performance.now();
    const result = await generate(file, { save: true });
    const errors = result.validation.filter((v) => v.severity === "error").length;
    console.log(
      `[${i + 1}/${DEMO.length}] ${DEMO[i].padEnd(16)} ${result.card.title.slice(0, 42).padEnd(42)} ` +
        `err=${errors} ${((performance.now() - started) / 1000).toFixed(1)}s`
    );
    if (i < DEMO.length - 1) await sleep(2000);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
