import type { CardResult } from "../../shared/types";

export interface GenerateResponse {
  result: CardResult;
  photoSrc: string;
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function fetchDemos(): Promise<Array<{ stem: string; file: string; url: string }>> {
  const data = await handle<{ demos: Array<{ stem: string; file: string; url: string }> }>(
    await fetch("/api/photos")
  );
  return data.demos;
}

export async function generateFromFile(file: File): Promise<GenerateResponse> {
  const form = new FormData();
  form.append("photo", file);
  return handle<GenerateResponse>(await fetch("/api/generate", { method: "POST", body: form }));
}

export async function fetchDemo(stem: string): Promise<GenerateResponse> {
  return handle<GenerateResponse>(await fetch(`/api/demo/${encodeURIComponent(stem)}`));
}
