# Flashcards from notes - Lab 4

A small single-page study assistant that turns lecture notes into question and answer flashcards with a local model. The model is called through the OpenAI-compatible API of Ollama, streamed into the page and rendered as flip cards. Everything runs on the local machine: no backend, no API key, no external libraries or CDN.

## Idea

Paste a lecture excerpt or a topic, pick how many cards you need, and get a deck of short question and answer cards. The cards appear one by one while the model writes, can be flipped, studied in a full-screen mode and exported to CSV for Anki or another spaced-repetition tool.

This task fits a 3B model well: generating 6 short Q/A pairs is a narrow, structured task, not open-ended reasoning. A hard `max_tokens` limit and a strict prompt keep the model from looping, and the app falls back to showing the raw output if the format breaks.

## Requirements

- Ollama 0.3 or newer (tested on 0.40.16)
- A model, for example `qwen2.5:3b` (Q4_K_M, about 2 GB on disk)
- A browser (Chrome, Firefox, Edge or Safari)
- Python 3 for the local static server (any static server works)

No Python packages or npm packages are needed.

## Quick start

1. Start Ollama. If it is not already running as a service:

   ```bash
   ollama serve
   ```

2. Pull the recommended model in another terminal:

   ```bash
   ollama pull qwen2.5:3b
   ```

3. Serve this folder over HTTP. Do not open `index.html` by double-clicking it: the browser blocks requests from a `file://` page to Ollama, and ES modules do not load from disk.

   ```bash
   cd lab4/app
   python3 -m http.server 8000
   ```

4. Open <http://localhost:8000> in the browser.

The status pill in the top right should turn green and show `qwen2.5:3b ready`. If it stays red, see Troubleshooting.

## Usage

1. Paste notes into the text area, or press **Paste an example about TCP and UDP** to load a ready example.
2. Choose the number of cards (4 to 10), the level (basic recall or exam level), temperature and max tokens.
3. Press **Generate cards** or `Ctrl + Enter`. The deck fills in while the model streams its answer.
4. Click a card to flip it. **Study** opens a large one-card-at-a-time view with `Left`, `Right`, `Space` and `Esc` shortcuts.
5. **Copy** copies plain Q/A text, **CSV** downloads `flashcards-YYYY-MM-DD.csv` (with a UTF-8 BOM for Excel), **Clear** empties the deck.

The notes draft and settings are saved in the browser's `localStorage`, so a page refresh does not lose them. Nothing is stored on a server.

## Parameters

| Parameter | Value | Where |
| --- | --- | --- |
| Model | `qwen2.5:3b` by default, list loaded from `/v1/models` | Model select |
| Temperature | 0.30 default, slider 0.2 to 0.4 | Temperature slider |
| Max tokens | 400 default, 300 / 400 / 500 | Max tokens select |
| Context window | 4096 tokens | Fixed in the request |
| Notes limit | 6000 characters | Text area |
| Streaming | On (`stream: true`, SSE) | Always |
| Request timeouts | 20 s connect, 60 s idle, 180 s total | Code constants |

Why these values:

- Temperature 0.2 to 0.4 reduces invented facts and format drift while keeping wording natural.
- 400 output tokens is enough for 6 to 10 short cards (about 20 to 30 tokens per card). The cap also stops the model if it starts to loop.
- 6000 characters of notes is roughly 1500 English tokens, plus the system prompt and the output, so the whole request stays inside a 4096-token context.
- English-only output is intentional. The 3B model produces unreliable Ukrainian (broken grammar and invented words), so the app keeps prompts and cards in English. If Cyrillic notes are pasted, a warning is shown.

## How it works

- `index.html` is markup only. Styles live in `css/` and JavaScript in `scripts/`.
- The scripts are native ES modules, so there is no build step, bundler or backend. The page must be served over HTTP, which is also required for browser calls to Ollama.
- `scripts/app.js` owns the UI, state, local storage, study mode and export. `scripts/api.js` builds the prompt and reads the stream. `scripts/parser.js` is the pure Q/A parser. `scripts/config.js` holds shared constants, `AppError` and URL helpers.
- Pressing **Generate** sends `POST /v1/chat/completions` with a system prompt that fixes the output format:

  ```text
  Q: question?
  A: short answer
  ```

- The response is read as a `ReadableStream` and parsed as Server-Sent Events (`data: {...}`, `data: [DONE]`). Every content chunk is appended to a buffer, and a lenient parser turns complete Q/A pairs into cards, so cards appear while the model is still writing.
- The parser accepts `Q:`, `Q1:`, `Question:`, bold markers, list numbering and multi-line answers. It drops cards without answers, duplicate questions and the model's meta commentary.
- If the model ignores the format and no cards can be parsed, the app shows the raw output and a clear error instead of an empty deck.
- The UI reports elapsed time, an estimated token count (streaming responses do not always include usage) and tokens per second.

## Error handling

| Situation | What the app shows |
| --- | --- |
| Ollama is not running, or the browser origin is blocked | `Cannot reach Ollama` with steps to start the server, serve the page over HTTP and set `OLLAMA_ORIGINS` |
| Model is not installed | `Model not found` with `ollama pull <model>` and the model list button |
| HTTP error from the server | `Ollama returned HTTP <code>` with the server's message |
| No response headers within 20 s | `Connection timed out` |
| No new stream data for 60 s | `Generation timed out` |
| Request longer than 3 minutes | `Generation took too long` |
| Empty body, invalid stream, or no text | `Invalid response` / `Empty response from the model` |
| Text arrives but no Q/A pairs | `Unexpected model output` plus the raw response |
| Output reaches the token cap | A warning that the deck may be cut off, with advice to raise max tokens or ask for fewer cards |
| User presses Stop | Keeps the cards that were already complete and says how many were kept |

A failed request never leaves a silent blank screen.

## Troubleshooting

### The status pill says Ollama offline

Check the server directly:

```bash
curl http://localhost:11434/v1/models
```

If the command fails, start Ollama with `ollama serve`. If it succeeds but the browser still fails, open the page through `python3 -m http.server` instead of `file://`. As a last resort, allow the browser origin:

```bash
OLLAMA_ORIGINS=* ollama serve
```

Restarting with `OLLAMA_ORIGINS=*` allows any local page to call Ollama. Use it only on a trusted machine.

### Model not found

```bash
ollama pull qwen2.5:3b
```

Then press **Reload** next to the Model select, or press the status pill.

### Generation is slow

On the target laptop (Intel i3-1215U, integrated graphics, 7 GB RAM), `qwen2.5:3b` Q4_K_M runs at about 11 tokens per second. A 6-card deck takes roughly 12 to 30 seconds, and the first request can take longer while the model loads. Keep the deck at 4 to 6 cards if memory is tight, and close other heavy applications.

Useful checks:

```bash
ollama ps        # is a model already loaded?
free -h          # how much RAM is free?
```

The model stays loaded for 5 minutes by default (`OLLAMA_KEEP_ALIVE`). Generating a second deck right after the first is usually faster.

### Cards look wrong or repeat

- Lower the temperature to 0.2.
- Ask for fewer cards.
- Use shorter, factual notes. The prompt tells the model to use only facts from the notes.
- Press Generate again; small models are not deterministic.
- Always check card facts against the source. This is a study aid, not a source of truth.

### Context length

The app sends `num_ctx: 4096` and caps the notes at 6000 characters. Ollama's OpenAI-compatible endpoint ignores `num_ctx` on some versions, so the character cap is the real guard. To pin the server-side context as well, start Ollama with:

```bash
OLLAMA_CONTEXT_LENGTH=4096 ollama serve
```

For a systemd install, add `Environment="OLLAMA_CONTEXT_LENGTH=4096"` with `sudo systemctl edit ollama`, then run `sudo systemctl restart ollama`.

### Non-English notes

The model is used in English on purpose. Ukrainian output from `qwen2.5:3b` was tested and contained grammatical errors and invented words. The app warns when it detects Cyrillic text. For other languages, check every card before using it.

## Limitations

- The app targets one local OpenAI-compatible endpoint and does not send an API key. For a remote server with authentication, add an `Authorization` header in `scripts/api.js`.
- Estimated token counts are based on characters (`length / 4`), not a tokenizer.
- The CSV has two columns, `Question` and `Answer`, which import cleanly into Anki as a basic note type.
- The model can still produce inaccurate cards. Verify facts before studying.

## Files

```text
lab4/app/
  index.html            page markup only
  css/
    base.css            theme, page shell, header and layout
    components.css      forms, deck, flashcards, study overlay, responsive rules
  scripts/
    boot-check.js       classic script that warns when opened from file://
    config.js           constants, AppError, server URL helpers, example notes
    parser.js           pure Q/A parser (works on partial text)
    api.js              prompts, model list, SSE streaming and API errors
    app.js              UI state, rendering, study mode, export, events
  README.md             this file
```

The dependencies flow in one direction: `app.js` imports `api.js`, `parser.js` and `config.js`; `api.js` imports `config.js`; `parser.js` has no local imports. That keeps the parser and prompt logic easy to test on their own.

## Tested on

- Intel Core i3-1215U, Intel UHD Graphics, 7 GB RAM (about 3.3 GB free)
- Ollama 0.40.16, `qwen2.5:3b` Q4_K_M, about 11 tokens per second
- Chromium (headless, Playwright), served by `python3 -m http.server`
- A 6-card deck from the built-in TCP/UDP example: 11 to 25 seconds, no loops, valid Q/A format
