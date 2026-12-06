import { validate, checkPrompt, streamModel } from './_llm.js';
import { streamHandler } from './_stream.js';
import { mockFor } from './_mock.js';

export default function handler(req, res) {
  return streamHandler(req, res, async (body, write) => {
    const input = validate(body, { needDraft: true });
    const { system, user } = checkPrompt(input);
    await streamModel({ system, user, onText: write, temperature: 0, maxTokens: 16000, mock: mockFor(input).check });
  });
}
