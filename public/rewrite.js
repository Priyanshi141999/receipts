// "Remove" a claim without leaving a broken sentence.
// The model rewrites only the sentence that held the claim; code then checks
// the rewrite before it is accepted (same rule as the rest of Receipts:
// the model writes, code checks).

import { numbersIn } from './verify.js';

const LINE_PREFIX = /^\s*(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+)/;

// The sentence around draft[start:end]: from the previous sentence end (or line
// start, after any list or heading marker) to the next sentence end (or line end).
export function sentenceAround(draft, start, end) {
  let s = start;
  while (s > 0) {
    const ch = draft[s - 1];
    if (ch === '\n') break;
    if (/[.!?]/.test(ch) && /\s/.test(draft[s] || ' ')) break;
    s--;
  }
  const lineStart = s === 0 || draft[s - 1] === '\n';
  if (lineStart) {
    const m = draft.slice(s).match(LINE_PREFIX);
    if (m) s += m[0].length;
  }
  while (s < start && /\s/.test(draft[s])) s++;
  let e = end;
  while (e < draft.length) {
    const ch = draft[e];
    if (ch === '\n') break;
    if (/[.!?]/.test(ch) && (e + 1 >= draft.length || /\s/.test(draft[e + 1]))) { e++; break; }
    e++;
  }
  return { start: s, end: e, text: draft.slice(s, e) };
}

// Cleans what the model returns: one line, no wrapping quotes or fences.
export function cleanRewrite(text) {
  let t = String(text || '').trim().replace(/^```\w*\s*|\s*```$/g, '').trim();
  if (/^["“].*["”]$/.test(t)) t = t.slice(1, -1).trim();
  return t.split('\n').map(x => x.trim()).filter(Boolean).join(' ');
}

// Code's check on a rewrite. It must not:
//   - keep the removed claim,
//   - bring in a number that wasn't already in the sentence outside the removed claim,
//   - drop a claim the user is keeping (the claim would lose its receipt).
export function checkRewrite({ before, remove, keep = [], after }) {
  if (after && remove && after.includes(remove)) return { ok: false, why: 'the removed claim is still in the sentence' };
  const outside = before.split(remove).join(' ');
  const allowed = new Set(numbersIn(outside));
  const added = numbersIn(after).filter(n => !allowed.has(n));
  if (added.length) return { ok: false, why: `it added a number (${added[0]}) that wasn't in the sentence` };
  const lost = keep.filter(k => k && !after.includes(k));
  if (lost.length) return { ok: false, why: 'it changed the wording of another claim in the sentence' };
  return { ok: true };
}

// Plain cut used for mock mode and as the fallback: remove the words, tidy the punctuation.
export function naiveRemove(sentence, remove) {
  const t = sentence.split(remove).join('')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/,\s*([.;:!?])/g, '$1')
    .replace(/^(?:[,;:]\s*|(?:and|but|or|so)\s+)+/i, '')
    .replace(/,?\s+(?:and|but|or)\s*([.!?])$/i, '$1')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(t.replace(/[.!?]$/, ''))) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}
