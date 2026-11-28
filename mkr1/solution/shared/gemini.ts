import { API_KEY, FALLBACK_MODELS, MODEL, PRICE_INPUT, PRICE_OUTPUT, THINKING_LEVEL } from "./config";

export type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

export interface Usage {
  prompt: number;
  output: number;
}

export class GeminiError extends Error {}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { code?: number; message?: string };
}

export async function generateJson(
  parts: Part[],
  opts: { model?: string; temperature?: number; attempts?: number } = {}
): Promise<{ data: any; usage: Usage }> {
  if (!API_KEY) throw new GeminiError("GEMINI_API_KEY не задано (див. solution/.env.example)");

  const primary = opts.model ?? MODEL;
  const models = [primary, ...FALLBACK_MODELS.filter((m) => m !== primary)];
  const attempts = opts.attempts ?? 3;
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: opts.temperature ?? 0.35,
      responseMimeType: "application/json",
      maxOutputTokens: 2048,
      ...(THINKING_LEVEL ? { thinkingConfig: { thinkingLevel: THINKING_LEVEL } } : {}),
    },
  };

  let last = "";
  for (let attempt = 0; attempt < attempts; attempt++) {
    const model = models[Math.min(attempt, models.length - 1)];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
      if ([429, 500, 503].includes(res.status)) {
        last = `HTTP ${res.status} (${model})`;
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        last = `HTTP ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300);
        await sleep(1500 * (attempt + 1));
        continue;
      }
      const json = (await res.json()) as GeminiResponse;
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        last = "empty response";
        await sleep(1500 * (attempt + 1));
        continue;
      }
      return {
        data: JSON.parse(text),
        usage: {
          prompt: json.usageMetadata?.promptTokenCount ?? 0,
          output: json.usageMetadata?.candidatesTokenCount ?? 0,
        },
      };
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new GeminiError(`Gemini request failed: ${last}`);
}

export function costUsd(usage: Usage): number {
  return round((usage.prompt / 1_000_000) * PRICE_INPUT + (usage.output / 1_000_000) * PRICE_OUTPUT, 6);
}

export function round(value: number, digits = 2): number {
  const k = 10 ** digits;
  return Math.round(value * k) / k;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
