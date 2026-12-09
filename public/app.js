import { STATUS, verifyClaim, locate, readLines, fmt } from './verify.js';
import { readFile, ACCEPT } from './parse.js';
import { SAMPLES } from './samples.js';
import { sentenceAround, cleanRewrite, checkRewrite } from './rewrite.js';

const ERROR_MARK = '<<RECEIPTS_ERROR>>';
const ORDER = ['src', 'calc', 'mis', 'uns', 'jdg'];
const RES = { fixed: 'Fixed with source', kept: 'Kept as written', removed: 'Removed', removing: 'Rewriting the sentence…', opinion: 'Marked as your view' };
const FILE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/></svg>';
const RECEIPT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5h14v19l-2.4-1.6-2.3 1.6-2.3-1.6-2.3 1.6-2.4-1.6L5 21.5z"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/></svg>';
const MAX_FILES = 6;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  mode: 'write',
  files: [],        // {id, name, text, meta, state: 'reading'|'ok'|'error', err}
  phase: 'setup',   // setup | drafting | checking | done | error
  request: '',
  draft: '',
  claims: [],
  sel: null,
  filt: null,
  sheet: null,
  error: null,
  example: null,    // sample id when showing a saved example result
  ctrl: null,
  provider: null,
};
let fileSeq = 0;

// ---------- sources ----------

const readySources = () => S.files.filter(f => f.state === 'ok').map(f => ({ name: f.name, text: f.text }));
const checkSources = () => {
  const src = readySources();
  return S.request.trim() ? [...src, { name: 'Your message', text: S.request }] : src;
};

async function addFiles(list) {
  for (const file of list) {
    if (S.files.length >= MAX_FILES) { formError(`Up to ${MAX_FILES} files for now.`); break; }
    if (S.files.some(f => f.name === file.name)) continue;
    const f = { id: ++fileSeq, name: file.name, state: 'reading', meta: 'Reading…' };
    S.files.push(f);
    renderFiles();
    try {
      const out = await readFile(file);
      Object.assign(f, out, { state: 'ok' });
    } catch (e) {
      Object.assign(f, { state: 'error', meta: e.message || 'Could not read this file.' });
    }
    renderFiles();
  }
}

function renderFiles() {
  $('fileList').innerHTML = S.files.map(f => `<div class="frow${f.state === 'error' ? ' err' : ''}">${FILE_SVG}<span class="nm">${esc(f.name)}</span><span class="mt">${esc(f.meta)}</span><button class="x" data-rmfile="${f.id}" aria-label="Remove ${esc(f.name)}">×</button></div>`).join('');
}

// ---------- streaming ----------

async function post(url, body, onText, signal) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.ok) {
    let e = {};
    try { e = await r.json(); } catch { /* not JSON */ }
    throw Object.assign(new Error(e.message || (r.status === 504 ? 'This took longer than the server allows. The free model is probably slow right now; try again in a few minutes.' : `The server returned an error (${r.status}).`)), { code: e.code || 'http' });
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let all = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const t = dec.decode(value, { stream: true });
    all += t;
    const k = all.indexOf(ERROR_MARK);
    if (k >= 0) {
      let e = {};
      try { e = JSON.parse(all.slice(k + ERROR_MARK.length).split('\n')[0]); } catch { /* partial */ }
      throw Object.assign(new Error(e.message || 'The model stopped unexpectedly.'), { code: e.code || 'stream' });
    }
    onText(t, all);
  }
  return all;
}

const cleanDraft = t => t.replace(/^\s*```(?:markdown|md)?\s*\n/i, '').replace(/\n```\s*$/, '').trim();

// ---------- runs ----------

async function run() {
  formError('');
  if (S.files.some(f => f.state === 'reading')) return formError('Wait for your files to finish reading.');
  if (!readySources().length) return formError('Add at least one source file the check can read.');
  S.request = $('req').value.trim();
  if (S.mode === 'write' && !S.request) return formError('Tell the assistant what to write.');
  if (S.mode === 'check') {
    const d = $('draftIn').value.trim();
    if (!d) return formError('Paste the draft you want to check.');
    S.draft = d;
  }
  S.example = null;
  showConvo();
  if (S.mode === 'write') {
    const ok = await runDraft();
    if (!ok) return;
  }
  await runCheck();
}

async function runDraft() {
  abort();
  const ctrl = (S.ctrl = new AbortController());
  Object.assign(S, { phase: 'drafting', draft: '', claims: [], sel: null, filt: null, sheet: null, error: null });
  renderAll();
  try {
    await post('/api/draft', { sources: readySources(), request: S.request }, (_t, all) => {
      S.draft = cleanDraft(all);
      renderDoc(true);
    }, ctrl.signal);
    S.draft = cleanDraft(S.draft);
    if (!S.draft) throw Object.assign(new Error('The model returned an empty draft. Try again.'), { code: 'empty' });
    return true;
  } catch (e) {
    if (e.name === 'AbortError') return false;
    fail(e, 'draft');
    return false;
  }
}

async function runCheck() {
  abort();
  const ctrl = (S.ctrl = new AbortController());
  Object.assign(S, { phase: 'checking', claims: [], sel: null, filt: null, sheet: null, error: null, example: null });
  renderAll();
  const sources = checkSources();
  let buf = '';
  const take = items => {
    for (const raw of items) {
      const c = verifyClaim(raw, sources);
      if (!c.text) continue;
      S.claims.push({ ...c, id: `c${S.claims.length + 1}`, orig: c.text, res: null, fresh: true });
    }
  };
  try {
    await post('/api/check', { sources: readySources(), request: S.request, draft: S.draft }, t => {
      buf += t;
      const { items, rest } = readLines(buf);
      buf = rest;
      if (items.length) { take(items); renderDoc(); renderPanel(); }
    }, ctrl.signal);
    take(readLines(buf + '\n').items);
    S.phase = 'done';
    S.sel = firstOpen();
    renderAll();
  } catch (e) {
    if (e.name === 'AbortError') return;
    fail(e, 'check');
  }
}

function fail(e, step) {
  S.phase = 'error';
  S.error = { message: e.message || 'Something went wrong.', code: e.code, step };
  renderAll();
}

function abort() { if (S.ctrl) { S.ctrl.abort(); S.ctrl = null; } }

function openSample(id) {
  const s = SAMPLES.find(x => x.id === id);
  if (!s) return;
  abort();
  S.files = s.sources.map(src => ({ id: ++fileSeq, name: src.name, text: src.text, meta: src.meta, state: 'ok' }));
  S.request = s.request;
  S.draft = s.draft;
  S.mode = 'write';
  const sources = checkSources();
  S.claims = s.report.map((r, i) => ({ ...verifyClaim(r, sources), id: `c${i + 1}`, res: null })).map(c => ({ ...c, orig: c.text }));
  Object.assign(S, { phase: 'done', example: s.id, error: null, filt: null, sheet: null });
  S.sel = firstOpen();
  syncComposer();
  renderFiles();
  showConvo();
  renderAll();
  if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
}

function newCheck() {
  abort();
  Object.assign(S, { phase: 'setup', claims: [], draft: S.mode === 'check' ? S.draft : '', sel: null, filt: null, sheet: null, error: null, example: null });
  $('convo').hidden = true;
  $('setup').hidden = false;
  syncComposer();
  renderPanel();
  history.replaceState(null, '', location.pathname);
  $('setup').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- claim helpers ----------

const eff = c => (c.res === 'fixed' ? 'src' : c.res === 'opinion' ? 'jdg' : c.status);
const isOpen = c => (c.status === 'mis' || c.status === 'uns') && !c.res;
const firstOpen = () => (S.claims.find(isOpen) || S.claims[0] || {}).id || null;
const byId = id => S.claims.find(c => c.id === id);

// Claim positions in the current draft, in order, without overlaps.
function positions() {
  const out = [];
  let from = 0, lastEnd = 0;
  for (const c of S.claims) {
    const at = locate(S.draft, c.text, from);
    if (!at || at.start < lastEnd) { c.inDraft = false; continue; }
    c.inDraft = true;
    out.push({ c, start: at.start, end: at.end });
    from = lastEnd = at.end;
  }
  return out;
}

function act(a) {
  const c = byId(S.sel);
  if (a === 'close') { S.sheet = null; renderDoc(); return; }
  if (a === 'review') { S.sheet = null; S.sel = firstOpen(); renderDoc(); renderPanel(); scrollToEvidence('nearest'); return; }
  if (a === 'flags') { S.sheet = 'flags'; download(true); renderSheet(); return; }
  if (a === 'go') { S.sheet = 'done'; download(false); renderSheet(); return; }
  if (a === 'live') { runCheck(); return; }
  if (a === 'retry') { if (S.error?.step === 'draft') run(); else runCheck(); return; }
  if (!c) return;
  if (c.res === 'removing') return;
  if (a === 'removed') { removeClaim(c); return; }
  if (a === 'undo') {
    if (c.res === 'fixed') replaceInDraft(c, c.orig);
    if (c.res === 'removed' && c.rewrite) undoRewrite(c);
    c.res = null;
    c.rewriteNote = '';
  } else if (a === 'fixed' && c.fix) {
    replaceInDraft(c, c.fix);
    c.res = 'fixed';
  } else if (a === 'kept' || a === 'opinion') c.res = a;
  if (S.sheet === 'done' || S.sheet === 'flags') S.sheet = null;
  renderDoc(); renderPanel();
}

// Remove a claim by having the model rewrite only its sentence, then let code
// check the rewrite (no new numbers, other claims kept word for word). If the
// rewrite fails either way, the claim is struck out and cut at export instead.
async function removeClaim(c) {
  const pos = positions().find(p => p.c === c);
  if (!pos) { c.res = 'removed'; renderDoc(); renderPanel(); return; }
  const sent = sentenceAround(S.draft, pos.start, pos.end);
  const remove = S.draft.slice(pos.start, pos.end);
  const keep = positions()
    .filter(p => p.c !== c && p.c.res !== 'removed' && p.start >= sent.start && p.end <= sent.end)
    .map(p => S.draft.slice(p.start, p.end));
  c.res = 'removing';
  c.rewriteNote = '';
  renderDoc(); renderPanel();
  let after = null, why = '';
  try {
    after = cleanRewrite(await post('/api/rewrite', { sentence: sent.text, remove, keep }, () => {}));
    const chk = checkRewrite({ before: sent.text, remove, keep, after });
    if (!chk.ok) { why = `Code rejected the model's rewrite: ${chk.why}.`; after = null; }
  } catch (e) {
    why = `The sentence couldn't be rewritten (${e.message})`;
  }
  if (after !== null && S.draft.slice(sent.start, sent.end) === sent.text) {
    let a = sent.start, b = sent.end;
    if (!after) { if (S.draft[b] === ' ') b++; else if (a > 0 && S.draft[a - 1] === ' ') a--; }
    c.rewrite = { before: S.draft.slice(a, b), after, prefix: S.draft.slice(Math.max(0, a - 60), a) };
    S.draft = S.draft.slice(0, a) + after + S.draft.slice(b);
  } else {
    c.rewrite = null;
    c.rewriteNote = `${why || 'The sentence changed while it was being rewritten.'} The claim is struck out and will be cut when you export.`;
  }
  c.res = 'removed';
  renderDoc(); renderPanel();
}

function undoRewrite(c) {
  const { before, after, prefix } = c.rewrite;
  let i = S.draft.indexOf(prefix + after);
  if (i >= 0) i += prefix.length;
  else i = after ? S.draft.indexOf(after) : -1;
  if (i >= 0) S.draft = S.draft.slice(0, i) + before + S.draft.slice(i + after.length);
  c.rewrite = null;
}

function replaceInDraft(c, next) {
  const pos = positions().find(p => p.c === c);
  if (!pos) { c.text = next; return; }
  S.draft = S.draft.slice(0, pos.start) + next + S.draft.slice(pos.end);
  c.text = next;
}

// ---------- export ----------

function finalDraft() {
  let d = S.draft;
  const pos = positions().filter(p => p.c.res === 'removed').reverse();
  for (const p of pos) d = d.slice(0, p.start) + d.slice(p.end);
  return d.replace(/[ \t]{2,}/g, ' ').replace(/ ([,.;:])/g, '$1').replace(/,\s*,/g, ',').replace(/\.\s*,/g, '.').trim();
}

function download(withFlags) {
  const lines = [finalDraft(), '', '---', '', '## Receipts', ''];
  let n = 0;
  for (const c of S.claims) {
    if (c.res === 'removed') continue;
    n++;
    const k = eff(c);
    let line = `${n}. **${STATUS[k]}**${c.res ? ` (${RES[c.res].toLowerCase()})` : ''}: "${c.text}"`;
    if (c.evidence) line += `\n   Source: ${c.evidence.source}${c.evidence.loc ? `, ${c.evidence.loc}` : ''}: "${c.evidence.passage.replace(/\s+/g, ' ').replace(/\[\[[^\]]+\]\]/g, '').trim()}"`;
    if (c.kind === 'calc' && typeof c.computed === 'number') line += `\n   Re-computed: ${c.expression} = ${fmt(c.computed)}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''}`;
    if (withFlags && isOpen(c)) line += `\n   ⚠ Not resolved before export. ${c.note}`;
    lines.push(line);
  }
  lines.push('', `Checked by Receipts on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}. Sources: ${readySources().map(s => s.name).join(', ')}.`);
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const title = (S.draft.match(/^#\s+(.+)$/m) || [, 'draft'])[1].replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'draft';
  a.download = `${title} with receipts.md`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- rendering ----------

function showConvo() {
  $('setup').hidden = true;
  $('convo').hidden = false;
  $('convReq').textContent = S.request || (S.mode === 'check' ? 'Check this draft against my files.' : '');
  $('convFiles').innerHTML = readySources().map(s => `<span class="file">${FILE_SVG}<span>${esc(s.name)}</span></span>`).join('');
  const sample = SAMPLES.find(x => x.id === S.example);
  $('convTitle').textContent = sample ? `Sample: ${sample.tab.toLowerCase()}, ${sample.sub.toLowerCase()}` : S.mode === 'check' ? 'Checking your draft' : 'New draft';
}

function syncComposer() {
  $('mode-write').setAttribute('aria-selected', S.mode === 'write');
  $('mode-check').setAttribute('aria-selected', S.mode === 'check');
  $('draftField').hidden = S.mode !== 'check';
  $('reqLabel').textContent = S.mode === 'write' ? 'What should the assistant write?' : 'What was the draft asked to do? (optional)';
  $('run').textContent = S.mode === 'write' ? 'Write and check' : 'Check draft';
  $('req').value = S.request;
  if (S.mode === 'check') $('draftIn').value = S.draft;
}

function formError(msg) {
  $('formErr').hidden = !msg;
  $('formErr').textContent = msg;
}

function inline(text) {
  return esc(text.replace(/\*\*|__/g, '').replace(/(^|\s)\*(\S[^*]*\S)\*/g, '$1$2'));
}

function span(p) {
  const c = p.c, k = eff(c);
  const cls = ['cl', `st-${k}`];
  if (S.sel === c.id) cls.push('sel');
  if (c.res === 'removed') cls.push('rm');
  if (c.fresh) { cls.push('new'); c.fresh = false; }
  const tag = c.res === 'fixed' ? '<span class="tag">fixed</span>' : '';
  return `<span class="${cls.join(' ')}" data-id="${c.id}" tabindex="0" role="button" aria-label="${esc(STATUS[k])} claim">${inline(S.draft.slice(p.start, p.end))}</span>${tag}`;
}

// Markdown-lite with claim highlights. Claims that cross a line are listed in the panel only.
function renderMarkdown(text, pos, streaming) {
  const lines = text.split('\n');
  let off = 0;
  const blocks = [];
  let para = null, list = null;
  const flush = () => {
    if (para) { blocks.push(`<p>${para.join(' ')}</p>`); para = null; }
    if (list) { blocks.push(`<${list.tag}>${list.items.map(i => `<li>${i}</li>`).join('')}</${list.tag}>`); list = null; }
  };
  for (const line of lines) {
    const start = off;
    off += line.length + 1;
    const m = line.match(/^(\s*)(#{1,6}\s+|[-*•]\s+|\d+[.)]\s+)?/);
    const prefix = m[0].length;
    const cs = start + prefix, ce = start + line.length;
    const body = renderRange(cs, ce, text, pos);
    if (!line.trim()) { flush(); continue; }
    const mark = (m[2] || '').trim();
    if (mark.startsWith('#')) {
      flush();
      blocks.push(mark.length === 1 ? `<h2>${body}</h2>` : `<h3>${body}</h3>`);
    } else if (mark && /^[-*•]$/.test(mark)) {
      if (para) flush();
      if (!list || list.tag !== 'ul') { flush(); list = { tag: 'ul', items: [] }; }
      list.items.push(body);
    } else if (mark) {
      if (para) flush();
      if (!list || list.tag !== 'ol') { flush(); list = { tag: 'ol', items: [] }; }
      list.items.push(body);
    } else {
      if (list) flush();
      (para ||= []).push(body);
    }
  }
  flush();
  let html = blocks.join('');
  if (streaming) html = html.replace(/<\/(p|h2|h3|li)>(<\/[uo]l>)?$/, '<span class="caret"></span></$1>$2') || '<p><span class="caret"></span></p>';
  return html || (streaming ? '<p><span class="caret"></span></p>' : '');
}

function renderRange(cs, ce, text, pos) {
  let out = '', i = cs;
  for (const p of pos) {
    if (p.start < cs || p.end > ce) continue;
    out += inline(text.slice(i, p.start)) + span(p);
    i = p.end;
  }
  return out + inline(text.slice(i, ce));
}

function renderDoc(streaming = false) {
  const sample = SAMPLES.find(x => x.id === S.example);
  $('reply').textContent =
    S.phase === 'drafting' ? 'Writing your draft from the files…'
    : S.mode === 'check' && !sample ? 'Here is your draft. Receipts checks it against your files.'
    : sample ? `Here's a draft built from ${sample.sources.length === 1 ? 'your file' : 'your two files'}.`
    : 'Here is the draft, written from your files.';
  $('docName').textContent = (S.draft.match(/^#\s+(.+)$/m) || [, 'Draft'])[1].slice(0, 70);
  const n = S.claims.filter(isOpen).length;
  $('docStat').textContent = S.phase === 'drafting' ? 'Writing…' : S.phase === 'checking' ? 'Checking…' : S.phase === 'error' ? '' : S.claims.length ? (n ? `${n} to review` : 'All clear') : '';
  const pos = S.phase === 'drafting' ? [] : positions();
  $('doc').innerHTML = renderMarkdown(S.draft, pos, streaming || S.phase === 'drafting');
  const busy = S.phase === 'drafting' || S.phase === 'checking';
  $('recheck').disabled = busy || !S.draft;
  $('export').disabled = busy || !S.claims.length;
  renderSheet();
}

function counts() {
  const r = { src: 0, calc: 0, mis: 0, uns: 0, jdg: 0 };
  let rm = 0;
  for (const c of S.claims) { if (c.res === 'removed') rm++; else r[eff(c)]++; }
  return [r, rm];
}

function passageHtml(srcName, start, end) {
  const src = checkSources().find(s => s.name === srcName);
  if (!src || start < 0) return '';
  const t = src.text;
  let a = Math.max(0, start - 160), b = Math.min(t.length, end + 160);
  const cut = t.slice(a, start).search(/(?<=[.!?\n])\s*[^.!?\n]*$/);
  if (cut > 0) a += cut;
  const tail = t.slice(end, b).search(/[.!?\n]/);
  if (tail >= 0) b = end + tail + 1;
  const strip = s => s.replace(/\[\[[^\]]+\]\]\n?/g, '').replace(/\n/g, ' ');
  return `${a > 0 ? '… ' : ''}${esc(strip(t.slice(a, start)))}<mark>${esc(strip(t.slice(start, end)))}</mark>${esc(strip(t.slice(end, b)))}${b < t.length ? ' …' : ''}`;
}

function evidence() {
  const c = byId(S.sel);
  if (!c) return '';
  const k = eff(c);
  let h = `<div class="ev k-${c.status}" id="ev"><div class="acts" style="align-items:center"><span class="pill k-${k}"><span class="dot"></span>${STATUS[k]}</span>${c.res ? `<span class="pill k-jdg">${RES[c.res]}</span>` : ''}</div>`;
  h += `<div class="lab">In the draft</div><p class="draft">${c.res === 'fixed' ? `<s>${esc(c.orig)}</s><br>${esc(c.text)}` : c.res === 'removed' ? `<s>${esc(c.orig)}</s>` : esc(c.text)}</p>`;
  if (c.res === 'removing') h += `<p class="note" style="color:var(--mute)">Rewriting the sentence without this claim. Code will check the rewrite before it goes in.</p>`;
  else if (c.res === 'removed' && c.rewrite) h += `<div class="lab">Sentence rewritten without it</div><p class="draft"><s>${esc(c.rewrite.before.trim())}</s><br>${c.rewrite.after ? esc(c.rewrite.after) : '<em>Sentence removed: nothing else was left in it.</em>'}</p><ul class="checks" style="margin-top:8px"><li>Code checked the rewrite: no new numbers, and every other claim in the sentence kept word for word.</li></ul>`;
  else if (c.res === 'removed' && c.rewriteNote) h += `<p class="note" style="color:var(--mute)">${esc(c.rewriteNote)}</p>`;
  else if (c.inDraft === false) h += `<p class="note" style="color:var(--mute)">The model's wording didn't match the draft exactly, so this claim isn't highlighted in the text.</p>`;
  if (c.kind === 'fact') {
    if (c.evidence) {
      h += `<div class="lab">${c.verdict === 'not_found' ? 'Closest passage in your sources' : 'What the source says'}</div><div class="srcn">${FILE_SVG}${esc(c.evidence.source)}${c.evidence.loc ? `<span>· ${esc(c.evidence.loc)}</span>` : ''}</div><blockquote class="q">${passageHtml(c.evidence.source, c.evidence.start, c.evidence.end)}</blockquote>`;
    } else if (c.modelQuote) {
      h += `<div class="lab">What the model cited (not in your files)</div><blockquote class="q bad">${esc(c.modelQuote)}</blockquote>`;
    } else if (c.status === 'uns') {
      h += `<div class="lab">Searched</div><div class="none">No passage found in ${esc(readySources().map(s => s.name).join(', '))}</div>`;
    }
  }
  if (c.kind === 'calc' && c.inputs) {
    const unit = c.unit === '%' ? '%' : c.unit ? ` ${esc(c.unit)}` : '';
    h += `<div class="lab">Inputs, traced to your sources</div><table class="calc">${c.inputs.map(i => `<tr><td>${esc(i.label)} <small>${i.ok ? `${esc(i.source)}${i.loc ? `, ${esc(i.loc)}` : ''}` : `✗ ${esc(i.why)}`}</small></td><td>${esc(i.name)} = ${esc(fmt(i.value))}</td></tr>`).join('')}`;
    if (typeof c.computed === 'number') h += `<tr class="res"><td>Re-computed by code <small><span class="expr">${esc(c.expression)}</span></small></td><td>${esc(fmt(c.computed))}${unit}</td></tr><tr class="res"><td>The draft says</td><td>${esc(fmt(c.stated))}${unit}</td></tr>`;
    h += '</table>';
  }
  if (c.checks?.length) h += `<div class="lab">How Receipts checked this</div><ul class="checks">${c.checks.map(x => `<li class="${x.ok ? '' : 'no'}">${esc(x.text)}</li>`).join('')}</ul>`;
  if (c.kind === 'judgment' && !c.note) c.note = 'A recommendation or opinion. Receipts does not check it as fact.';
  h += c.note ? `<p class="note">${esc(c.note)}</p>` : '<div style="height:12px"></div>';
  let a = '';
  if (c.res === 'removing') a = '<button class="btn" disabled>Rewriting…</button>';
  else if (c.res) a = '<button class="btn" data-act="undo">Undo</button>';
  else if (c.status === 'mis') a = (c.fix ? '<button class="btn pri" data-act="fixed">Use source value</button>' : '') + `<button class="btn${c.fix ? '' : ' pri'}" data-act="kept">Keep my wording</button><button class="btn" data-act="removed">Remove</button>`;
  else if (c.status === 'uns') a = (c.fix ? '<button class="btn pri" data-act="fixed">Use source wording</button>' : '') + `<button class="btn${c.fix ? '' : ' pri'}" data-act="removed">Remove</button><button class="btn" data-act="opinion">Mark as my view</button>`;
  if (c.fix && !c.res && (c.status === 'mis' || c.status === 'uns')) h += `<div class="lab">Suggested fix</div><p class="draft" style="margin-bottom:12px">${esc(c.fix)}</p>`;
  return h + (a ? `<div class="acts">${a}</div>` : '') + '</div>';
}

function renderPanel() {
  const head = (sub) => `<div class="rh"><h2>${RECEIPT_SVG}Receipts</h2><small>${sub}</small></div>`;
  const nSrc = checkSources().length;
  let h = '';
  if (S.phase === 'setup') {
    h = head('') + `<div class="idle"><p>Add your files and a request, or paste a draft. Every claim in the draft will appear here with one of five statuses:</p><ul>${ORDER.map(k => `<li class="k-${k}"><span class="dot"></span><span><b>${STATUS[k]}</b>: ${{ src: 'a passage in your files says the same', calc: 'worked out from sourced numbers, and code agrees', mis: 'the source says something different, or the maths is off', uns: 'nothing in your files backs it', jdg: 'an opinion or recommendation, left to you' }[k]}</span></li>`).join('')}</ul></div>`;
  } else if (S.phase === 'drafting') {
    h = head('Waiting for the draft') + '<div class="prog"><i></i></div><div class="idle"><p>The check starts as soon as the draft is written.</p></div>';
  } else if (S.phase === 'error' && !S.claims.length) {
    h = head('') + `<div class="err"><p>${esc(S.error.message)}</p><div class="acts"><button class="btn" data-act="retry">Try again</button>${S.error.code === 'rate_limited' ? '' : ''}</div></div><div class="idle"><p>The samples below the form work without the model: use <b>New check</b> and open one.</p></div>`;
  } else {
    const [r, rm] = counts();
    const tot = S.claims.length;
    const n = S.claims.filter(isOpen).length;
    h = head(S.phase === 'checking' ? `${tot} claim${tot === 1 ? '' : 's'} checked so far` : `${tot} claims · ${nSrc} source${nSrc === 1 ? '' : 's'}`);
    if (S.phase === 'checking') h += '<div class="prog"><i></i></div>';
    else h += `<div class="seg">${ORDER.map(k => r[k] ? `<i class="k-${k}" style="width:${(r[k] / Math.max(tot, 1)) * 100}%;background:var(--c)"></i>` : '').join('')}${rm ? `<i style="width:${(rm / tot) * 100}%;background:var(--line)"></i>` : ''}</div>`;
    if (S.phase === 'error') h += `<div class="err"><p>${esc(S.error.message)}</p><div class="acts"><button class="btn" data-act="retry">Try again</button></div></div>`;
    if (S.example) h += `<div class="eyes info"><span>This is a saved example, so no model was called. The status of each claim was still worked out by the verifier in your browser.</span><button class="btn sm" data-act="live">Run the check live</button></div>`;
    h += `<div class="chips">${ORDER.filter(k => r[k]).map(k => `<button class="chip k-${k}" data-f="${k}" aria-pressed="${S.filt === k}"><span class="dot"></span>${STATUS[k]} <b>${r[k]}</b></button>`).join('')}${rm ? `<span class="chip" style="cursor:default">Removed <b>${rm}</b></span>` : ''}</div>`;
    if (S.phase === 'done') {
      if (!tot) h += '<div class="eyes info"><span>No checkable claims were found in this draft.</span></div>';
      else h += n ? `<div class="eyes"><b>${n}</b><span>${n === 1 ? 'claim needs' : 'claims need'} your eyes before this goes anywhere.</span></div>` : '<div class="eyes ok"><b>✓</b><span>Nothing left to review. Ready to export.</span></div>';
      h += evidence();
    }
    const list = S.claims.filter(c => !S.filt || eff(c) === S.filt);
    h += `<div class="lab" style="margin-top:0">${S.filt ? `${STATUS[S.filt]} claims` : 'All claims, in order'}</div><div class="list">${list.map(c => `<button class="li k-${eff(c)}${S.sel === c.id ? ' on' : ''}${c.res === 'removed' ? ' rmv' : ''}" data-id="${c.id}"><span class="dot"></span><em>${esc(c.text)}</em></button>`).join('')}</div>`;
  }
  $('panel').innerHTML = h;
  renderMobileBar();
}

function renderMobileBar() {
  const show = S.phase !== 'setup';
  $('mb').hidden = !show;
  document.body.classList.toggle('hasmb', show);
  if (!show) return;
  const n = S.claims.filter(isOpen).length;
  $('mb').innerHTML = S.phase === 'drafting' ? '<span>Receipts: waiting for the draft…</span>'
    : S.phase === 'checking' ? `<span>Receipts: ${S.claims.length} claims checked so far…</span>`
    : S.phase === 'error' ? '<span>Receipts: something went wrong</span><b>View</b>'
    : `<span>Receipts: ${S.claims.length} claims checked${n ? `, <strong>${n} need your eyes</strong>` : ', all clear'}</span><b>View</b>`;
}

function renderSheet() {
  const el = $('sheet');
  if (!S.sheet) { el.innerHTML = ''; return; }
  const open = S.claims.filter(isOpen);
  if (S.sheet === 'done') { el.innerHTML = `<div class="sheet"><h4>Downloaded</h4><p>Your draft is saved as a Markdown file with its receipts: each claim keeps its source passage, so whoever reads it next can check it too.</p><div class="acts"><button class="btn" data-act="close">Close</button></div></div>`; return; }
  if (S.sheet === 'flags') { el.innerHTML = `<div class="sheet"><h4>Downloaded with flags</h4><p>Unresolved claims are marked in the receipts, so readers can see what was not verified.</p><div class="acts"><button class="btn" data-act="close">Close</button></div></div>`; return; }
  if (open.length) el.innerHTML = `<div class="sheet"><h4>Hold on: ${open.length} ${open.length === 1 ? 'claim still needs' : 'claims still need'} your eyes</h4><ul>${open.map(c => `<li data-id="${c.id}">${esc(c.text)}</li>`).join('')}</ul><div class="acts"><button class="btn pri" data-act="review">Review first</button><button class="btn" data-act="flags">Export with flags</button></div></div>`;
  else el.innerHTML = `<div class="sheet"><h4>Everything is resolved</h4><p>Every claim is sourced, calculated, fixed, removed or marked as your view.</p><div class="acts"><button class="btn pri" data-act="go">Download with receipts</button></div></div>`;
}

function renderAll() { renderDoc(); renderPanel(); }

function scrollToEvidence(block = 'start') {
  const e = $('ev');
  if (e) e.scrollIntoView({ behavior: 'smooth', block });
}

// ---------- events ----------

function setMode(m) {
  S.mode = m;
  S.request = $('req').value;
  syncComposer();
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-mode],[data-rmfile],[data-sample],[data-id],[data-act],[data-f],#run,#choose,#newCheck,#recheck,#export,#mb');
  if (!t) return;
  if (t.dataset.mode) return setMode(t.dataset.mode);
  if (t.dataset.rmfile) { S.files = S.files.filter(f => String(f.id) !== t.dataset.rmfile); renderFiles(); return; }
  if (t.dataset.sample) return openSample(t.dataset.sample);
  if (t.id === 'run') return run();
  if (t.id === 'choose') return $('file').click();
  if (t.id === 'newCheck') return newCheck();
  if (t.id === 'recheck') return runCheck();
  if (t.id === 'mb') return $('panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (t.id === 'export') {
    S.sheet = S.claims.some(isOpen) ? 'gate' : 'ready';
    renderSheet();
    $('sheet').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (t.dataset.f) { S.filt = S.filt === t.dataset.f ? null : t.dataset.f; renderPanel(); return; }
  if (t.dataset.act) return act(t.dataset.act);
  if (t.dataset.id && S.phase !== 'drafting') {
    S.sel = t.dataset.id;
    renderDoc(); renderPanel();
    if (innerWidth < 960 && (t.closest('#doc') || t.closest('#sheet'))) scrollToEvidence();
  }
});

document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('cl')) { e.preventDefault(); e.target.click(); }
});

$('file').accept = ACCEPT;
$('file').addEventListener('change', e => { addFiles([...e.target.files]); e.target.value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => addFiles([...e.dataTransfer.files]));

$('sampleBtns').innerHTML = SAMPLES.map(s => `<button class="sbtn" data-sample="${s.id}"><b>${esc(s.tab)}</b><span>${esc(s.sub)}</span></button>`).join('');

fetch('/api/health').then(r => r.json()).then(h => {
  S.provider = h;
  $('modelInfo').textContent = h.provider === 'mock' ? 'Demo mode: no API key is set, so live runs return canned output.' : `Live checks run on ${h.model} (${h.provider === 'gemini' ? 'Google Gemini API' : 'Anthropic API'}). The verifier runs in your browser.`;
  if (h.provider === 'mock') { $('banner').hidden = false; $('banner').innerHTML = '<div class="wrap">Demo mode: no API key is configured on this server, so live runs return canned output. The samples show real verifier results.</div>'; }
}).catch(() => {});

syncComposer();
renderPanel();
const startSample = location.hash.slice(1);
if (SAMPLES.some(s => s.id === startSample)) openSample(startSample);
