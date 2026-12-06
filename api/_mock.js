// Canned model output for local development without an API key
// (LLM_PROVIDER=mock, or no key set). Never used when a key is configured.
import { SAMPLES, toNDJSON } from '../public/samples.js';

export function mockFor({ request = '', draft = '' }) {
  const s = SAMPLES.find(x => (draft && draft.trim() === x.draft.trim()) || (!draft && request.trim() === x.request.trim()));
  if (s) return { draft: s.draft, check: toNDJSON(s.report) };
  const text = draft || `# Mock draft\n\nThis is mock output. Set GEMINI_API_KEY to use a real model.\n\nThe sources were read but no model is configured.`;
  const sentences = text.replace(/^#.*$/gm, '').split(/(?<=[.!?])\s+/).map(t => t.trim()).filter(t => t.length > 12).slice(0, 6);
  const report = sentences.map(t => ({ claim: t.replace(/[.!?]$/, ''), kind: 'fact', verdict: 'not_found', source: '', quote: '', note: 'Mock mode: no model is configured, so nothing was checked.', fix: '' }));
  return { draft: text, check: toNDJSON(report) };
}
