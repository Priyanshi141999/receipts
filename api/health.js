import { providerInfo, streamModel, describeError } from './_llm.js';

// GET /api/health        -> which provider and model the server will use
// GET /api/health?test=1 -> also makes one tiny model call to prove the key works
export default async function handler(req, res) {
  const info = providerInfo();
  if (!req.query?.test) {
    res.status(200).json({ ok: true, ...info });
    return;
  }
  try {
    let out = '';
    await streamModel({ system: 'Reply with the single word: ready', user: 'Are you ready?', onText: t => (out += t), maxTokens: 20, mock: 'ready' });
    res.status(200).json({ ok: true, ...info, reply: out.trim().slice(0, 40) });
  } catch (err) {
    const e = describeError(err);
    res.status(e.status).json({ ok: false, ...info, code: e.code, message: e.message, detail: String(err?.message || err).slice(0, 300) });
  }
}
