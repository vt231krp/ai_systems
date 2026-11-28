import "dotenv/config";
import path from "node:path";

export const ROOT = process.cwd(); // solution/
export const FIXTURES = path.join(ROOT, "fixtures");
export const PHOTOS = path.join(FIXTURES, "photos");
export const EVAL_PHOTOS = path.resolve(ROOT, "..", "evidence", "eval_photos");
export const CARDS_DIR = process.env.CARDGEN_CARDS_DIR
  ? path.resolve(process.env.CARDGEN_CARDS_DIR)
  : path.join(FIXTURES, "cards");
export const EVAL_DIR = path.join(ROOT, "eval");

export const API_KEY = process.env.GEMINI_API_KEY ?? "";
export const MODEL = process.env.CARDGEN_MODEL ?? "gemini-3.5-flash-lite";
export const VISION_MODEL = process.env.CARDGEN_VISION_MODEL ?? MODEL;
export const FALLBACK_MODELS = (process.env.CARDGEN_FALLBACKS ?? "gemini-3.6-flash")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);
export const THINKING_LEVEL = process.env.CARDGEN_THINKING ?? "low";
export const PORT = Number(process.env.PORT ?? 8000);

// Paid-tier estimate, USD per 1M tokens (oriented at Gemini Flash pricing).
export const PRICE_INPUT = 0.3;
export const PRICE_OUTPUT = 2.5;
