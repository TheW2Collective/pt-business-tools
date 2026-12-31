// node --test tests/   (The W2 Collective) NIF / NIPC / IBAN / NIB engine
// Test numbers are public examples only: the Banco de Portugal's and the SWIFT registry's example IBANs, the spec's
// NIF 123456789, and patterned numbers (zeros, repeats, 012345) whose check digit was worked out by scripts/oracle.py's method.
// No real person's number is used; the 1 000 random NIFs start with 0 or 5-9 (never a person's range).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../src/nif-iban.js');
const banks = require('../data/banks.json');
const countries = require('../data/iban-countries.json');
const data = { banks, countries };
const chk = (v) => W.check(v, data);

// ---- three worked examples ----
test('worked example 1: NIF 123456789 is valid, an individual', () => {
  const r = chk('123456789');
  assert.equal(r.ok, true); assert.equal(r.type, 'nif'); assert.equal(r.kind, 'person');
  assert.equal(W.nifCheckDigit('12345678'), 9);
});
test('worked example 2: NIF 123456798 (two digits swapped) fails, the check digit should be 7', () => {
  const r = chk('123456798');
  assert.equal(r.ok, false); assert.equal(r.code, 'nif-check'); assert.equal(r.expected, 7);
  assert.match(W.describe(r, 'pt').reason, /devia ser 7: talvez dois algarismos trocados/);
});
test('worked example 3: the BdP example IBAN PT50 1234 4321 1234 5678 9017 2 is valid; bank 1234 unlisted', () => {
  const r = chk('PT50 1234 4321 1234 5678 9017 2');
  assert.equal(r.ok, true); assert.equal(r.type, 'iban');
  assert.equal(r.bankCode, '1234'); assert.equal(r.psp, '4321'); assert.equal(r.account, '12345678901'); assert.equal(r.nibCheck, '72');
  assert.equal(r.bank.unlisted, true);
  assert.equal(W.nibCheckDigits('1234432112345678901'), 72);
  assert.equal(W.ibanCheckDigits('PT', '123443211234567890172'), '50');
  const bad = chk('PT50 1234 4321 1234 5678 0917 2');   // the 8 and 9 swapped: both checks fail
  assert.equal(bad.ok, false); assert.equal(bad.code, 'iban-check');
  assert.equal(chk('123443211234567809172').code, 'nib-check');
});

// ---- NIF: 22 known-valid, 22+ known-invalid ----
const VALID_NIF = ['500000000', '500000018', '500123454', '501000003', '502000007', '503000000', '505000008', '506000001',
  '510000002', '511111118', '600000001', '600123456', '700000003', '700123458', '800000005', '800123450', '900000007',
  '900123451', '987654322', '999999990', '450000001', '123456789'];
test('22 known-valid NIFs pass', () => {
  for (const n of VALID_NIF) assert.equal(chk(n).ok, true, n);
});
test('every valid NIF with any other last digit fails (22 x 9 invalid)', () => {
  let count = 0;
  for (const n of VALID_NIF) for (let d = 0; d <= 9; d++) {
    if (String(d) === n[8]) continue;
    const r = chk(n.slice(0, 8) + d); assert.equal(r.ok, false, n); assert.equal(r.code, 'nif-check'); count++;
  }
  assert.equal(count, 198);
});
test('known-invalid NIF shapes', () => {
  const cases = { '012345678': 'nif-first', '000000000': 'nif-first', '12345678': 'length', '1234567890': 'length',
    '12345678A': 'unknown', '123456798': 'nif-check', '999999999': 'nif-check', 'NIF 123456789': 'unknown' };
  for (const [v, code] of Object.entries(cases)) assert.equal(chk(v).code, code, v);
});
test('NIF type from the first digits (DL 14/2013 art. 4.º and 6.º)', () => {
  assert.equal(chk('123456789').kind, 'person');
  assert.equal(chk('450000001').kind, 'nonresident');
  assert.equal(chk('700000003').kind, 'entity-at');
  for (const n of ['500000000', '600000001', '800000005', '900000007']) assert.equal(chk(n).kind, 'company', n);
});
test('NIF in VAT form (PT prefix) and with spaces, dots and hyphens', () => {
  for (const v of ['PT500000000', 'pt 500 000 000', '500.000.000', '500-000-000', ' 500 000 000 ', '500\u00a0000\u00a0000', '"500000000"']) {
    const r = chk(v); assert.equal(r.ok, true, v); assert.equal(r.value, '500000000');
  }
  assert.equal(chk('PT500000000').vatForm, true);
  assert.equal(W.format(chk('PT500000000')), 'PT 500 000 000');
});
test('1 000 random NIFs agree with the Python oracle', () => {
  const list = require('./fixtures/nif-random.json');
  assert.equal(list.length, 1000);
  for (const [n, ok] of list) assert.equal(chk(n).ok, ok, n);
});

// ---- IBAN: SWIFT registry examples (one per country) and the BdP examples ----
test('every SWIFT registry example IBAN passes (' + Object.keys(countries.countries).length + ' countries)', () => {
  const c = countries.countries;
  assert.ok(Object.keys(c).length >= 100);
  for (const [cc, v] of Object.entries(c)) { const r = chk(v.example); assert.equal(r.ok, true, cc + ' ' + v.example); assert.equal(r.country, cc); }
});
const VALID_IBAN = ['PT50123443211234567890172', 'ES9121000418450200051332', 'FR1420041010050500013M02606',   // BdP specification
  ...['DE', 'GB', 'IT', 'NL', 'BE', 'AT', 'CH', 'IE', 'LU', 'PL', 'SE', 'DK', 'NO', 'FI', 'GR', 'CZ', 'HU', 'RO'].map((cc) => countries.countries[cc].example)];
test(VALID_IBAN.length + ' known-valid IBANs from 21 countries, also written in groups of four and lower case', () => {
  assert.ok(VALID_IBAN.length >= 20);
  for (const v of VALID_IBAN) {
    assert.equal(chk(v).ok, true, v);
    assert.equal(chk(v.toLowerCase().replace(/(.{4})/g, '$1 ')).ok, true, v);
  }
});
test('known-invalid IBANs: one character changed in each of the ' + VALID_IBAN.length + ' valid ones', () => {
  for (const v of VALID_IBAN) {
    const i = v.length - 3, c = v[i], d = /\d/.test(c) ? String((+c + 1) % 10) : (c === 'Z' ? 'A' : String.fromCharCode(c.charCodeAt(0) + 1));
    const r = chk(v.slice(0, i) + d + v.slice(i + 1));
    assert.equal(r.ok, false, v);
  }
});
test('every adjacent swap of different digits in the BdP example fails (ISO 7064 MOD 97-10 catches them)', () => {
  const ex = 'PT50123443211234567890172';
  let n = 0;
  for (let i = 2; i < ex.length - 1; i++) {
    if (ex[i] === ex[i + 1]) continue;
    const s = ex.slice(0, i) + ex[i + 1] + ex[i] + ex.slice(i + 2);
    assert.equal(chk(s).ok, false, s); n++;
  }
  assert.ok(n >= 20);
});
test('IBAN length, country and PT format errors', () => {
  assert.equal(chk('PT5012344321123456789017').code, 'iban-length');
  assert.equal(chk('PT5012344321123456789017').expectedLength, 25);
  assert.equal(chk('DE8937040044053201300').code, 'iban-length');
  assert.equal(chk('US64SVBKUS6S3300958879').code, 'iban-country');
  assert.equal(chk('XX00123456789012345').code, 'iban-country');
  assert.equal(chk('PT5012344321123456789017A').code, 'iban-pt-digits');
  assert.match(W.describe(chk('PT5012344321123456789017'), 'en').reason, /from PT has 25 characters; this one has 24/);
});
test('IBAN without the data files still runs MOD 97 (no length table, no bank)', () => {
  assert.equal(W.check('PT50123443211234567890172').ok, true);
  assert.equal(W.check('PT50123443211234567809172').ok, false);
  assert.equal(W.check('PT50123443211234567890172').bank, null);
});

// ---- NIB and bank names ----
test('NIB: 21 digits, MOD 97-10; gives the IBAN', () => {
  const r = chk('1234 4321 12345678901 72');
  assert.equal(r.ok, true); assert.equal(r.type, 'nib'); assert.equal(r.iban, 'PT50123443211234567890172');
  assert.equal(chk('123443211234567890173').code, 'nib-check');
});
test('PT bank code -> bank name from the Banco de Portugal list', () => {
  const nib = (bank) => { const b = bank + '0000' + '00000000001'; return b + String(W.nibCheckDigits(b)).padStart(2, '0'); };
  const cgd = chk('PT50' + nib('0035'));
  assert.equal(cgd.ok, true); assert.equal(cgd.bank.name, banks.banks['0035'].name);
  assert.match(cgd.bank.name, /CAIXA GERAL DE DEP/);
  assert.equal(chk(nib('0045')).bank.shared > 1, true);              // one code, many Crédito Agrícola caixas
  assert.equal(chk(nib('0079')).bank.former, true);                  // note (4): merged into 0170, still valid
  assert.equal(chk(nib('9998')).bank.unlisted, true);
  assert.match(W.describe(chk(nib('0079')), 'pt').details.join(), /integrado no 0170/);
  assert.equal(banks.listUpdated, '2026-12-04');
});
test('banks.json is well formed', () => {
  for (const [code, b] of Object.entries(banks.banks)) { assert.match(code, /^\d{4}$/); assert.ok(b.name, code); }
  assert.ok(Object.keys(banks.banks).length > 90);
  assert.ok(banks.url.startsWith('https://www.bportugal.pt/'));
});

// ---- Empty input and pasted lists ----
test('empty input', () => {
  for (const v of ['', '   ', null, undefined, ' . - ']) assert.equal(chk(v).code, 'empty');
  assert.equal(W.describe(chk(''), 'pt').reason, 'Escreva um NIF, NIPC, IBAN ou NIB.');
  const l = W.checkList('', data); assert.equal(l.rows.length, 0); assert.equal(l.ok, 0);
});
test('pasted list: one result per line, blank lines skipped, line numbers kept, CRLF, tabs, spaces and dots', () => {
  const text = '123456789\r\n\r\n  PT50 1234 4321 1234 5678 9017 2\t\n500.000.000\n123456798\nhello\n\n0035 0000 0000 0000 0000 0\n';
  const l = W.checkList(text, data);
  assert.deepEqual(l.rows.map((r) => r.line), [1, 3, 4, 5, 6, 8]);
  assert.deepEqual(l.rows.map((r) => r.ok), [true, true, true, false, false, false]);
  assert.deepEqual(l.rows.map((r) => r.code), ['ok', 'ok', 'ok', 'nif-check', 'unknown', 'nib-check']);
  assert.equal(l.ok, 3); assert.equal(l.bad, 3); assert.equal(l.blank, 3);
  for (const r of l.rows) if (!r.ok) assert.ok(W.describe(r, 'pt').reason.length > 10, 'invalid lines say why');
});
test('pasted list: 2 000 lines in under 1 s; more lines are cut and flagged', () => {
  const lines = [];
  for (let i = 0; i < 2100; i++) lines.push(i % 3 ? VALID_NIF[i % VALID_NIF.length] : VALID_IBAN[i % VALID_IBAN.length]);
  const t = process.hrtime.bigint();
  const l = W.checkList(lines.join('\n'), data);
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  assert.equal(l.rows.length, 2000); assert.equal(l.truncated, true); assert.equal(l.ok, 2000);
  assert.ok(ms < 1000, ms + ' ms');
});
test('CSV: header, pt uses ";", en ",", formulas defused, quotes escaped', () => {
  const l = W.checkList('123456789\n=1+1\n"PT50 1234;x"', data);
  const pt = W.toCSV(l, 'pt'), en = W.toCSV(l, 'en');
  assert.ok(pt.startsWith('\ufeffLinha;Número;Tipo;Resultado;Motivo;Detalhe\r\n'));
  assert.ok(en.startsWith('\ufeffLine,Number,Type,Result,Reason,Detail\r\n'));
  assert.match(pt, /\r\n1;123456789;NIF;Bem escrito;O dígito de controlo está certo\.;Pessoa singular\r\n/);
  assert.match(pt, /\r\n2;'=1\+1;/);
  assert.match(pt, /\r\n3;"""PT50 1234;x""";/);
});
test('labels: both languages have every code and kind', () => {
  for (const l of ['pt', 'en']) {
    for (const k of ['ok-nif', 'ok-iban', 'ok-nib', 'empty', 'length', 'chars', 'unknown', 'nif-first', 'nif-check', 'iban-country', 'iban-length', 'iban-pt-digits', 'iban-check', 'nib-check'])
      assert.ok(W.labels[l].code[k], l + ' ' + k);
    for (const k of ['person', 'nonresident', 'entity-at', 'company']) assert.ok(W.labels[l].kind[k]);
  }
});
