// Live eval from the command line: runs the real model check on every case
// (3 samples + 4 test sets) and scores it with the same code as /eval.html.
//   GEMINI_API_KEY=... npm run eval     (or put the key in .env)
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
const { CASES, scoreCase, sumTotals } = await import('../public/evalcore.js');
const { STATUS } = await import('../public/verify.js');
const { mockFor } = await import('../api/_mock.js');

const label = s => STATUS[s] || (s === 'missed' ? 'Not reported' : s);
const done = [];
for (const c of CASES) {
  const { system, user } = checkPrompt({ request: c.request, sources: c.sources, draft: c.draft });
  let out = '';
  const t0 = Date.now();
  await streamModel({ system, user, onText: t => (out += t), temperature: 0, maxTokens: 16000, mock: mockFor({ request: c.request, draft: c.draft }).check });
  const r = { c, ...scoreCase(c, out), secs: (Date.now() - t0) / 1000 };
  done.push(r);
  console.log(`${c.title}: ${r.totals.caught}/${r.totals.errors} errors flagged, ${r.totals.falseFlags} false flags, ${r.secs.toFixed(0)}s`);
}
const t = sumTotals(done.map(r => r.totals));
const info = providerInfo();
const lines = [
  '# Receipts eval', '',
  `Provider: ${info.provider} · model: ${info.model} · prompt: ${PROMPT_VERSION} · run: ${new Date().toISOString()}`, '',
  '| Measure | Result |', '|---|---|',
  `| Planted errors flagged | ${t.caught}/${t.errors} |`,
  `| Correct claims wrongly flagged | ${t.falseFlags}/${t.correct} |`,
  `| Claims with the expected status | ${t.agree}/${t.claims} |`, '',
  '| Case | Claim | Expected | Got | |', '|---|---|---|---|---|',
  ...done.flatMap(r => r.rows.map(x => `| ${r.c.title} | ${x.claim.replace(/\|/g, '/')} | ${label(x.want)} | ${label(x.status)} | ${x.ok ? '✓' : '✗'} |`)),
];
mkdirSync(join(root, 'evals'), { recursive: true });
writeFileSync(join(root, 'evals', 'latest.md'), lines.join('\n') + '\n');
console.log(`\nPlanted errors flagged: ${t.caught}/${t.errors}. False flags: ${t.falseFlags}/${t.correct}. Expected status: ${t.agree}/${t.claims}.\nFull table: evals/latest.md`);
