import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyClaim, locate, evaluate, valueInText, matches, findQuote, readLines } from '../public/verify.js';
import { SAMPLES, toNDJSON } from '../public/samples.js';

const withMessage = s => [...s.sources, { name: 'Your message', text: s.request }];

for (const s of SAMPLES) {
  test(`sample "${s.id}": every claim gets the expected status`, () => {
    const got = s.report.map(r => verifyClaim(r, withMessage(s)).status);
    assert.deepEqual(got, s.expected);
  });
  test(`sample "${s.id}": every claim is found in the draft, in order`, () => {
    let from = 0;
    for (const r of s.report) {
      const at = locate(s.draft, r.claim, from);
      assert.ok(at, `not found: ${r.claim}`);
      assert.ok(at.exact, `not exact: ${r.claim}`);
      from = at.end;
    }
  });
  test(`sample "${s.id}": NDJSON round-trips through the stream reader`, () => {
    const { items, rest } = readLines(toNDJSON(s.report));
    assert.equal(items.length, s.report.length);
    assert.equal(rest, '');
  });
}

test('a quote the model invented is not accepted', () => {
  const src = [{ name: 'a.pdf', text: 'Revenue was ₹748.0 crore in FY26.' }];
  const c = verifyClaim({ claim: 'Revenue was ₹900 crore', kind: 'fact', verdict: 'supported', source: 'a.pdf', quote: 'Revenue was ₹900 crore in FY26.' }, src);
  assert.equal(c.status, 'uns');
});

test('quotes match across punctuation, separators and number formats', () => {
  const src = [{ name: 'x.xlsx', text: '[[Sheet: Summary]]\nUnits sold, Jul–Sep 2026 | 4,20,000 cans' }];
  const hit = findQuote(src, 'x.xlsx', 'Units sold, Jul-Sep 2026: 420000 cans');
  assert.ok(hit);
  assert.equal(hit.loc, 'Summary sheet');
});

test('page numbers come from page markers', () => {
  const src = [{ name: 'r.pdf', text: '[[Page 3]]\nalpha beta gamma delta\n[[Page 9]]\nCold brew rose 27% in 2025.' }];
  assert.equal(findQuote(src, 'r.pdf', 'Cold brew rose 27% in 2025').loc, 'p. 9');
});

test('arithmetic parser', () => {
  assert.equal(evaluate('(a-b)/b*100', { a: 748, b: 612 }).toFixed(2), '22.22');
  assert.equal(evaluate('-a + 2*(b - 1)', { a: 1, b: 3 }), 3);
  assert.throws(() => evaluate('a + process', { a: 1 }));
  assert.throws(() => evaluate('a / 0', { a: 1 }));
});

test('values are found in passages with unit scaling', () => {
  assert.ok(valueInText(420000, '4,20,000 cans'));
  assert.ok(valueInText(4.2, '4,20,000 cans'));
  assert.ok(valueInText(96, '₹96.0 crore'));
  assert.ok(!valueInText(97, '₹96.0 crore'));
});

test('stated figures match at the draft precision or within 1.5%', () => {
  assert.ok(matches(22.2, 22.222));
  assert.ok(matches(39, 38.79));
  assert.ok(matches(4.5, 4.45));
  assert.ok(!matches(1.1, 1.611));
});

import { CASES, scoreCase } from '../public/evalcore.js';
import { TESTSETS } from '../public/testsets.js';

test('eval: every answer-key phrase is found in its draft, in order', () => {
  for (const c of CASES) {
    let from = 0;
    for (const [claim] of c.key) {
      const at = locate(c.draft, claim, from);
      assert.ok(at && at.exact, `${c.id}: not found exactly: ${claim}`);
      from = at.end;
    }
  }
});

test('eval: the sample reports score perfectly against their own key', () => {
  for (const s of SAMPLES) {
    const c = CASES.find(x => x.id === `sample-${s.id}`);
    const { totals } = scoreCase(c, toNDJSON(s.report));
    assert.equal(totals.agree, totals.claims, c.id);
  }
});

test('eval: 25 planted errors and 40 correct claims across all cases', () => {
  const all = CASES.flatMap(c => c.key.map(k => k.at(1)));
  assert.equal(all.filter(s => s === 'mis' || s === 'uns').length, 25);
  assert.equal(all.filter(s => s === 'src' || s === 'calc').length, 40);
  assert.equal(TESTSETS.length, 4);
});

test('a comma between CSV columns is not read as a thousands separator', () => {
  assert.ok(valueInText(1026, 'Active in week 4,1026'));
  assert.ok(valueInText(420000, '4,20,000 cans'));
  assert.ok(valueInText(1214, 'n = 1,214'));
});
