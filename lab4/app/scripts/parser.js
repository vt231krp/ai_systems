// Lenient parser for the Q/A format.
//
// It handles "Q:", "Q1:", "Question:", bold markers, list numbers and
// multi-line answers. It also works on partial text, so cards can appear
// while the model is still streaming.

const QUESTION_RE = /^(?:Q|Question)\s*#?\d*\s*[.:)-]\s*(.*)$/i;
const ANSWER_RE = /^(?:A|Answer)\s*#?\d*\s*[.:)-]\s*(.*)$/i;
const META_RE = /^(?:note|explanation|why|hint|tip|source)\s*[:.-]\s+/i;

function cleanLine(line) {
  return line
    .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '') // list bullets and numbering
    .replace(/\*\*/g, '')                         // bold markers
    .replace(/__/g, '')
    .replace(/`/g, '')
    .trim();
}

function normalizeKey(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function parseCards(text, final) {
  const cards = [];
  const seen = new Set();
  let current = null;

  const pushCurrent = () => {
    if (!current) return;
    const q = current.q.replace(/\s+/g, ' ').trim();
    const a = current.a.replace(/\s+/g, ' ').trim();
    if (q.length >= 5 && (a.length > 0 || !final)) {
      const key = normalizeKey(q);
      if (!seen.has(key)) {
        seen.add(key);
        cards.push({ q: q, a: a });
      }
    }
    current = null;
  };

  // Split "Q: ... A: ..." written on one line into separate lines.
  const prepared = String(text)
    .replace(/\r/g, '')
    .split('\n')
    .flatMap((line) => line.split(/\s+(?=(?:A|Answer)\s*#?\d*\s*[.:)-]\s+)/i))
    .join('\n');

  for (const rawLine of prepared.split('\n')) {
    const line = cleanLine(rawLine);

    const question = line.match(QUESTION_RE);
    if (question) {
      pushCurrent();
      current = { q: question[1] || '', a: '' };
      continue;
    }

    const answer = line.match(ANSWER_RE);
    if (answer) {
      // Ignore an answer with no question before it (stray preamble).
      if (current) current.a += (current.a ? ' ' : '') + (answer[1] || '');
      continue;
    }

    if (!line) continue;

    if (current) {
      // Extend multi-line answers, but drop the model's meta commentary.
      if (META_RE.test(line)) continue;
      current.a += (current.a ? ' ' : '') + line;
    }
  }

  pushCurrent();

  // A final question with no answer is not a usable card.
  return final ? cards.filter((card) => card.a.length > 0) : cards;
}
