# Receipts

**A claim-level check for everything an AI assistant writes for you.**

AI assistants now produce finished work: memos, briefs, decks, literature reviews. People paste the numbers into documents they send to their manager, their investment committee or their professor. Citations in today's assistants point to whole web pages or whole files. Nothing checks whether a specific figure in a generated document matches its source, whether the arithmetic holds, or whether a claim came from nowhere.

Receipts is a concept feature for assistants like Claude and ChatGPT. After a draft is written, every figure and factual claim gets one of five statuses, a source passage you can read, and a one-click fix. Export is gated until someone has looked at what was flagged.

| Status | Meaning |
|---|---|
| **Sourced** | A passage in your files says the same thing. |
| **Calculated** | Worked out from sourced numbers, and code got the same answer. |
| **Mismatch** | The source says something different, or the maths is wrong. |
| **Unsupported** | Nothing in your files backs it, or the model's citation couldn't be found. |
| **Judgment** | A recommendation or opinion. Not checked as fact. |

## Try it

- **Write a draft for me:** upload source files (PDF, Word, Excel, CSV, text), say what to write, and watch the draft stream in and then get checked claim by claim.
- **Check a draft I already have:** paste a draft from any assistant and check it against your files.
- **Samples:** three fictional scenarios (brand manager, investor, student) with planted errors, which work without calling the model.

## How it works: the model reads, code checks

The model is good at reading and unreliable at verifying its own work, so the work is split:

1. **The model reads.** `/api/check` sends the draft and the sources to the model, which streams back one JSON line per claim: the claim's exact words, a verdict, the passage it relies on, and for calculations the inputs and the formula.
2. **Code checks the passage.** `public/verify.js` looks up every quoted passage in the actual text of the files (tolerant of punctuation and number formats, never of a changed number). If the model cites something that isn't there, the claim is marked unsupported, whatever the model said.
3. **Code re-runs the maths.** Each calculation input must appear in its quoted passage, then a small arithmetic parser (no `eval`) recomputes the figure and compares it with the draft at the draft's own precision.
4. **The person decides.** Fixes use the source's own figure or wording. The export carries the receipts with it. Removing a claim has the model rewrite only that sentence; code rejects the rewrite if it adds a number or changes another claim's wording, and falls back to cutting the claim at export.

```
browser                                   server (Vercel functions)        model
───────                                   ─────────────────────────        ─────
files → parse.js (pdf.js, mammoth, SheetJS)
      → text with [[Page n]] markers ───► /api/draft  ── stream ───────►  writes draft
                                     ◄─── streamed draft
draft + sources ────────────────────────► /api/check  ── stream ───────►  lists claims (NDJSON)
verify.js: find passages, re-run maths ◄── one claim per line
      → status per claim, highlights, fixes, export
```

Files are parsed in the browser; only their text is sent to the server.

## Evals

- `npm test` runs the verifier against the three samples' answer key, plus unit tests for passage matching, number handling and the arithmetic parser.
- `npm run eval` runs the **live model** on every sample draft and scores final statuses against the answer key: claims with the expected status, planted errors flagged, and correct claims wrongly flagged. Results go to `evals/latest.md`, with the provider, model and prompt version, so prompt or model changes can be compared run to run.

## Run locally

```bash
npm install
cp .env.example .env     # add GEMINI_API_KEY (free from aistudio.google.com)
npm run dev              # http://localhost:3000
```

Without a key, the server runs in demo mode with canned output.

## Deploy on Vercel

1. Import this repository in Vercel. The settings come from `vercel.json`.
2. Add the environment variable `GEMINI_API_KEY`. Optional: `GEMINI_MODEL`, or `ANTHROPIC_API_KEY` to use Claude instead.
3. Deploy, then open `/api/health?test=1` to confirm the key works.

## Limits of this prototype

- Free-tier model quotas are small, so several people at once can hit the limit. The app says so and the samples keep working.
- Scanned PDFs (images without text) and PowerPoint files are not read yet.
- Claims are matched against the files you upload and your message. Web sources are out of scope here.
- With a free Gemini key, prompts may be used by Google to improve its products, so don't upload confidential documents.

## Built by

Priyanshi Goel, as a product prototype. Built with Claude Code. Sample companies, people, studies and figures are fictional. Not affiliated with Anthropic, OpenAI or Google.
