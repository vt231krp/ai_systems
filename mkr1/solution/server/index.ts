import express from "express";
import multer from "multer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FIXTURES, PHOTOS, PORT, MODEL } from "../shared/config";
import { generate, loadResult } from "../shared/pipeline";
import type { CardResult } from "../shared/types";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const DEMO_STEMS = [
  "white_sneakers_03",
  "black_sneakers_03",
  "backpack_02",
  "cap_01",
  "hoodie_04",
  "puffer_jacket_04",
];

const DIST = path.join(process.cwd(), "dist");

app.use("/photos", express.static(PHOTOS, { fallthrough: false }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, model: MODEL, version: "0.2.0" });
});

app.get("/api/photos", async (_req, res) => {
  const demos = DEMO_STEMS.map((stem) => ({
    stem,
    file: `${stem}.jpg`,
    url: `/photos/${stem}.jpg`,
  }));
  res.json({ demos });
});

app.post("/api/generate", upload.single("photo"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "немає файлу" });
  const suffix = path.extname(req.file.originalname || ".jpg") || ".jpg";
  const tmp = path.join(os.tmpdir(), `cardgen-${Date.now()}${suffix}`);
  try {
    await fs.writeFile(tmp, req.file.buffer);
    const result = await generate(tmp, { save: false });
    const mime = suffix.toLowerCase() === ".png" ? "image/png" : "image/jpeg";
    const photoSrc = `data:${mime};base64,${req.file.buffer.toString("base64")}`;
    res.json({ result: { ...result, photo: `${path.parse(tmp).name}${suffix}` }, photoSrc });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  } finally {
    await fs.unlink(tmp).catch(() => undefined);
  }
});

app.get("/api/demo/:stem", async (req, res) => {
  const stem = req.params.stem.replace(/[^a-z0-9_\-]/gi, "");
  const photo = path.join(PHOTOS, `${stem}.jpg`);
  try {
    await fs.access(photo);
  } catch {
    return res.status(404).json({ error: `немає демо-фото ${stem}` });
  }
  try {
    let result: CardResult | null = await loadResult(photo);
    if (!result) result = await generate(photo, { save: true });
    res.json({ result, photoSrc: `/photos/${stem}.jpg` });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// production: serve the built React app
app.use(express.static(DIST));
app.get("*", async (_req, res, next) => {
  try {
    await fs.access(path.join(DIST, "index.html"));
    res.sendFile(path.join(DIST, "index.html"));
  } catch {
    next();
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`CardGen API on http://127.0.0.1:${PORT} (model ${MODEL})`);
  console.log(`fixtures: ${FIXTURES}`);
});
