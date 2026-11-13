// UI controller: state, rendering, study mode, export and event wiring.

import {
  AppError,
  EXAMPLE_NOTES,
  MAX_NOTES_CHARS,
  STORAGE_KEY,
  normalizeServer,
} from './config.js';
import { parseCards } from './parser.js';
import { fetchModels, streamFlashcards } from './api.js';

const els = {
  notes: document.getElementById('notes'),
  charCount: document.getElementById('charCount'),
  noteWarning: document.getElementById('noteWarning'),
  exampleBtn: document.getElementById('exampleBtn'),
  count: document.getElementById('count'),
  level: document.getElementById('level'),
  temperature: document.getElementById('temperature'),
  temperatureValue: document.getElementById('temperatureValue'),
  maxTokens: document.getElementById('maxTokens'),
  model: document.getElementById('model'),
  refreshModels: document.getElementById('refreshModels'),
  server: document.getElementById('server'),
  advanced: document.getElementById('advanced'),
  generateBtn: document.getElementById('generateBtn'),
  generateLabel: document.getElementById('generateLabel'),
  generateSpinner: document.getElementById('generateSpinner'),
  stopBtn: document.getElementById('stopBtn'),
  status: document.getElementById('status'),
  statusText: document.getElementById('statusText'),
  deckMeta: document.getElementById('deckMeta'),
  deckTools: document.getElementById('deckTools'),
  progress: document.getElementById('progress'),
  progressText: document.getElementById('progressText'),
  progressTime: document.getElementById('progressTime'),
  alert: document.getElementById('alert'),
  notice: document.getElementById('notice'),
  empty: document.getElementById('empty'),
  cards: document.getElementById('cards'),
  rawBox: document.getElementById('rawBox'),
  rawText: document.getElementById('rawText'),
  studyBtn: document.getElementById('studyBtn'),
  copyBtn: document.getElementById('copyBtn'),
  exportBtn: document.getElementById('exportBtn'),
  clearBtn: document.getElementById('clearBtn'),
  study: document.getElementById('study'),
  studyCount: document.getElementById('studyCount'),
  studyCard: document.getElementById('studyCard'),
  studyLabel: document.getElementById('studyLabel'),
  studyText: document.getElementById('studyText'),
  studyHint: document.getElementById('studyHint'),
  studyPrev: document.getElementById('studyPrev'),
  studyFlip: document.getElementById('studyFlip'),
  studyNext: document.getElementById('studyNext'),
  studyClose: document.getElementById('studyClose'),
  studyBar: document.getElementById('studyBar'),
};

const state = {
  server: 'http://localhost:11434/v1',
  model: 'qwen2.5:3b',
  cards: [],
  raw: '',
  streaming: false,
  cancelled: false,
  controller: null,
  startedAt: 0,
  finishReason: null,
  flipped: new Set(),
  rafId: 0,
  clockId: 0,
  requested: 6,
  studyIndex: 0,
  studyFlipped: false,
  lastDuration: 0,
  lastTokens: 0,
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSeconds(ms) {
  return (ms / 1000).toFixed(1) + ' s';
}

// ---------------------------------------------------------------------------
// Settings persistence (browser only, nothing leaves the machine)
// ---------------------------------------------------------------------------

let saveTimer = 0;

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      server: state.server,
      model: state.model,
      count: els.count.value,
      level: els.level.value,
      temperature: els.temperature.value,
      maxTokens: els.maxTokens.value,
      notes: els.notes.value,
    }));
  } catch (err) {
    // Private mode or a full quota can block storage. The app still works.
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSettings, 350);
}

function loadSettings() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  } catch (err) {
    saved = null;
  }
  if (!saved || typeof saved !== 'object') return;

  if (typeof saved.server === 'string') state.server = normalizeServer(saved.server);
  if (typeof saved.model === 'string' && saved.model) state.model = saved.model;
  if (['4', '5', '6', '8', '10'].includes(String(saved.count))) els.count.value = String(saved.count);
  if (saved.level === 'basic' || saved.level === 'exam') els.level.value = saved.level;
  if (saved.temperature !== undefined) els.temperature.value = String(saved.temperature);
  if (['300', '400', '500'].includes(String(saved.maxTokens))) els.maxTokens.value = String(saved.maxTokens);
  if (typeof saved.notes === 'string') els.notes.value = saved.notes.slice(0, MAX_NOTES_CHARS);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function updateEmptyState() {
  const visible = state.cards.length === 0 && !state.streaming && els.alert.hidden;
  els.empty.hidden = !visible;
}

function cardHtml(card, index) {
  const flipped = state.flipped.has(index);
  const partial = state.streaming && index === state.cards.length - 1;
  const answer = card.a || (partial ? 'Waiting for the answer...' : '');
  const writing = partial && !card.a ? '<span class="writing">writing</span>' : '';

  return '' +
    '<article class="flashcard' + (flipped ? ' flipped' : '') + '" data-index="' + index + '"' +
    ' tabindex="0" role="button" aria-pressed="' + (flipped ? 'true' : 'false') + '"' +
    ' aria-label="Flashcard ' + (index + 1) + '">' +
      '<div class="flashcard-inner">' +
        '<div class="face front">' +
          '<div class="face-top"><span class="chip">Q' + (index + 1) + '</span>' + writing + '</div>' +
          '<p>' + escapeHtml(card.q) + '</p>' +
          '<span class="face-hint">Click to reveal the answer</span>' +
        '</div>' +
        '<div class="face back">' +
          '<div class="face-top"><span class="chip">A' + (index + 1) + '</span></div>' +
          '<p>' + escapeHtml(answer) + '</p>' +
          '<span class="face-hint">Click to flip back</span>' +
        '</div>' +
      '</div>' +
    '</article>';
}

function renderCards() {
  els.cards.innerHTML = state.cards.map(cardHtml).join('');
  els.deckTools.hidden = state.cards.length === 0;
  updateEmptyState();
}

function toggleCard(cardEl) {
  const index = Number(cardEl.dataset.index);
  if (!Number.isInteger(index)) return;
  const isFlipped = cardEl.classList.toggle('flipped');
  if (isFlipped) state.flipped.add(index);
  else state.flipped.delete(index);
  cardEl.setAttribute('aria-pressed', isFlipped ? 'true' : 'false');
}

function clearAlert() {
  els.alert.hidden = true;
  els.alert.innerHTML = '';
}

function showError(title, detail, tips) {
  els.alert.className = 'alert';
  els.alert.hidden = false;
  const list = (tips || []).length
    ? '<ul>' + tips.map((tip) => '<li>' + escapeHtml(tip) + '</li>').join('') + '</ul>'
    : '';
  els.alert.innerHTML =
    '<strong>' + escapeHtml(title) + '</strong>' +
    (detail ? '<p>' + escapeHtml(detail) + '</p>' : '') +
    list;
  updateEmptyState();
}

function showNotice(message) {
  els.notice.textContent = message;
  els.notice.hidden = false;
}

function clearNotice() {
  els.notice.hidden = true;
  els.notice.textContent = '';
}

function showRaw() {
  els.rawText.textContent = state.raw.slice(0, 8000);
  els.rawBox.hidden = false;
  els.rawBox.open = false;
}

function hideRaw() {
  els.rawBox.hidden = true;
  els.rawText.textContent = '';
}

function setStatus(kind, text) {
  els.status.className = 'status ' + kind;
  els.statusText.textContent = text;
}

function updateProgress(text) {
  // Only touch the DOM when the text really changes (keeps screen readers calm).
  if (text && text !== els.progressText.textContent) els.progressText.textContent = text;
}

function startClock() {
  stopClock();
  els.progressTime.textContent = '0.0 s';
  state.clockId = setInterval(() => {
    els.progressTime.textContent = formatSeconds(performance.now() - state.startedAt);
  }, 200);
}

function stopClock() {
  clearInterval(state.clockId);
  state.clockId = 0;
}

function setBusy(busy) {
  els.generateBtn.disabled = busy;
  els.stopBtn.hidden = !busy;
  els.generateSpinner.hidden = !busy;
  els.generateLabel.textContent = busy ? 'Generating...' : 'Generate cards';
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

function scheduleStreamRender() {
  if (state.rafId) return;
  state.rafId = requestAnimationFrame(() => {
    state.rafId = 0;
    state.cards = parseCards(state.raw, false).slice(0, state.requested);
    renderCards();
    updateProgress('Writing cards... ' + state.cards.length + ' found');
  });
}

async function generate() {
  if (state.streaming) return;

  // Pick up a server URL that was edited but not blurred yet.
  state.server = normalizeServer(els.server.value);
  els.server.value = state.server;

  const notes = els.notes.value.trim();
  const requested = Number(els.count.value);
  const level = els.level.value;
  const temperature = Number(els.temperature.value);
  const maxTokens = Number(els.maxTokens.value);

  clearAlert();
  clearNotice();
  hideRaw();
  els.deckMeta.textContent = '';
  state.requested = requested;

  if (notes.length < 8) {
    showError(
      'Add some notes first',
      'Paste at least 8 characters of notes or a short topic, for example "Photosynthesis".',
      ['Try the example link under the text area.']
    );
    els.notes.focus();
    return;
  }

  if (notes.length > MAX_NOTES_CHARS) {
    showError(
      'Notes are too long',
      'The limit is ' + MAX_NOTES_CHARS + ' characters. Shorter notes give more accurate cards and keep the prompt inside the 4096-token context.',
      ['Remove repeated sections and keep the definitions and key facts.']
    );
    return;
  }

  saveSettings();

  // Reset the deck.
  state.cards = [];
  state.raw = '';
  state.flipped.clear();
  state.finishReason = null;
  state.cancelled = false;
  state.streaming = true;
  state.startedAt = performance.now();
  renderCards();
  els.progress.hidden = false;
  updateProgress('Contacting Ollama...');
  startClock();
  setBusy(true);

  const controller = new AbortController();
  state.controller = controller;

  let outcome = 'ok';
  let failure = null;

  try {
    const result = await streamFlashcards({
      server: state.server,
      model: state.model,
      notes: notes,
      count: requested,
      level: level,
      temperature: temperature,
      maxTokens: maxTokens,
      signal: controller.signal,
      onStatus: (text) => updateProgress(text),
      onToken: (chunk) => {
        state.raw += chunk;
        scheduleStreamRender();
      },
    });

    state.raw = result.raw;
    state.finishReason = result.finishReason;
  } catch (err) {
    if (state.cancelled) {
      outcome = 'cancelled';
    } else if (err instanceof AppError) {
      outcome = 'error';
      failure = err;
    } else {
      outcome = 'error';
      failure = new AppError(
        'Unexpected error',
        err && err.message ? err.message : 'The request failed.',
        ['Reload the page and try again.']
      );
    }
  } finally {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
    stopClock();
    state.streaming = false;
    state.controller = null;
    els.progress.hidden = true;
    setBusy(false);
  }

  if (outcome === 'cancelled') {
    finishCancelled();
    return;
  }

  if (outcome === 'error') {
    // Keep any cards that were already complete so the work is not lost.
    const partial = parseCards(state.raw, true).slice(0, requested);
    if (partial.length) {
      state.cards = partial;
      state.flipped.clear();
      renderCards();
      els.deckMeta.textContent = partial.length + ' card' + (partial.length === 1 ? '' : 's') + ' kept after an error.';
    } else {
      state.cards = [];
      renderCards();
    }
    showError(failure.title, failure.detail, failure.tips);
    if (state.raw.trim()) showRaw();
    updateEmptyState();
    return;
  }

  finishDeck(requested);
}

function finishCancelled() {
  const cards = parseCards(state.raw, true).slice(0, state.requested);
  state.cards = cards;
  state.flipped.clear();
  renderCards();
  if (cards.length) {
    els.deckMeta.textContent = cards.length + ' card' + (cards.length === 1 ? '' : 's') + ' kept after you stopped.';
    showNotice('Generation stopped. The cards that were already complete are kept.');
  } else {
    els.deckMeta.textContent = '';
    showNotice('Generation stopped before the first complete card. Nothing was saved.');
  }
  updateEmptyState();
}

function finishDeck(requested) {
  const allCards = parseCards(state.raw, true);
  const cards = allCards.slice(0, requested);
  state.cards = cards;
  state.flipped.clear();
  renderCards();

  if (!cards.length) {
    els.deckMeta.textContent = '';
    showError(
      'Unexpected model output',
      'The model replied, but no Q/A pairs could be read. The raw text is shown below.',
      [
        'Try again; small models sometimes ignore the format.',
        'Lower the temperature to 0.2 or ask for fewer cards.',
        'English notes follow the format more reliably.',
      ]
    );
    showRaw();
    updateEmptyState();
    return;
  }

  // Ollama does not always return usage in streaming mode, so estimate.
  state.lastDuration = performance.now() - state.startedAt;
  state.lastTokens = Math.max(1, Math.round(state.raw.length / 4));

  const seconds = Math.max(state.lastDuration / 1000, 0.5);
  const speed = (state.lastTokens / seconds).toFixed(1);
  const meta = [
    cards.length + ' card' + (cards.length === 1 ? '' : 's'),
    formatSeconds(state.lastDuration),
    '~' + state.lastTokens + ' tokens (est.)',
    speed + ' tok/s',
  ];
  els.deckMeta.textContent = meta.join(' | ');
  els.deckTools.hidden = false;

  if (state.finishReason === 'length') {
    showNotice('The model hit the max token limit. Some cards may be missing or cut off. Raise Max tokens or ask for fewer cards.');
  } else if (cards.length < requested) {
    showNotice('The model returned ' + cards.length + ' of ' + requested + ' requested cards. Generate again or ask for fewer cards for a complete deck.');
  }

  updateEmptyState();
  els.cards.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ---------------------------------------------------------------------------
// Connection check and model list
// ---------------------------------------------------------------------------

function ensureModelOption() {
  // Make sure a model restored from localStorage is visible before the
  // server responds, even when the page is currently offline.
  const exists = Array.from(els.model.options).some((option) => option.value === state.model);
  if (!exists) {
    const option = document.createElement('option');
    option.value = state.model;
    option.textContent = state.model;
    els.model.appendChild(option);
  }
  els.model.value = state.model;
  els.model.title = state.model + ' (loaded from Ollama)';
}

function populateModels(ids) {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return;

  const chosen = unique.includes(state.model)
    ? state.model
    : (unique.includes('qwen2.5:3b') ? 'qwen2.5:3b' : unique[0]);

  state.model = chosen;
  els.model.innerHTML = '';
  for (const id of unique) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = id;
    els.model.appendChild(option);
  }
  els.model.value = chosen;
  els.model.title = chosen + ' (loaded from Ollama)';
}

async function checkConnection(manual) {
  setStatus('checking', 'Checking Ollama...');

  try {
    const ids = await fetchModels(state.server);

    if (!ids.length) {
      setStatus('down', 'No models installed');
      if (manual) {
        showError(
          'No models installed',
          'Ollama is running, but it has no models yet.',
          ['Install the recommended model: ollama pull qwen2.5:3b', 'Then press the status pill again.']
        );
      }
      return;
    }

    populateModels(ids);
    setStatus('ok', state.model + ' ready');
    clearAlert();
    updateEmptyState();
    saveSettings();
  } catch (err) {
    setStatus('down', 'Ollama offline');
    if (manual) {
      state.advanced.open = true;
      if (err instanceof AppError) {
        showError(err.title, err.detail, err.tips);
      } else {
        showError(
          'Cannot reach Ollama',
          'No response from ' + state.server + '.',
          [
            'Start the server: ollama serve',
            'Serve this page over HTTP: python3 -m http.server 8000',
            'Allow the browser origin: OLLAMA_ORIGINS=* ollama serve',
            'Check the server URL in Connection settings.',
          ]
        );
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Study mode
// ---------------------------------------------------------------------------

function openStudy() {
  if (!state.cards.length) return;
  state.studyIndex = 0;
  state.studyFlipped = false;
  els.study.hidden = false;
  document.body.classList.add('no-scroll');
  renderStudy(false);
  els.studyCard.focus();
}

function closeStudy() {
  els.study.hidden = true;
  document.body.classList.remove('no-scroll');
  els.studyBtn.focus();
}

function renderStudy(animate) {
  const card = state.cards[state.studyIndex];
  if (!card) return;

  els.studyCount.textContent = (state.studyIndex + 1) + ' / ' + state.cards.length;
  els.studyLabel.textContent = state.studyFlipped ? 'Answer' : 'Question';
  els.studyText.textContent = state.studyFlipped ? card.a : card.q;
  els.studyHint.textContent = state.studyFlipped
    ? 'Click or press Space to see the question'
    : 'Click or press Space to reveal the answer';
  els.studyCard.classList.toggle('is-answer', state.studyFlipped);
  els.studyCard.setAttribute('aria-label', state.studyFlipped ? 'Answer. Click to flip.' : 'Question. Click to flip.');
  els.studyBar.style.width = (((state.studyIndex + 1) / state.cards.length) * 100) + '%';

  if (animate) {
    // Restart the small fade animation on every navigation or flip.
    els.studyText.classList.remove('swap');
    void els.studyText.offsetWidth;
    els.studyText.classList.add('swap');
  }
}

function flipStudy() {
  state.studyFlipped = !state.studyFlipped;
  renderStudy(true);
}

function moveStudy(step) {
  if (!state.cards.length) return;
  const total = state.cards.length;
  state.studyIndex = (state.studyIndex + step + total) % total;
  state.studyFlipped = false;
  renderStudy(true);
}

// ---------------------------------------------------------------------------
// Copy and export
// ---------------------------------------------------------------------------

function deckText() {
  return state.cards.map((card) => 'Q: ' + card.q + '\nA: ' + card.a).join('\n\n');
}

async function copyDeck() {
  const text = deckText();
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    flashButton(els.copyBtn, 'Copied');
  } catch (err) {
    // Fallback for browsers that block the async clipboard on http origins.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (ignored) { ok = false; }
    document.body.removeChild(area);
    if (ok) flashButton(els.copyBtn, 'Copied');
    else showError('Could not copy', 'The browser blocked clipboard access.', ['Select the cards and copy them manually.']);
  }
}

function flashButton(button, text) {
  if (!button.dataset.original) button.dataset.original = button.textContent;
  button.textContent = text;
  setTimeout(() => {
    button.textContent = button.dataset.original;
  }, 1400);
}

function exportCsv() {
  if (!state.cards.length) return;

  // Quote every cell so commas and quotes in answers are safe.
  const rows = [['Question', 'Answer']].concat(state.cards.map((card) => [card.q, card.a]));
  const csv = rows
    .map((row) => row.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(','))
    .join('\r\n');

  // The BOM makes Excel open UTF-8 correctly.
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'flashcards-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  flashButton(els.exportBtn, 'Saved');
}

function clearDeck() {
  state.cards = [];
  state.raw = '';
  state.flipped.clear();
  state.lastDuration = 0;
  state.lastTokens = 0;
  els.cards.innerHTML = '';
  els.deckTools.hidden = true;
  els.deckMeta.textContent = '';
  hideRaw();
  clearAlert();
  clearNotice();
  updateEmptyState();
}

// ---------------------------------------------------------------------------
// Events and initialization
// ---------------------------------------------------------------------------

function onNotesInput() {
  const length = els.notes.value.length;
  els.charCount.textContent = length + ' / ' + MAX_NOTES_CHARS;
  els.charCount.classList.toggle('near', length > MAX_NOTES_CHARS * 0.9);
  els.noteWarning.hidden = !/[\u0400-\u04FF]/.test(els.notes.value);
  scheduleSave();
}

function fillExample() {
  els.notes.value = EXAMPLE_NOTES;
  onNotesInput();
  els.notes.focus();
}

function bindEvents() {
  els.notes.addEventListener('input', onNotesInput);
  els.exampleBtn.addEventListener('click', fillExample);

  els.temperature.addEventListener('input', () => {
    els.temperatureValue.textContent = Number(els.temperature.value).toFixed(2);
    scheduleSave();
  });

  [els.count, els.level, els.maxTokens].forEach((control) => {
    control.addEventListener('change', () => {
      scheduleSave();
      if (state.cards.length) {
        showNotice('Settings changed. Press Generate cards to build a new deck with the new options.');
      }
    });
  });

  els.model.addEventListener('change', () => {
    state.model = els.model.value;
    els.model.title = state.model + ' (loaded from Ollama)';
    setStatus('ok', state.model + ' ready');
    scheduleSave();
  });

  els.server.addEventListener('change', () => {
    state.server = normalizeServer(els.server.value);
    els.server.value = state.server;
    saveSettings();
    checkConnection(false);
  });

  els.server.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.server.blur();
    }
  });

  els.refreshModels.addEventListener('click', () => checkConnection(true));
  els.status.addEventListener('click', () => checkConnection(true));
  els.generateBtn.addEventListener('click', generate);
  els.stopBtn.addEventListener('click', () => {
    if (!state.streaming) return;
    state.cancelled = true;
    updateProgress('Stopping...');
    if (state.controller) state.controller.abort();
  });

  // Card flip by mouse and keyboard.
  els.cards.addEventListener('click', (event) => {
    const card = event.target.closest('.flashcard');
    if (card) toggleCard(card);
  });

  els.cards.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('.flashcard');
    if (!card) return;
    event.preventDefault();
    toggleCard(card);
  });

  els.studyBtn.addEventListener('click', openStudy);
  els.copyBtn.addEventListener('click', copyDeck);
  els.exportBtn.addEventListener('click', exportCsv);
  els.clearBtn.addEventListener('click', clearDeck);

  els.studyClose.addEventListener('click', closeStudy);
  els.studyPrev.addEventListener('click', () => moveStudy(-1));
  els.studyNext.addEventListener('click', () => moveStudy(1));
  els.studyFlip.addEventListener('click', flipStudy);
  els.studyCard.addEventListener('click', flipStudy);

  // Clicking the dark backdrop closes study mode.
  els.study.addEventListener('click', (event) => {
    if (event.target === els.study) closeStudy();
  });

  document.addEventListener('keydown', (event) => {
    if (!els.study.hidden) {
      if (event.key === 'Escape') { event.preventDefault(); closeStudy(); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); moveStudy(1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); moveStudy(-1); }
      else if (event.key === 'Enter' && event.target === els.studyCard) { event.preventDefault(); flipStudy(); }
      else if (event.key === ' ') {
        // Let buttons keep their native Space activation.
        if (event.target.closest('button')) return;
        event.preventDefault();
        flipStudy();
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      generate();
    }
  });

  window.addEventListener('beforeunload', saveSettings);
}

function init() {
  loadSettings();
  els.server.value = state.server;
  ensureModelOption();
  els.temperatureValue.textContent = Number(els.temperature.value).toFixed(2);
  onNotesInput();
  bindEvents();
  renderCards();
  checkConnection(false);
}

init();
