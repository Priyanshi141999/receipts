import { rewritePrompt, streamModel, UserError } from './_llm.js';
import { streamHandler } from './_stream.js';
import { naiveRemove } from '../public/rewrite.js';

// POST { sentence, remove, keep: [] } -> the sentence rewritten without the removed claim.
// The browser checks the result (public/rewrite.js checkRewrite) before using it.
export default function handler(req, res) {
  return streamHandler(req, res, async (body, write) => {
    const sentence = typeof body?.sentence === 'string' ? body.sentence : '';
    const remove = typeof body?.remove === 'string' ? body.remove : '';
    const keep = Array.isArray(body?.keep) ? body.keep.filter(k => typeof k === 'string').slice(0, 20).map(k => k.slice(0, 500)) : [];
    if (!sentence.trim() || !remove.trim()) throw new UserError('bad_request', 'Nothing to rewrite.');
    if (sentence.length > 3000 || remove.length > 1500) throw new UserError('too_large', 'That sentence is too long to rewrite here.');
    const { system, user } = rewritePrompt({ sentence, remove, keep });
    await streamModel({ system, user, onText: write, temperature: 0.2, maxTokens: 1000, mock: naiveRemove(sentence, remove) });
  });
}
