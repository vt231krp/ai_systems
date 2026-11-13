// Shared constants, errors and small helpers for the app.

export const MAX_NOTES_CHARS = 6000;      // Keeps the prompt inside a 4096-token context.
export const CONTEXT_TOKENS = 4096;
export const CONNECT_TIMEOUT_MS = 20000;  // Time to get response headers from Ollama.
export const IDLE_TIMEOUT_MS = 60000;     // Max silence between streamed chunks.
export const TOTAL_TIMEOUT_MS = 180000;   // Hard limit for the whole generation.
export const CHECK_TIMEOUT_MS = 5000;     // Connection check timeout.
export const STORAGE_KEY = 'flashcards-lab4';

export const EXAMPLE_NOTES = [
  'TCP is a connection-oriented transport protocol. It opens a connection with a three-way handshake: SYN, SYN-ACK, ACK.',
  'TCP provides reliable, ordered delivery using sequence numbers and acknowledgements. Lost segments are retransmitted.',
  'TCP uses flow control with a sliding window, so a fast sender does not overwhelm a slow receiver.',
  'TCP congestion control uses algorithms such as slow start, congestion avoidance and fast retransmit.',
  'UDP is connectionless. It does not guarantee delivery, ordering or duplicate protection.',
  'UDP has lower overhead and is used for DNS, live video, online games and VoIP, where speed matters more than perfect delivery.',
  'QUIC runs over UDP, adds encryption with TLS 1.3 and provides reliable streams without TCP head-of-line blocking.',
].join('\n\n');

// Error that already contains user-facing text.
export class AppError extends Error {
  constructor(title, detail, tips) {
    super(title);
    this.name = 'AppError';
    this.title = title;
    this.detail = detail || '';
    this.tips = tips || [];
  }
}

// Build a full API URL from a base such as http://localhost:11434/v1.
export function endpoint(server, path) {
  return String(server).replace(/\/+$/, '') + path;
}

// Accept "localhost:11434", add http:// and the /v1 prefix when it is missing.
export function normalizeServer(value) {
  let server = String(value || '').trim();
  if (!server) return 'http://localhost:11434/v1';
  if (!/^https?:\/\//i.test(server)) server = 'http://' + server;
  if (/^https?:\/\/[^/]+\/?$/i.test(server)) server = server.replace(/\/+$/, '') + '/v1';
  return server.replace(/\/+$/, '');
}
