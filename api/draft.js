import { validate, draftPrompt, streamModel } from './_llm.js';
import { streamHandler } from './_stream.js';
import { mockFor } from './_mock.js';

export default function handler(req, res) {
  return streamHandler(req, res, async (body, write) => {
    const input = validate(body, { needDraft: false });
    const { system, user } = draftPrompt(input);
    await streamModel({ system, user, onText: write, temperature: 0.4, maxTokens: 8000, mock: mockFor(input).draft });
  });
}
