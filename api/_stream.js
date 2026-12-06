import { describeError } from './_llm.js';

export const ERROR_MARK = '<<RECEIPTS_ERROR>>';

// Shared handler shell: JSON in, streamed plain text out.
// Errors before the first byte return a JSON error with a status code.
// Errors mid-stream are appended as a marked line the browser recognises.
export async function streamHandler(req, res, run) {
  if (req.method !== 'POST') {
    res.status(405).json({ code: 'method', message: 'Use POST.' });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  let started = false;
  const write = t => {
    if (!started) {
      started = true;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
    }
    res.write(t);
  };
  try {
    await run(body, write);
    if (!started) write('');
    res.end();
  } catch (err) {
    const e = describeError(err);
    console.error('[receipts]', e.code, err?.message || err);
    if (!started) res.status(e.status).json({ code: e.code, message: e.message });
    else { res.write(`\n${ERROR_MARK}${JSON.stringify({ code: e.code, message: e.message })}\n`); res.end(); }
  }
}
