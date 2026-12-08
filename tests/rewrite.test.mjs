import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentenceAround, checkRewrite, naiveRemove, cleanRewrite } from '../public/rewrite.js';
import { SAMPLES } from '../public/samples.js';

const draft = SAMPLES.find(s => s.id === 'marketing').draft;
const claim = 'Brewly is already the second-largest cold brew brand in Bengaluru';
const at = draft.indexOf(claim);

test('finds the whole sentence around a claim', () => {
  const s = sentenceAround(draft, at, at + claim.length);
  assert.equal(s.text, 'Brewly is already the second-largest cold brew brand in Bengaluru, and 38% of first-time buyers reorder within 60 days.');
});

test('does not split a sentence at a decimal point', () => {
  const d = 'Revenue was ₹5.04 crore in Q3. Margins rose.';
  const i = d.indexOf('₹5.04 crore');
  assert.equal(sentenceAround(d, i, i + 11).text, 'Revenue was ₹5.04 crore in Q3.');
});

test('skips a list marker at the start of the line', () => {
  const d = 'Intro.\n- Sales grew 12% in Q3, led by Pune.\n- Next item.';
  const i = d.indexOf('led by Pune');
  assert.equal(sentenceAround(d, i, i + 11).text, 'Sales grew 12% in Q3, led by Pune.');
});

test('accepts a rewrite that only changes connecting words', () => {
  const before = 'Brewly is already the second-largest cold brew brand in Bengaluru, and 38% of first-time buyers reorder within 60 days.';
  const r = checkRewrite({ before, remove: claim, keep: ['38% of first-time buyers reorder within 60 days'], after: 'Already, 38% of first-time buyers reorder within 60 days.' });
  assert.ok(r.ok);
});

test('rejects a rewrite that brings in a new number', () => {
  const r = checkRewrite({ before: 'Sales rose 12% and the brand is the largest in Pune.', remove: 'the brand is the largest in Pune', keep: ['Sales rose 12%'], after: 'Sales rose 12%, the best in 3 years.' });
  assert.equal(r.ok, false);
});

test('rejects a rewrite that changes another claim', () => {
  const r = checkRewrite({ before: 'Sales rose 12% and the brand is the largest in Pune.', remove: 'the brand is the largest in Pune', keep: ['Sales rose 12%'], after: 'Sales rose by twelve percent.' });
  assert.equal(r.ok, false);
});

test('rejects a rewrite that keeps the removed claim', () => {
  const r = checkRewrite({ before: 'A and B.', remove: 'the largest brand', keep: [], after: 'It is the largest brand.' });
  assert.equal(r.ok, false);
});

test('the plain cut leaves a readable sentence', () => {
  const before = 'Brewly is already the second-largest cold brew brand in Bengaluru, and 38% of first-time buyers reorder within 60 days.';
  assert.equal(naiveRemove(before, claim), '38% of first-time buyers reorder within 60 days.');
  assert.equal(naiveRemove('Talvana is the largest packaged millet brand in India.', 'Talvana is the largest packaged millet brand in India'), '');
});

test('cleans model output', () => {
  assert.equal(cleanRewrite('"Sales rose 12%."\n'), 'Sales rose 12%.');
});

test('a sentence after "Q2." starts after it', () => {
  const d = 'Nashik will run at 90% capacity by Q2. Talvana is the largest brand in India.';
  const i = d.indexOf('Talvana');
  assert.equal(sentenceAround(d, i, i + 7).text, 'Talvana is the largest brand in India.');
});
