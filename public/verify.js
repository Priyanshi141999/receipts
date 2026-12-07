// Receipts verifier: the deterministic half of the check.
//
// The model reads the draft and the sources and reports each claim with a
// quoted passage (and, for calculations, the inputs and the formula).
// This file does not trust any of that. It:
//   1. finds each quoted passage in the actual source text (or flags it),
//   2. confirms each calculation input appears in its quoted passage,
//   3. re-runs every calculation itself and compares it with the draft,
// and only then assigns the status the person sees.
// It runs in the browser and in Node (tests and evals use the same code).

export const STATUS = {
  src: 'Sourced',
  calc: 'Calculated',
  mis: 'Mismatch',
  uns: 'Unsupported',
  jdg: 'Judgment',
};

// ---------- text normalisation ----------

// A comma is a digit separator only when 2 or 3 digits follow it and then a non-digit
// (1,214 · 4,20,000), so a CSV row like "week 4,1026" reads as 4 and 1026.
const NUM = String.raw`\d+(?:,\d{2,3}(?!\d))*(?:\.\d+)?`;
const TOKEN_RX = new RegExp(`${NUM}|[\\p{L}\\p{M}]+|[₹$€£%]`, 'gu');

function cleanChars(s) {
  return String(s || '')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/ /g, ' ');
}

// Tokens with their character positions, numbers with separators removed.
export function tokenize(s) {
  const text = cleanChars(s);
  const out = [];
  for (const m of text.matchAll(TOKEN_RX)) {
    let t = m[0].toLowerCase();
    if (/^\d/.test(t)) t = t.replace(/,/g, '').replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
    out.push({ t, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

// Finds `needle` inside `hay` by tokens. Exact runs first, then a tolerant
// in-order match (punctuation, separators and a few changed words allowed).
export function findTokens(hayTokens, needle, minScore = 0.85) {
  const q = tokenize(needle).map(x => x.t);
  const m = q.length;
  if (!m) return null;
  const h = hayTokens;
  for (let i = 0; i + m <= h.length; i++) {
    if (h[i].t !== q[0]) continue;
    let j = 1;
    while (j < m && h[i + j].t === q[j]) j++;
    if (j === m) return { score: 1, start: h[i].start, end: h[i + m - 1].end };
  }
  if (m < 4) return null;
  let best = null;
  const slack = Math.max(2, Math.ceil(m * 0.25));
  for (let i = 0; i < h.length; i++) {
    if (!q.slice(0, 3).includes(h[i].t)) continue;
    let qi = 0, hit = 0, last = i;
    const lim = Math.min(h.length, i + m + slack);
    for (let k = i; k < lim && qi < m; k++) {
      let look = qi;
      while (look < m && look < qi + 3 && q[look] !== h[k].t) look++;
      if (look < m && q[look] === h[k].t) { hit++; qi = look + 1; last = k; }
    }
    const score = hit / m;
    if (!best || score > best.score) best = { score, i, last, start: h[i].start, end: h[last].end };
  }
  if (!best || best.score < minScore) return null;
  // A near match may differ in wording, never in numbers: every number in the
  // needle must appear in the matched stretch of the haystack.
  const window = new Set(h.slice(best.i, best.last + 1).map(x => x.t));
  if (q.some(t => /^\d/.test(t) && !window.has(t))) return null;
  return { score: best.score, start: best.start, end: best.end };
}

const tokenCache = new WeakMap();
function sourceTokens(src) {
  let t = tokenCache.get(src);
  if (!t) { t = tokenize(src.text); tokenCache.set(src, t); }
  return t;
}

// Where in a source a position falls: "p. 9", "Summary sheet", "slide 3".
export function locationOf(text, index) {
  const before = text.slice(0, index);
  const rx = /\[\[(Page|Sheet|Slide):? ?([^\]]+)\]\]/g;
  let m, last = null;
  while ((m = rx.exec(before))) last = m;
  if (!last) return '';
  const [, kind, val] = last;
  return kind === 'Page' ? `p. ${val.trim()}` : kind === 'Slide' ? `slide ${val.trim()}` : `${val.trim()} sheet`;
}

export function findSource(sources, name) {
  if (!name) return null;
  const n = name.trim().toLowerCase();
  return sources.find(s => s.name.toLowerCase() === n)
    || sources.find(s => s.name.toLowerCase().includes(n) || n.includes(s.name.toLowerCase()))
    || null;
}

// Looks for a quoted passage in the named source, then in every source.
export function findQuote(sources, name, quote) {
  if (!quote || !quote.trim()) return null;
  const named = findSource(sources, name);
  const order = named ? [named, ...sources.filter(s => s !== named)] : sources;
  for (const src of order) {
    const hit = findTokens(sourceTokens(src), quote);
    if (hit) return { source: src, score: hit.score, start: hit.start, end: hit.end, loc: locationOf(src.text, hit.start), passage: src.text.slice(hit.start, hit.end) };
  }
  return null;
}

// ---------- numbers and arithmetic ----------

export function numbersIn(s) {
  return [...cleanChars(s).matchAll(new RegExp(NUM, 'g'))].map(m => parseFloat(m[0].replace(/,/g, '')));
}

const SCALES = [1, 10, 100, 1e3, 1e5, 1e6, 1e7, 1e9];
// True if `value` appears in `text`, allowing unit scaling (lakh, crore, %, thousand...).
export function valueInText(value, text) {
  if (typeof value !== 'number' || !isFinite(value)) return false;
  const nums = numbersIn(text);
  if (value === 0) return nums.includes(0);
  return nums.some(n => SCALES.some(k => close(n, value * k) || close(n * k, value)));
}
const close = (a, b) => Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 0.006);

// Small arithmetic parser: numbers, names, + - * / and parentheses. No eval.
export function evaluate(expr, vars) {
  const src = String(expr || '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  const toks = src.match(/\d+(?:\.\d+)?|[a-zA-Z_]\w*|[-+*/()]|\S/g) || [];
  let i = 0;
  const peek = () => toks[i];
  const take = () => toks[i++];
  function primary() {
    const t = take();
    if (t === undefined) throw new Error('Expression ended early');
    if (t === '(') { const v = sum(); if (take() !== ')') throw new Error('Missing )'); return v; }
    if (t === '-') return -primary();
    if (t === '+') return primary();
    if (/^\d/.test(t)) return parseFloat(t);
    if (/^[a-zA-Z_]/.test(t)) {
      if (!(t in vars)) throw new Error(`Unknown input "${t}"`);
      return vars[t];
    }
    throw new Error(`Unexpected "${t}"`);
  }
  function product() {
    let v = primary();
    while (peek() === '*' || peek() === '/') {
      const op = take(); const r = primary();
      if (op === '/' && r === 0) throw new Error('Division by zero');
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function sum() {
    let v = product();
    while (peek() === '+' || peek() === '-') { const op = take(); const r = product(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  const v = sum();
  if (i !== toks.length) throw new Error(`Unexpected "${toks[i]}"`);
  if (!isFinite(v)) throw new Error('Result is not a number');
  return v;
}

const decimals = n => { const s = String(n); const d = s.split('.')[1]; return d ? d.length : 0; };

// A stated figure matches if it equals the computed one at the precision the
// draft used, or is within 1.5% (drafts say "about").
export function matches(stated, computed) {
  if (typeof stated !== 'number' || !isFinite(stated)) return false;
  const d = decimals(stated);
  if (Math.abs(computed - stated) <= 0.5 * 10 ** -d + 1e-9) return true;
  return stated !== 0 && Math.abs(computed - stated) / Math.abs(stated) <= 0.015;
}

export function fmt(n, d) {
  const v = d == null ? Math.round(n * 100) / 100 : Number(n.toFixed(d));
  return v.toLocaleString('en-IN', { maximumFractionDigits: d == null ? 2 : d, minimumFractionDigits: d == null ? 0 : d });
}

// Replaces the stated number in the claim with the computed one, same precision.
function autoFix(claimText, stated, computed) {
  const d = Math.max(decimals(stated), Math.abs(computed) < 10 ? 1 : 0);
  const want = Number(computed.toFixed(d));
  const rx = /\d[\d,]*(?:\.\d+)?/g;
  let m;
  while ((m = rx.exec(claimText))) {
    if (parseFloat(m[0].replace(/,/g, '')) === stated) {
      return claimText.slice(0, m.index) + want.toLocaleString('en-IN', { maximumFractionDigits: d }) + claimText.slice(m.index + m[0].length);
    }
  }
  return '';
}

// ---------- claims ----------

// Parses NDJSON from a growing buffer. Returns parsed objects and the unparsed tail.
export function readLines(buffer) {
  const lines = buffer.split('\n');
  const rest = lines.pop();
  const items = [];
  for (const raw of lines) {
    const line = raw.trim().replace(/^```\w*$/, '').replace(/,$/, '');
    if (!line.startsWith('{')) continue;
    try { items.push(JSON.parse(line)); } catch { /* skip a malformed line */ }
  }
  return { items, rest };
}

// Turns one raw model report into a verified claim.
export function verifyClaim(raw, sources) {
  const kind = raw.kind === 'calc' || raw.kind === 'judgment' ? raw.kind : 'fact';
  const c = {
    text: String(raw.claim || '').trim(),
    kind,
    note: String(raw.note || '').trim(),
    fix: String(raw.fix || '').trim(),
    checks: [],
    status: 'uns',
  };
  if (kind === 'judgment') {
    c.status = 'jdg';
    return c;
  }

  if (kind === 'fact') {
    const verdict = ['supported', 'contradicted', 'not_found'].includes(raw.verdict) ? raw.verdict : 'not_found';
    c.verdict = verdict;
    const hit = findQuote(sources, raw.source, raw.quote);
    if (hit) c.evidence = { source: hit.source.name, loc: hit.loc, passage: hit.passage, start: hit.start, end: hit.end, exact: hit.score === 1 };
    if (verdict === 'not_found') {
      c.status = 'uns';
      c.checks.push({ ok: false, text: hit ? 'No source says this. The closest passage is shown.' : `Not found in ${sources.length === 1 ? 'your file' : `any of your ${sources.length} sources`}.` });
      return c;
    }
    if (!hit) {
      c.status = 'uns';
      c.modelQuote = raw.quote || '';
      c.modelNote = c.note;
      c.note = `The model said ${raw.source ? raw.source : 'a source'} supports this, but the passage it quoted is not in ${raw.source ? 'that file' : 'your files'}. Treat the claim as unverified until you find a real source.`;
      c.checks.push({ ok: false, text: raw.quote ? `The passage the model cited is not in ${raw.source || 'your files'}. Treat this claim as unverified.` : 'The model gave no passage to check.' });
      return c;
    }
    c.checks.push({ ok: true, text: `Passage found in ${hit.source.name}${hit.loc ? `, ${hit.loc}` : ''}${hit.score < 1 ? ' (near-exact match)' : ''}.` });
    c.status = verdict === 'supported' ? 'src' : 'mis';
    if (verdict === 'contradicted') c.checks.push({ ok: false, text: 'The source says something different.' });
    return c;
  }

  // calc
  const inputs = Array.isArray(raw.inputs) ? raw.inputs.slice(0, 12) : [];
  const vars = {};
  let traced = true;
  c.inputs = inputs.map(inp => {
    const name = String(inp.name || '').trim();
    const value = typeof inp.value === 'number' ? inp.value : parseFloat(inp.value);
    vars[name] = value;
    const hit = findQuote(sources, inp.source, inp.quote);
    const inText = hit ? valueInText(value, hit.passage) || valueInText(value, inp.quote) : false;
    const ok = !!hit && inText;
    if (!ok) traced = false;
    return {
      name, value, label: String(inp.label || name),
      source: hit ? hit.source.name : String(inp.source || ''),
      loc: hit ? hit.loc : '',
      passage: hit ? hit.passage : '',
      start: hit ? hit.start : -1,
      end: hit ? hit.end : -1,
      ok,
      why: !hit ? 'passage not found in the source' : !inText ? 'number not in the cited passage' : '',
    };
  });
  c.expression = String(raw.expression || '');
  c.stated = typeof raw.stated === 'number' ? raw.stated : parseFloat(raw.stated);
  c.unit = String(raw.unit || '');
  try {
    c.computed = evaluate(c.expression, vars);
  } catch (e) {
    c.status = 'uns';
    c.checks.push({ ok: false, text: `The calculation could not be re-run (${e.message}).` });
    return c;
  }
  const good = matches(c.stated, c.computed);
  const shown = `${fmt(c.computed)}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''}`;
  c.checks.push(traced
    ? { ok: true, text: `All ${inputs.length} inputs traced to your sources.` }
    : { ok: false, text: 'An input could not be traced to your sources.' });
  c.checks.push(good
    ? { ok: true, text: `Re-run by code: ${shown}, which matches the draft.` }
    : { ok: false, text: `Re-run by code: ${shown}. The draft says ${fmt(c.stated)}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''}.` });
  if (!traced) {
    c.status = 'uns';
    c.note = `${c.note ? c.note + ' ' : ''}At least one input could not be found in your sources, so this figure is unverified.`.trim();
  }
  else c.status = good ? 'calc' : 'mis';
  if (!good && !c.fix) c.fix = autoFix(c.text, c.stated, c.computed);
  return c;
}

// Finds where a claim sits in the draft, searching forward from `from`.
export function locate(draft, text, from = 0) {
  if (!text) return null;
  let i = draft.indexOf(text, from);
  if (i < 0) i = draft.indexOf(text);
  if (i >= 0) return { start: i, end: i + text.length, exact: true };
  const toks = tokenize(draft);
  const startTok = toks.findIndex(t => t.start >= from);
  const after = startTok >= 0 ? toks.slice(startTok) : [];
  const hit = findTokens(after, text, 0.9) || findTokens(toks, text, 0.9);
  return hit ? { start: hit.start, end: hit.end, exact: false } : null;
}
