import { providerInfo, streamModel, describeError, listGeminiModels } from './_llm.js';

// GET /api/health        -> which provider and model the server will use
// GET /api/health?test=1 -> also makes one tiny model call to prove the key works,
//                           and (for Gemini) lists the models this key can use
export default async function handler(req, res) {
  const info = providerInfo();
  if (!req.query?.test) {
    res.status(200).json({ ok: true, ...info });
    return;
  }
  let models;
  if (info.provider === 'gemini') {
    try { models = await listGeminiModels(); } catch (err) { models = `could not list: ${String(err?.message || err).slice(0, 160)}`; }
  }
  try {
    let out = '';
    await streamModel({ system: 'Reply with the single word: ready', user: 'Are you ready?', onText: t => (out += t), maxTokens: 20, mock: 'ready' });
    res.status(200).json({ ok: true, ...providerInfo(), reply: out.trim().slice(0, 40), models });
  } catch (err) {
    const e = describeError(err);
    res.status(e.status).json({ ok: false, ...providerInfo(), code: e.code, message: e.message, models, detail: String(err?.message || err).slice(0, 300) });
  }
}
