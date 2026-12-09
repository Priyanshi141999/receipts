// Shared eval logic: the cases (samples + test sets) and the scorer.
// Used by the eval page (public/eval.html) and scripts/eval-live.mjs.
import { SAMPLES } from './samples.js';
import { TESTSETS } from './testsets.js';
import { verifyClaim, readLines, locate } from './verify.js';

export const CASES = [
  ...SAMPLES.map(s => ({
    id: `sample-${s.id}`,
    title: `Sample: ${s.tab.toLowerCase()}, ${s.sub.toLowerCase()}`,
    sources: s.sources.map(({ name, text }) => ({ name, text })),
    request: s.request,
    draft: s.draft,
    key: s.report.map((r, i) => [r.claim, s.expected.at(i)]),
  })),
  ...TESTSETS.map(t => ({ ...t, id: `set-${t.id}`, request: '' })),
];

const FLAG = new Set(['mis', 'uns']);
const SEVERITY = { uns: 4, mis: 3, calc: 2, src: 1, jdg: 0 };
const sameFamily = (a, b) => a === b || (a === 'src' && b === 'calc') || (a === 'calc' && b === 'src');

// Scores one model output (NDJSON text) against a case's answer key.
// For each expected claim, the model claims that overlap it in the draft are
// found; if several do, the most severe status counts.
export function scoreCase(c, output) {
  const sources = c.request ? [...c.sources, { name: 'Your message', text: c.request }] : c.sources;
  const got = readLines(output + '\n').items.map(r => verifyClaim(r, sources)).filter(x => x.text);
  const placed = got.map(x => ({ x, at: locate(c.draft, x.text) })).filter(p => p.at);
  let from = 0;
  const rows = c.key.map(([claim, want]) => {
    const at = locate(c.draft, claim, from);
    if (at) from = at.end;
    const hits = at ? placed.filter(p => p.at.start < at.end && p.at.end > at.start) : [];
    const status = hits.length ? hits.map(p => p.x.status).sort((a, b) => SEVERITY[b] - SEVERITY[a]).at(0) : 'missed';
    const ok = sameFamily(status, want);
    return { claim, want, status, ok, note: hits.map(p => p.x.note).filter(Boolean).at(0) || '' };
  });
  const t = { claims: rows.length, agree: 0, errors: 0, caught: 0, correct: 0, falseFlags: 0, flagged: 0, reported: got.length };
  for (const r of rows) {
    if (r.ok) t.agree++;
    if (FLAG.has(r.status)) t.flagged++;
    if (FLAG.has(r.want)) { t.errors++; if (FLAG.has(r.status)) t.caught++; }
    else if (r.want !== 'jdg') { t.correct++; if (FLAG.has(r.status)) t.falseFlags++; }
  }
  return { rows, totals: t };
}

export function sumTotals(list) {
  const s = { claims: 0, agree: 0, errors: 0, caught: 0, correct: 0, falseFlags: 0, flagged: 0, reported: 0 };
  for (const t of list) for (const k of Object.keys(s)) s[k] += t[k];
  return s;
}

// Recall: share of planted errors that Receipts flagged.
// Precision: share of Receipts' flags (on answer-key claims) that were real errors.
export function rates(t) {
  return {
    recall: t.errors ? t.caught / t.errors : null,
    precision: t.flagged ? t.caught / t.flagged : null,
    falseFlagRate: t.correct ? t.falseFlags / t.correct : null,
    accuracy: t.claims ? t.agree / t.claims : null,
  };
}
