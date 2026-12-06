// Live eval: runs the real model check on every sample draft and scores the
// final statuses (after the verifier) against the answer key in samples.js.
//
//   GEMINI_API_KEY=... npm run eval        (or put the key in .env)
//
// For each expected claim we find the model's claim that overlaps it in the
// draft and compare statuses. Writes evals/latest.md.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, '.env'))) {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const { checkPrompt, streamModel, providerInfo } = await import('../api/_llm.js');
const { PROMPT_VERSION } = await import('../api/_prompts.js');
const { SAMPLES } = await import('../public/samples.js');
const { verifyClaim, readLines, locate, STATUS } = await import('../public/verify.js');

const info = providerInfo();
if (info.provider === 'mock') console.log('No API key found: running against mock output (this only tests the plumbing).\n');

const FLAG = new Set(['mis', 'uns']);
const rows = [];
let agree = 0, total = 0, flagsCaught = 0, flagsTotal = 0, falseFlags = 0, okTotal = 0;

for (const s of SAMPLES) {
  const sources = [...s.sources, { name: 'Your message', text: s.request }];
  const { system, user } = checkPrompt({ request: s.request, sources: s.sources, draft: s.draft });
  let out = '';
  const t0 = Date.now();
  await streamModel({ system, user, onText: t => (out += t), temperature: 0, maxTokens: 16000, mock: s.report.map(r => JSON.stringify(r)).join('\n') + '\n' });
  const ms = Date.now() - t0;
  const got = readLines(out + '\n').items.map(r => verifyClaim(r, sources));
  const gotPos = got.map(c => ({ c, at: locate(s.draft, c.text) })).filter(x => x.at);
  let from = 0;
  s.report.forEach((exp, i) => {
    const at = locate(s.draft, exp.claim, from);
    from = at ? at.end : from;
    const want = s.expected[i];
    const overlapping = at ? gotPos.filter(g => g.at.start < at.end && g.at.end > at.start) : [];
    // If several model claims cover this span, the most severe status wins.
    const sev = { uns: 4, mis: 3, calc: 2, src: 1, jdg: 0 };
    const status = overlapping.length ? overlapping.map(g => g.c.status).sort((a, b) => sev[b] - sev[a])[0] : 'missed';
    const ok = status === want || (want === 'calc' && status === 'src') || (want === 'src' && status === 'calc');
    total++; if (ok) agree++;
    if (FLAG.has(want)) { flagsTotal++; if (FLAG.has(status)) flagsCaught++; }
    else if (want !== 'jdg') { okTotal++; if (FLAG.has(status)) falseFlags++; }
    rows.push({ sample: s.id, claim: exp.claim, want, status, ok });
  });
  console.log(`${s.id}: ${got.length} claims reported in ${(ms / 1000).toFixed(1)}s`);
}

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : 'n/a');
const lines = [
  `# Receipts eval`,
  ``,
  `Provider: ${info.provider} · model: ${info.model} · prompt: ${PROMPT_VERSION} · run: ${new Date().toISOString()}`,
  ``,
  `| Measure | Result |`,
  `|---|---|`,
  `| Claims with the expected status | ${agree}/${total} (${pct(agree, total)}) |`,
  `| Planted errors flagged (mismatch or unsupported) | ${flagsCaught}/${flagsTotal} (${pct(flagsCaught, flagsTotal)}) |`,
  `| Correct claims wrongly flagged | ${falseFlags}/${okTotal} |`,
  ``,
  `| Sample | Claim | Expected | Got | |`,
  `|---|---|---|---|---|`,
  ...rows.map(r => `| ${r.sample} | ${r.claim.replace(/\|/g, '/')} | ${STATUS[r.want]} | ${STATUS[r.status] || r.status} | ${r.ok ? '✓' : '✗'} |`),
];
mkdirSync(join(root, 'evals'), { recursive: true });
writeFileSync(join(root, 'evals', 'latest.md'), lines.join('\n') + '\n');
console.log(`\nExpected status: ${agree}/${total}. Planted errors flagged: ${flagsCaught}/${flagsTotal}. False flags: ${falseFlags}/${okTotal}.`);
console.log('Full table: evals/latest.md');
