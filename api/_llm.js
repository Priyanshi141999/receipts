// Model access for Receipts. The model only reads and reports; it never
// decides a claim's final status. That happens in public/verify.js.
//
// Provider choice:
//   LLM_PROVIDER=gemini | anthropic | mock   (optional)
//   otherwise: Gemini if GEMINI_API_KEY is set, else Anthropic if
//   ANTHROPIC_API_KEY is set, else mock (canned sample output, for local dev).

import { DRAFT_SYSTEM, CHECK_SYSTEM, REWRITE_SYSTEM, sourcesBlock } from './_prompts.js';

const MAX_SOURCE_CHARS = 350_000;
const MAX_DRAFT_CHARS = 20_000;

// Gemini models to try, in order: stable Flash models first, since the newest
// ones are often overloaded for free-tier keys. GEMINI_MODEL (if set) goes first.
// If a model is missing, busy or out of quota for this key, the next one is
// tried (each model has its own free quota), and the one that works is
// remembered for this server instance.
const GEMINI_CANDIDATES = ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];
let geminiWorking = null;
const FIRST_BYTE_MS = 90_000;

function geminiOrder() {
  const pinned = (process.env.GEMINI_MODEL || '').trim();
  const list = [...(pinned ? [pinned] : []), ...GEMINI_CANDIDATES.filter(m => m !== pinned)];
  return geminiWorking ? [geminiWorking, ...list.filter(m => m !== geminiWorking)] : list;
}

export function providerInfo() {
  const forced = (process.env.LLM_PROVIDER || '').toLowerCase();
  const provider = forced || (process.env.GEMINI_API_KEY ? 'gemini' : process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'mock');
  const model =
    provider === 'gemini' ? geminiOrder()[0]
    : provider === 'anthropic' ? process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5'
    : 'mock';
  return { provider, model };
}

// Why a Gemini model could not serve this request. Every reason except a bad
// key means another model may still work (each model has its own free quota).
function whyUnavailable(err) {
  const status = err?.status || err?.statusCode || 0;
  const raw = String(err?.message || err || '');
  if (status === 401 || status === 403 || /API key not valid|PERMISSION_DENIED|ACCESS_TOKEN_TYPE/i.test(raw)) return 'key';
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit|Too Many Requests/i.test(raw)) return /PerDay/i.test(raw) ? 'daily quota' : /PerMinute/i.test(raw) ? 'per-minute limit' : 'quota';
  if (status === 404 || /not found|is not supported|NOT_FOUND/i.test(raw)) return 'not available';
  if (status === 503 || status === 500 || /UNAVAILABLE|high demand|overloaded|INTERNAL/i.test(raw)) return 'busy';
  return `error ${status || ''}`.trim();
}

function geminiClient(GoogleGenAI) {
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: 'v1beta' } });
}

// Lists models this key can call generateContent on (for /api/health).
export async function listGeminiModels() {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = geminiClient(GoogleGenAI);
  const out = [];
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  for await (const m of pager) {
    const actions = m.supportedActions || [];
    if (!actions.length || actions.includes('generateContent')) out.push(String(m.name || '').replace(/^models\//, ''));
    if (out.length > 80) break;
  }
  return out.filter(n => /gemini/i.test(n));
}

export const activeModel = () => providerInfo().model;

export class UserError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

export function validate(body, { needDraft }) {
  if (!body || typeof body !== 'object') throw new UserError('bad_request', 'Request body must be JSON.');
  const sources = Array.isArray(body.sources) ? body.sources : [];
  const clean = sources
    .filter(s => s && typeof s.name === 'string' && typeof s.text === 'string' && s.text.trim())
    .slice(0, 8)
    .map(s => ({ name: s.name.slice(0, 160), text: s.text }));
  const total = clean.reduce((n, s) => n + s.text.length, 0);
  if (!clean.length) throw new UserError('no_sources', 'Add at least one source file with readable text.');
  if (total > MAX_SOURCE_CHARS) throw new UserError('too_large', 'Your files are too long for this prototype. Try fewer or shorter files.');
  const request = typeof body.request === 'string' ? body.request.slice(0, 4000) : '';
  const draft = typeof body.draft === 'string' ? body.draft : '';
  if (needDraft && !draft.trim()) throw new UserError('no_draft', 'There is no draft to check.');
  if (draft.length > MAX_DRAFT_CHARS) throw new UserError('too_large', 'The draft is too long for this prototype. Try a shorter one.');
  if (!needDraft && !request.trim()) throw new UserError('no_request', 'Tell the assistant what to write.');
  return { sources: clean, request, draft };
}

// Streams model text to onText. Resolves when the model finishes.
export async function streamModel({ system, user, onText, temperature = 0.2, maxTokens = 8000, mock }) {
  const { provider, model } = providerInfo();
  if (provider === 'gemini') {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = geminiClient(GoogleGenAI);
    let lastErr = null;
    const attempts = [];
    for (const m of geminiOrder()) {
      let sent = false;
      // If a model sends nothing for FIRST_BYTE_MS (overloaded and stalling),
      // give up on it and try the next one instead of running out the clock.
      const ctl = new AbortController();
      let stalled = false;
      const timer = setTimeout(() => { stalled = true; ctl.abort(); }, FIRST_BYTE_MS);
      try {
        const stream = await ai.models.generateContentStream({
          model: m,
          contents: [{ role: 'user', parts: [{ text: user }] }],
          config: { systemInstruction: system, temperature, maxOutputTokens: maxTokens, abortSignal: ctl.signal },
        });
        for await (const chunk of stream) {
          const t = chunk.text;
          if (t) { if (!sent) clearTimeout(timer); sent = true; onText(t); }
        }
        clearTimeout(timer);
        geminiWorking = m;
        return;
      } catch (err) {
        clearTimeout(timer);
        if (sent) throw err;
        const why = stalled ? 'stalled' : whyUnavailable(err);
        // A bad key fails every model the same way, so stop at once.
        if (why === 'key') throw err;
        lastErr = err;
        attempts.push({ model: m, why });
        if (geminiWorking === m) geminiWorking = null;
        console.warn(`[receipts] ${m} unavailable (${why}), trying the next model`);
      }
    }
    throw Object.assign(new Error(`All models unavailable: ${attempts.map(a => `${a.model} ${a.why}`).join(', ')}`), { attempts, cause: lastErr });
  }
  if (provider === 'anthropic') {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const stream = client.messages.stream({
      model, max_tokens: maxTokens, temperature, system,
      messages: [{ role: 'user', content: user }],
    });
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') onText(ev.delta.text);
    }
    return;
  }
  // mock: replay canned text in small pieces so the UI streams like the real thing
  const text = mock || '';
  for (let i = 0; i < text.length; i += 40) {
    onText(text.slice(i, i + 40));
    await new Promise(r => setTimeout(r, 25));
  }
}

export function draftPrompt({ request, sources }) {
  return {
    system: DRAFT_SYSTEM,
    user: `${sourcesBlock(sources)}\n\n<request>\n${request}\n</request>`,
  };
}

export function checkPrompt({ request, sources, draft }) {
  const all = request.trim() ? [...sources, { name: 'Your message', text: request }] : sources;
  return {
    system: CHECK_SYSTEM,
    user: `${sourcesBlock(all)}\n\n<draft>\n${draft}\n</draft>\n\nList every claim in the draft as NDJSON, in the order they appear.`,
  };
}

// Turns provider errors into something a person can act on.
export function describeError(err) {
  if (err instanceof UserError) return { status: err.status, code: err.code, message: err.message };
  const status = err?.status || err?.statusCode || 0;
  const raw = String(err?.message || err || '');
  if (err?.attempts) {
    const why = err.attempts.map(a => a.why);
    const tried = err.attempts.length;
    if (why.every(w => w === 'daily quota' || w === 'not available'))
      return { status: 429, code: 'rate_limited', message: `All ${tried} free models on this key have used up today's quota. It resets at midnight Pacific time (1:30 PM in India). The samples still work without the model.` };
    if (why.every(w => /quota|limit|not available/.test(w)))
      return { status: 429, code: 'rate_limited', message: `The free models on this key are at their limits (${err.attempts.map(a => `${a.model}: ${a.why}`).join('; ')}). Per-minute limits clear in about a minute; daily ones reset at 1:30 PM India time.` };
    if (why.every(w => /quota|limit|not available|busy|stalled/.test(w)))
      return { status: 503, code: 'busy', message: `Every model is busy or at its limit right now (${err.attempts.map(a => `${a.model}: ${a.why}`).join('; ')}). Try again in a minute.` };
    return { status: 500, code: 'model_error', message: `No model could take the request (${err.attempts.map(a => `${a.model}: ${a.why}`).join('; ')}).` };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(raw))
    return { status: 429, code: 'rate_limited', message: 'The free model quota is used up for the moment. Wait a minute and try again, or try one of the samples.' };
  if (status === 401 || status === 403 || /API key|PERMISSION_DENIED|ACCESS_TOKEN|authentication/i.test(raw))
    return { status: 500, code: 'bad_key', message: 'The server could not use its API key. The site owner needs to check the key in Vercel.' };
  if (status === 404 || /not found|is not supported/i.test(raw))
    return { status: 500, code: 'bad_model', message: 'The configured model is not available for this key. The site owner can set a different model name.' };
  if (/overloaded|UNAVAILABLE|503/i.test(raw))
    return { status: 503, code: 'busy', message: 'The model is busy right now. Try again in a moment.' };
  return { status: 500, code: 'model_error', message: 'Something went wrong talking to the model. Try again.' };
}

export function rewritePrompt({ sentence, remove, keep }) {
  return {
    system: REWRITE_SYSTEM,
    user: `<sentence>\n${sentence}\n</sentence>\n\n<remove>\n${remove}\n</remove>\n\n<keep>\n${keep.map(k => `- ${k}`).join('\n') || '(none)'}\n</keep>`,
  };
}
