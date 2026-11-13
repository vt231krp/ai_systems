// Ollama client: prompt builders, model discovery and streaming chat.
// Uses the OpenAI-compatible API at /v1, so any compatible gateway can work.

import {
  AppError,
  CHECK_TIMEOUT_MS,
  CONNECT_TIMEOUT_MS,
  CONTEXT_TOKENS,
  IDLE_TIMEOUT_MS,
  TOTAL_TIMEOUT_MS,
  endpoint,
} from './config.js';

// The 3B model follows a short, concrete format. A tiny example removes most
// formatting drift, and max_tokens caps any loop.
export function buildSystemPrompt(count, level) {
  const difficulty = level === 'exam'
    ? 'Exam level: ask about differences, causes, consequences and small applications. Keep answers to one sentence.'
    : 'Basic level: ask for definitions and key facts. Keep answers to one sentence.';

  return [
    'You write study flashcards from notes supplied by the user.',
    '',
    'Output format, exactly:',
    'Q: question ending with a question mark?',
    'A: short answer, 20 words maximum',
    '',
    'Rules:',
    '- Output only Q and A lines. No title, introduction, numbering, markdown or closing remarks.',
    '- English only. Translate the facts into English if the notes are in another language.',
    '- One fact per card. Never repeat a card.',
    '- Use only facts stated in the notes. If the input is only a topic, use well-known textbook facts about it.',
    '- Do not invent numbers, dates or names.',
    '- Write exactly ' + count + ' cards.',
    '- ' + difficulty,
    '',
    'Format example (do not reuse its content):',
    'Q: What gas do plants absorb during photosynthesis?',
    'A: Carbon dioxide.',
  ].join('\n');
}

export function buildUserPrompt(notes, count) {
  return 'NOTES:\n' + notes + '\n\nWrite exactly ' + count + ' flashcards from these notes. Start directly with Q:';
}

function abortError() {
  return new DOMException('The request was aborted.', 'AbortError');
}

function timeoutError(kind, server) {
  if (kind === 'connect') {
    return new AppError(
      'Connection timed out',
      'Ollama at ' + server + ' did not answer within ' + (CONNECT_TIMEOUT_MS / 1000) + ' seconds.',
      ['Make sure the server is running: ollama serve', 'Try again. A cold model can take a while to load.']
    );
  }
  if (kind === 'total') {
    return new AppError(
      'Generation took too long',
      'The request exceeded ' + Math.round(TOTAL_TIMEOUT_MS / 60000) + ' minutes and was stopped.',
      ['Generate fewer cards or shorten the notes.', 'Close other programs that use the CPU.']
    );
  }
  return new AppError(
    'Generation timed out',
    'The model stopped sending text for ' + (IDLE_TIMEOUT_MS / 1000) + ' seconds.',
    ['Try again with fewer cards or shorter notes.', 'Check memory with: ollama ps', 'Restart Ollama if the model is stuck.']
  );
}

function networkError(server) {
  return new AppError(
    'Cannot reach Ollama',
    'No response from ' + server + '. The server may be stopped, or the browser origin may be blocked.',
    [
      'Start Ollama in a terminal: ollama serve',
      'Serve this page over HTTP instead of opening the file directly: python3 -m http.server 8000',
      'If Ollama blocks the origin, restart it with: OLLAMA_ORIGINS=* ollama serve',
      'Check the URL in Connection settings.',
    ]
  );
}

async function httpError(response, model) {
  let detail = '';
  try {
    const data = await response.json();
    if (data && data.error) {
      detail = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
    } else {
      detail = JSON.stringify(data);
    }
  } catch (err) {
    try { detail = await response.text(); } catch (ignored) { detail = ''; }
  }

  if (response.status === 404) {
    return new AppError(
      'Model not found',
      'Ollama does not have the model "' + model + '".',
      [
        'Install it with: ollama pull ' + model,
        'Or pick another installed model in the Model list and press Reload.',
        'List installed models with: ollama list',
      ]
    );
  }

  return new AppError(
    'Ollama returned HTTP ' + response.status,
    String(detail || 'No details were provided.').slice(0, 600),
    ['Check the server URL in Connection settings.', 'Look at the Ollama terminal for the full error.']
  );
}

// Return the model ids from /v1/models. Throws AppError on any failure so the
// UI can show one consistent message.
export async function fetchModels(server) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint(server, '/models'), { signal: controller.signal });
    if (!response.ok) {
      throw new AppError(
        'Server responded with HTTP ' + response.status,
        'The model list could not be loaded from ' + server + '.',
        ['Check that the URL ends with /v1.', 'Check the Ollama terminal for errors.']
      );
    }

    const data = await response.json();
    return Array.isArray(data && data.data)
      ? data.data.map((item) => item && item.id).filter((id) => typeof id === 'string')
      : [];
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw networkError(server);
  } finally {
    clearTimeout(timer);
  }
}

// Send one flashcard request and read the SSE stream.
//
// onStatus is called once the response headers arrive.
// onToken is called for every text chunk.
// Returns { raw, finishReason } when the stream ends normally.
export async function streamFlashcards(options) {
  const {
    server,
    model,
    notes,
    count,
    level,
    temperature,
    maxTokens,
    signal,
    onStatus,
    onToken,
  } = options;

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();

  if (signal) {
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', abortFromCaller, { once: true });
  }

  let timeoutKind = null;
  const connectTimer = setTimeout(() => { timeoutKind = 'connect'; controller.abort(); }, CONNECT_TIMEOUT_MS);
  const totalTimer = setTimeout(() => { timeoutKind = 'total'; controller.abort(); }, TOTAL_TIMEOUT_MS);
  let idleTimer = 0;
  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { timeoutKind = 'idle'; controller.abort(); }, IDLE_TIMEOUT_MS);
  };

  let raw = '';
  let finishReason = null;

  try {
    const response = await fetch(endpoint(server, '/chat/completions'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: model,
        messages: [
          { role: 'system', content: buildSystemPrompt(count, level) },
          { role: 'user', content: buildUserPrompt(notes, count) },
        ],
        temperature: temperature,   // 0.2 to 0.4 keeps the model focused.
        max_tokens: maxTokens,      // Hard cap: 300 to 500 tokens, stops loops.
        num_ctx: CONTEXT_TOKENS,    // Honored by some gateways; see README for Ollama.
        stream: true,
      }),
    });

    clearTimeout(connectTimer);

    if (!response.ok) throw await httpError(response, model);
    if (!response.body) {
      throw new AppError(
        'Invalid response',
        'The response had no readable body. The server may not support streaming.',
        ['Check that the URL points to Ollama at /v1.', 'Try again.']
      );
    }

    if (onStatus) onStatus('Model is thinking...');
    armIdle();

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let sawContent = false;
    let badLines = 0;

    // Parse Server-Sent Events manually so the app has no dependencies.
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      armIdle();

      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || line.startsWith('event:')) continue;
        if (!line.startsWith('data:')) continue;

        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;

        let event;
        try {
          event = JSON.parse(payload);
        } catch (err) {
          badLines += 1;
          continue;
        }

        if (event.error) {
          const message = typeof event.error === 'string'
            ? event.error
            : (event.error.message || JSON.stringify(event.error));
          throw new AppError('The model returned an error', message);
        }

        const choice = event.choices && event.choices[0];
        if (!choice) continue;

        if (choice.delta && typeof choice.delta.content === 'string' && choice.delta.content) {
          raw += choice.delta.content;
          sawContent = true;
          if (onToken) onToken(choice.delta.content);
        }

        if (choice.finish_reason) finishReason = choice.finish_reason;
      }
    }

    if (!sawContent) {
      throw new AppError(
        'Empty response from the model',
        'Ollama finished the request without sending any text.' +
          (badLines ? ' Some stream lines were not valid JSON.' : ''),
        ['Try again. If it repeats, restart Ollama and run a small prompt first.', 'Check the Ollama terminal for errors.']
      );
    }

    return { raw: raw, finishReason: finishReason };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (timeoutKind) throw timeoutError(timeoutKind, server);
    if (signal && signal.aborted) throw abortError();
    throw networkError(server);
  } finally {
    clearTimeout(connectTimer);
    clearTimeout(totalTimer);
    clearTimeout(idleTimer);
    if (signal) signal.removeEventListener('abort', abortFromCaller);
  }
}
