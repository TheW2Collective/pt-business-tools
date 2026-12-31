// node --test tests/   (The W2 Collective) late-payment interest engine
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../src/late-interest.js');
const rates = require('../data/rates.json');
const calc = (x, o) => J.calc(x, rates, o);

// ---- three worked examples ----
test('worked example 1: 1 000 €, due 31 Jul 2026, paid 29 Sep 2026, between businesses: 60 days, 17,10 € + 40 €', () => {
  const r = calc({ cents: 100000, due: '2026-07-31', paid: '2026-09-29', kind: 'dl62' });
  assert.equal(r.days, 60); assert.equal(r.interestCents, 1710); assert.equal(r.compensationCents, 4000); assert.equal(r.totalCents, 5710);
  assert.equal(r.segments.length, 1); assert.equal(r.segments[0].rate, 10.4); assert.deepEqual(r.notices, ['Aviso n.º 16623/2026/2']);
  assert.equal(calc({ cents: 100000, due: '2026-07-31', paid: '2026-09-29', kind: 's3' }).interestCents, 1545);   // same debt at § 3, 9,40 %
});
test('worked example 2: 2 500 €, due 15 Jun, paid 14 Aug 2026: 15 days at 10,15 % + 45 days at 10,40 % = 42,48 €', () => {
  const r = calc({ cents: 250000, due: '2026-06-15', paid: '2026-08-14', kind: 'dl62' });
  assert.equal(r.interestCents, 4248);
  assert.deepEqual(r.segments.map((s) => [s.from, s.to, s.days, s.rate]), [['2026-06-16', '2026-06-30', 15, 10.15], ['2026-07-01', '2026-08-14', 45, 10.4]]);
  assert.deepEqual(r.notices, ['Aviso n.º 822/2026/2', 'Aviso n.º 16623/2026/2']);
});
test('worked example 3: civil, 800 €, due 10 Mar, paid 8 Jun 2026: 90 days at 4 % = 7,89 €, no 40 €', () => {
  const r = calc({ cents: 80000, due: '2026-03-10', paid: '2026-06-08', kind: 'civil', compensation: true });
  assert.equal(r.days, 90); assert.equal(r.interestCents, 789); assert.equal(r.compensationCents, 0); assert.equal(r.totalCents, 789);
});

// ---- 60 cases against the Python oracle (scripts/oracle.py) ----
const cases = require('./fixtures/juros-cases.json');
test(cases.length + ' cases agree with the Python oracle to the cent', () => {
  assert.ok(cases.length >= 30);
  for (const c of cases) {
    const r = calc({ cents: c.cents, due: c.due, paid: c.paid, kind: c.kind, contractRate: c.contractRate }, { dayBasis: c.actual ? 'actual' : 365 });
    assert.equal(r.ok, true, c.name); assert.equal(r.interestCents, c.interest, c.name);
  }
});
test('a planted wrong rate makes the oracle cases fail', () => {
  const bad = JSON.parse(JSON.stringify(rates));
  bad.semesters.find((s) => s.from === '2026-07-01').dl62 = 10.5;
  const r = J.calc({ cents: 100000, due: '2026-07-31', paid: '2026-09-29', kind: 'dl62' }, bad);
  assert.notEqual(r.interestCents, cases[0].interest);
  let fails = 0;
  for (const c of cases) {
    const x = J.calc({ cents: c.cents, due: c.due, paid: c.paid, kind: c.kind, contractRate: c.contractRate }, bad, { dayBasis: c.actual ? 'actual' : 365 });
    if (x.interestCents !== c.interest) fails++;
  }
  assert.ok(fails > 0);
});

// ---- Semester boundaries and leap years ----
test('semester boundaries: the first late day decides the rate', () => {
  const a = calc({ cents: 100000, due: '2025-12-31', paid: '2026-01-01' });
  assert.deepEqual([a.days, a.segments[0].rate, a.segments[0].from], [1, 10.15, '2026-01-01']);
  const b = calc({ cents: 100000, due: '2026-06-30', paid: '2026-07-01' });
  assert.deepEqual([b.days, b.segments[0].rate], [1, 10.4]);
  const c = calc({ cents: 100000, due: '2026-06-29', paid: '2026-07-01' });
  assert.deepEqual(c.segments.map((s) => [s.days, s.rate]), [[1, 10.15], [1, 10.4]]);
  const d = calc({ cents: 100000, due: '2022-12-31', paid: '2023-01-31', kind: 's3' });   // the 2023 jump: 7 % -> 9,5 %
  assert.deepEqual(d.segments.map((s) => [s.days, s.rate]), [[31, 9.5]]);
});
test('leap year: 27 Feb to 1 Mar 2024 is 3 days (29 Feb counts), /365 by default, /366 as the option', () => {
  const r = calc({ cents: 1000000, due: '2024-02-27', paid: '2024-03-01' });
  assert.equal(r.days, 3); assert.equal(r.segments[0].divisor, 365);
  assert.equal(r.interestCents, Math.round(1000000 * 0.125 * 3 / 365));   // 10 000 € x 12,50 % x 3 / 365 = 10,27 €
  const a = calc({ cents: 1000000, due: '2024-02-27', paid: '2024-03-01' }, { dayBasis: 'actual' });
  assert.equal(a.segments[0].divisor, 366); assert.equal(a.interestCents, Math.round(1000000 * 0.125 * 3 / 366));
  const y = calc({ cents: 1000000, due: '2023-12-31', paid: '2024-12-31' });
  assert.equal(y.days, 366);
});
test('perSemester=false (the alternative to the default): the first late day\'s rate for the whole period', () => {
  const r = calc({ cents: 250000, due: '2026-06-15', paid: '2026-08-14' }, { perSemester: false });
  assert.equal(r.segments.length, 1); assert.equal(r.segments[0].rate, 10.15);
  assert.equal(r.interestCents, Math.round(250000 * 0.1015 * 60 / 365));
});

// ---- Other rules ----
test('no due date agreed: due 30 days after the invoice was received (DL 62/2013 art. 4.º n.º 3 a))', () => {
  const r = calc({ cents: 100000, received: '2026-08-01', paid: '2026-09-29' });
  assert.equal(r.due, '2026-08-31'); assert.equal(r.dueRule, 'received+30'); assert.equal(r.days, 29);
  assert.match(J.describe(r, 'pt').dueNote, /30 dias depois de receber a fatura \(31\/08\/2026\)/);
});
test('zero-day delay and early payment: no interest and no 40 €', () => {
  for (const paid of ['2026-07-31', '2026-07-01']) {
    const r = calc({ cents: 100000, due: '2026-07-31', paid });
    assert.equal(r.code, 'not-late'); assert.equal(r.interestCents, 0); assert.equal(r.totalCents, 0);
  }
});
test('contract rate replaces the legal rate (art. 4.º n.º 1), one segment, no notice cited', () => {
  const r = calc({ cents: 250000, due: '2026-06-15', paid: '2026-08-14', contractRate: 6 });
  assert.equal(r.segments.length, 1); assert.equal(r.segments[0].rateType, 'contract');
  assert.equal(r.interestCents, Math.round(250000 * 0.06 * 60 / 365)); assert.deepEqual(r.notices, []);
  assert.equal(calc({ cents: 100, due: '2026-01-01', paid: '2026-02-01', contractRate: '' }).segments[0].rateType, 'legal');
  assert.equal(calc({ cents: 100, due: '2026-01-01', paid: '2026-02-01', contractRate: -1 }).code, 'contract-rate');
});
test('the 40 €: default on for dl62, off for s3, never for civil, can be switched', () => {
  const x = { cents: 100000, due: '2026-07-31', paid: '2026-09-29' };
  assert.equal(calc({ ...x, kind: 'dl62' }).compensationCents, 4000);
  assert.equal(calc({ ...x, kind: 'dl62', compensation: false }).compensationCents, 0);
  assert.equal(calc({ ...x, kind: 's3' }).compensationCents, 0);
  assert.equal(calc({ ...x, kind: 's3', compensation: true }).compensationCents, 4000);
  assert.equal(calc({ ...x, kind: 'civil', compensation: true }).compensationCents, 0);
});
test('dates outside the data, bad dates, bad amounts, empty input', () => {
  assert.deepEqual(calc({ cents: 100000, due: '2019-12-20', paid: '2020-01-05' }), { ok: false, code: 'before-data', first: '2020-01-01' });
  const after = calc({ cents: 100000, due: '2026-12-20', paid: '2027-01-05' });
  assert.equal(after.code, rates.semesters.at(-1).to === '2026-12-31' ? 'after-data' : 'ok');
  assert.equal(calc({ cents: 100000, due: '2025-02-29', paid: '2025-03-05' }).code, 'date');
  assert.equal(calc({ cents: 100000, due: '2026-02-01', paid: '' }).code, 'date');
  assert.equal(calc({ cents: 100000, paid: '2026-03-01' }).code, 'due-missing');
  for (const cents of [0, -5, 12.5, NaN, '100', undefined]) assert.equal(calc({ cents, due: '2026-01-01', paid: '2026-02-01' }).code, 'amount', String(cents));
  assert.equal(J.calc(undefined, rates).code, 'amount');
  assert.equal(calc({ cents: 100, due: '2026-01-01', paid: '2026-02-01', kind: 'x' }).code, 'kind');
  assert.match(J.message(after.ok ? { code: 'after-data', last: '2026-12-31' } : after, 'pt'), /ainda não foi publicada/);
  assert.equal(calc({ cents: 100000, due: '2003-03-01', paid: '2003-06-01', kind: 'civil' }).code, 'before-data');
});
test('words: pt-PT and English money, the copy line, the current rate for the lead', () => {
  const r = calc({ cents: 250000, due: '2026-06-15', paid: '2026-08-14' });
  const pt = J.describe(r, 'pt'), en = J.describe(r, 'en');
  assert.match(pt.headline, /juros de 42,48\s€, mais 40,00\s€ de indemnização .* total 82,48\s€/);
  assert.match(en.headline, /interest of €42\.48, plus €40\.00 compensation .* total €82\.48/);
  assert.deepEqual(pt.segments, ['16/06/2026 a 30/06/2026: 15 dias a 10,15 % = 10,43\u00a0€', '01/07/2026 a 14/08/2026: 45 dias a 10,40 % = 32,05\u00a0€']);
  assert.match(pt.copy, /^Juros de mora de 2\s500,00\s€ vencidos a 15\/06\/2026 e pagos a 14\/08\/2026/);
  assert.match(pt.copy, /Taxas: Aviso n\.º 822\/2026\/2, Aviso n\.º 16623\/2026\/2\.$/);
  assert.equal(J.money(123456789, 'pt'), '1\u00a0234\u00a0567,89\u00a0€');
  assert.equal(J.pct(4, 'pt'), '4 %'); assert.equal(J.pct(10.4, 'pt'), '10,40 %'); assert.equal(J.pct(10.4, 'en'), '10.40 %');
  assert.equal(J.current('dl62', rates, '2026-12-23').rate, 10.4);
  assert.equal(J.current('dl62', rates, '2026-12-23').row.aviso, 'Aviso n.º 16623/2026/2');
});

// ---- rates.json itself ----
test('rates.json: 2020 onwards, one row per semester, no gaps, dl62 = s3 + 1 pp, every row has its notice', () => {
  const s = rates.semesters;
  assert.equal(s[0].from, '2020-01-01'); assert.ok(s.length >= 14);
  for (let i = 0; i < s.length; i++) {
    assert.match(s[i].from, /^\d{4}-(01|07)-01$/);
    assert.equal(Math.round((s[i].dl62 - s[i].s3) * 100), 100, s[i].from);
    assert.match(s[i].aviso, /^Aviso n\.º \d+\/\d{4}/); assert.match(s[i].dr, /^Diário da República n\.º \d+\/\d{4}, 2\.ª série, \d{4}-\d\d-\d\d$/);
    assert.match(s[i].url, /^https:\/\//);
    if (i) assert.equal(J.dayNum(s[i - 1].to) + 1, J.dayNum(s[i].from));
  }
  assert.equal(rates.civil.rate, 4);
  if (s.at(-1).to === '2026-12-31') assert.match(rates.next.status, /^TODO/);
});
