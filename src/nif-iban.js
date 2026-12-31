/* W2 NIF / NIPC / IBAN / NIB checker engine (cook job 283, 23 Dec 2026). Plain JS, no dependencies.
 * Runs in the browser (window.W2Check) and in Node (require('./nif-iban.js')). Nothing is sent anywhere.
 *
 * Sources
 * - NIF: Decreto-Lei 14/2013, art. 4.º (nine digits, the last a check digit; individuals start with 1-4; "45" = non-residents
 *   taxed only by final withholding) and art. 6.º n.º 3 (numbers the tax authority gives to entities outside the RNPC start
 *   with 7). The decree does not give the check-digit method; the method below (weights 9..2, mod 11) is the one invoicing
 *   software uses. https://diariodarepublica.pt/dr/detalhe/decreto-lei/14-2013-257001
 * - IBAN: ISO 13616 / ISO/IEC 7064 MOD 97-10; country lengths from the SWIFT IBAN registry (iban-countries.json).
 * - PT IBAN and NIB: Banco de Portugal, "International Bank Account Number: especificações e procedimentos de validação":
 *   PT + "50" + 21-digit NIB (bank 4, PSP reference 4, account 11, NIB check digits 2); the NIB on its own is MOD 97-10 too.
 * - Bank names: Banco de Portugal "Lista IBAN" (banks.json, with the list's own date).
 *
 * Data is passed in, never fetched: W2Check.check(value, {banks: <banks.json>, countries: <iban-countries.json>}).
 * Without data the checks still run; only the bank name and the per-country length are skipped.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.W2Check = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_LINES = 2000;

  // Spaces (incl. no-break and thin), tabs, dots, hyphens and quotes that come with pasted values are ignored.
  function clean(raw) {
    return String(raw == null ? '' : raw).replace(/[\s\u00a0\u202f.\-'"]/g, '').toUpperCase();
  }

  // ---- NIF / NIPC ----
  function nifCheckDigit(first8) {
    var s = 0;
    for (var i = 0; i < 8; i++) s += (first8.charCodeAt(i) - 48) * (9 - i);
    var r = s % 11;
    return r < 2 ? 0 : 11 - r;
  }

  function nifKind(n) {
    if (n.slice(0, 2) === '45') return 'nonresident';   // DL 14/2013 art. 4.º n.º 3
    var d = n.charAt(0);
    if (d >= '1' && d <= '4') return 'person';          // art. 4.º n.º 2
    if (d === '7') return 'entity-at';                  // art. 6.º n.º 3
    if (d >= '5') return 'company';                     // NIPC (RNPC), art. 6.º n.º 1
    return null;                                        // 0: no NIF starts with 0
  }

  function checkNif(value, vatForm) {
    var r = { type: 'nif', value: value, ok: false, code: '', vatForm: !!vatForm };
    var kind = nifKind(value);
    if (!kind) { r.code = 'nif-first'; return r; }
    r.kind = kind;
    var want = nifCheckDigit(value.slice(0, 8));
    if (want !== value.charCodeAt(8) - 48) { r.code = 'nif-check'; r.expected = want; return r; }
    r.ok = true; r.code = 'ok';
    return r;
  }

  // ---- MOD 97-10 (ISO/IEC 7064), piecewise so it never needs big numbers ----
  function mod97(digits) {
    var r = 0;
    for (var i = 0; i < digits.length; i += 7) r = parseInt(String(r) + digits.slice(i, i + 7), 10) % 97;
    return r;
  }

  function ibanDigits(iban) {   // move the first 4 characters to the end, letters to numbers (A = 10 ... Z = 35)
    var t = iban.slice(4) + iban.slice(0, 4), out = '';
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      out += c >= 65 ? String(c - 55) : t.charAt(i);
    }
    return out;
  }

  function bankFor(code, banks) {
    if (!banks || !banks.banks) return null;
    var b = banks.banks[code];
    if (b) return { code: code, name: b.name, shared: b.shared || 0, listUpdated: banks.listUpdated };
    var f = banks.former && banks.former[code];
    if (f) {
      var into = banks.banks[f.mergedInto];
      return { code: code, name: into ? into.name : '', former: true, mergedInto: f.mergedInto, on: f.on, listUpdated: banks.listUpdated };
    }
    return { code: code, name: '', unlisted: true, listUpdated: banks.listUpdated };
  }

  function checkNibDigits(nib, r, data) {
    r.bankCode = nib.slice(0, 4);
    r.psp = nib.slice(4, 8);
    r.account = nib.slice(8, 19);
    r.nibCheck = nib.slice(19);
    r.bank = bankFor(r.bankCode, data && data.banks);
    if (mod97(nib) !== 1) { r.code = 'nib-check'; return r; }
    r.ok = true; r.code = 'ok';
    return r;
  }

  function checkNib(value, data) {
    var r = { type: 'nib', value: value, ok: false, code: '' };
    checkNibDigits(value, r, data);
    if (r.ok) r.iban = 'PT50' + value;
    return r;
  }

  function checkIban(value, data) {
    var cc = value.slice(0, 2);
    var r = { type: 'iban', value: value, country: cc, ok: false, code: '' };
    var countries = data && data.countries && data.countries.countries;
    if (countries) {
      var c = countries[cc];
      if (!c) { r.code = 'iban-country'; return r; }
      if (value.length !== c.length) { r.code = 'iban-length'; r.expectedLength = c.length; return r; }
    } else if (value.length < 15 || value.length > 34) { r.code = 'iban-length'; return r; }
    if (cc === 'PT' && !/^PT\d{23}$/.test(value)) { r.code = 'iban-pt-digits'; return r; }
    if (mod97(ibanDigits(value)) !== 1) { r.code = 'iban-check'; return r; }
    if (cc === 'PT') {   // BdP: the check digits are always 50, and the NIB inside has its own MOD 97-10 check
      checkNibDigits(value.slice(4), r, data);
      if (!r.ok) return r;
      r.nib = value.slice(4);
    }
    r.ok = true; r.code = 'ok';
    return r;
  }

  // ---- One value: detect the type and check it ----
  function check(raw, data) {
    var v = clean(raw);
    var base = { input: raw == null ? '' : String(raw) };
    var r;
    if (!v) r = { type: null, value: '', ok: false, code: 'empty' };
    else if (/^\d{9}$/.test(v)) r = checkNif(v, false);
    else if (/^PT\d{9}$/.test(v)) r = checkNif(v.slice(2), true);          // VAT form, e.g. PT500100144
    else if (/^\d{21}$/.test(v)) r = checkNib(v, data);
    else if (/^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/.test(v)) r = checkIban(v, data);
    else if (/^\d+$/.test(v)) r = { type: null, value: v, ok: false, code: 'length', length: v.length };
    else if (/[^A-Z0-9]/.test(v)) r = { type: null, value: v, ok: false, code: 'chars' };
    else r = { type: null, value: v, ok: false, code: 'unknown' };
    for (var k in r) base[k] = r[k];
    return base;
  }

  // ---- Pasted list: one value per line; blank lines are skipped but line numbers are kept ----
  function checkList(text, data, opts) {
    var max = (opts && opts.max) || MAX_LINES;
    var lines = String(text == null ? '' : text).split(/\r\n|\r|\n/);
    var rows = [], ok = 0, bad = 0, blank = 0, truncated = false;
    for (var i = 0; i < lines.length; i++) {
      if (!clean(lines[i])) { blank++; continue; }
      if (rows.length >= max) { truncated = true; break; }
      var r = check(lines[i], data);
      r.line = i + 1;
      rows.push(r);
      if (r.ok) ok++; else bad++;
    }
    return { rows: rows, ok: ok, bad: bad, blank: blank, truncated: truncated, max: max };
  }

  // ---- Words for the page (plain pt-PT and British English) ----
  var L = {
    pt: {
      type: { nif: 'NIF', nib: 'NIB', iban: 'IBAN' },
      valid: 'Bem escrito', invalid: 'Com erro',
      kind: {
        person: 'pessoa singular',
        nonresident: 'não residente com retenção na fonte definitiva',
        'entity-at': 'entidade registada nas Finanças (fundos, não residentes e outras)',
        company: 'empresa ou outra pessoa coletiva (NIPC)'
      },
      code: {
        'ok-nif': 'O dígito de controlo está certo.',
        'ok-iban': 'Os dígitos de controlo estão certos.',
        'ok-nib': 'Os dígitos de controlo estão certos.',
        empty: 'Escreva um NIF, NIPC, IBAN ou NIB.',
        length: 'Tem {n} algarismos. Um NIF tem 9 e um NIB 21.',
        chars: 'Tem sinais que não são letras nem algarismos.',
        unknown: 'Não parece um NIF nem um IBAN.',
        'nif-first': 'Nenhum NIF começa por 0.',
        'nif-check': 'O último algarismo devia ser {d}: talvez dois algarismos trocados ou um mal copiado.',
        'iban-country': '{cc} não é um país com IBAN.',
        'iban-length': 'Um IBAN de {cc} tem {n} caracteres; este tem {m}.',
        'iban-pt-digits': 'Num IBAN português, depois de PT só há algarismos.',
        'iban-check': 'Os dígitos de controlo não batem certo: algum carácter está trocado ou mal copiado.',
        'nib-check': 'Os dois últimos algarismos do NIB não batem certo: algum algarismo está trocado ou mal copiado.'
      },
      vatForm: 'escrito como número de IVA (PT + NIF)',
      bank: 'Banco: {name}',
      bankShared: 'Banco: {name} (código partilhado por {n} instituições)',
      bankFormer: 'Código {code}, integrado no {into} ({name}) em {on}; ainda aceite',
      bankUnlisted: 'Código de banco {code} não está na lista do Banco de Portugal',
      nibIban: 'IBAN: {iban}',
      csv: ['Linha', 'Número', 'Tipo', 'Resultado', 'Motivo', 'Detalhe'],
      sep: ';'
    },
    en: {
      type: { nif: 'NIF', nib: 'NIB', iban: 'IBAN' },
      valid: 'Correctly written', invalid: 'Has an error',
      kind: {
        person: 'individual',
        nonresident: 'non-resident taxed only by final withholding',
        'entity-at': 'entity registered with the tax authority (funds, non-residents and others)',
        company: 'company or other legal person (NIPC)'
      },
      code: {
        'ok-nif': 'The check digit is right.',
        'ok-iban': 'The check digits are right.',
        'ok-nib': 'The check digits are right.',
        empty: 'Type a NIF, NIPC, IBAN or NIB.',
        length: 'It has {n} digits. A NIF has 9 and a NIB 21.',
        chars: 'It has signs that are neither letters nor digits.',
        unknown: 'It does not look like a NIF or an IBAN.',
        'nif-first': 'No NIF starts with 0.',
        'nif-check': 'The last digit should be {d}: perhaps two digits are swapped or one was copied wrongly.',
        'iban-country': '{cc} is not a country that uses IBAN.',
        'iban-length': 'An IBAN from {cc} has {n} characters; this one has {m}.',
        'iban-pt-digits': 'In a Portuguese IBAN, only digits follow PT.',
        'iban-check': 'The check digits do not match: a character is swapped or was copied wrongly.',
        'nib-check': 'The last two digits of the NIB do not match: a digit is swapped or was copied wrongly.'
      },
      vatForm: 'written as a VAT number (PT + NIF)',
      bank: 'Bank: {name}',
      bankShared: 'Bank: {name} (code shared by {n} institutions)',
      bankFormer: 'Code {code}, merged into {into} ({name}) on {on}; still accepted',
      bankUnlisted: 'Bank code {code} is not on the Banco de Portugal list',
      nibIban: 'IBAN: {iban}',
      csv: ['Line', 'Number', 'Type', 'Result', 'Reason', 'Detail'],
      sep: ','
    }
  };

  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : String(o[k]); }); }
  function lang(l) { return l === 'en' ? L.en : L.pt; }
  function isoToLocal(d, l) { var p = String(d || '').split('-'); return p.length === 3 ? (l === 'en' ? p[2] + '/' + p[1] + '/' + p[0] : p[2] + '-' + p[1] + '-' + p[0]) : d; }

  // Grouped for reading: NIF 123 456 789, IBAN in fours, NIB 4-4-11-2 as the BdP writes it.
  function format(r) {
    var v = r.value || '';
    if (r.type === 'nif') return (r.vatForm ? 'PT ' : '') + v.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
    if (r.type === 'iban') return v.replace(/(.{4})(?=.)/g, '$1 ');
    if (r.type === 'nib') return v.replace(/^(\d{4})(\d{4})(\d{11})(\d{2})$/, '$1 $2 $3 $4');
    return v;
  }

  function reason(r, l) {
    var T = lang(l);
    var key = r.code === 'ok' ? 'ok-' + r.type : r.code;
    return fill(T.code[key] || T.code.unknown, {
      n: r.code === 'iban-length' ? r.expectedLength : r.length, m: (r.value || '').length,
      d: r.expected, cc: r.country
    });
  }

  // Extra facts shown beside a correct result: the NIF type, or the bank for a PT IBAN / NIB.
  function details(r, l) {
    var T = lang(l), out = [];
    if (r.type === 'nif' && r.ok) out.push(T.kind[r.kind].charAt(0).toUpperCase() + T.kind[r.kind].slice(1));
    if (r.type === 'nif' && r.vatForm) out.push(T.vatForm);
    if (r.bank && (r.ok || r.code === 'nib-check')) {
      var b = r.bank;
      if (b.former) out.push(fill(T.bankFormer, { code: b.code, into: b.mergedInto, name: b.name, on: isoToLocal(b.on, l) }));
      else if (b.unlisted) out.push(fill(T.bankUnlisted, { code: b.code }));
      else if (b.shared) out.push(fill(T.bankShared, { name: b.name, n: b.shared }));
      else out.push(fill(T.bank, { name: b.name }));
    }
    if (r.type === 'nib' && r.ok) out.push(fill(T.nibIban, { iban: format({ type: 'iban', value: r.iban }) }));
    return out;
  }

  // One result as words: {title, reason, details[]}
  function describe(r, l) {
    var T = lang(l);
    return {
      title: r.code === 'empty' ? '' : (r.type ? T.type[r.type] + ' ' : '') + format(r) + ': ' + (r.ok ? T.valid : T.invalid).toLowerCase(),
      verdict: r.ok ? T.valid : T.invalid,
      reason: reason(r, l),
      details: details(r, l)
    };
  }

  function csvCell(s, sep) {
    s = String(s == null ? '' : s);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // keep spreadsheets from reading a pasted value as a formula
    return /["\n\r]/.test(s) || s.indexOf(sep) > -1 ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  // CSV for the "Descarregar CSV" button. pt uses ";" (Excel in pt-PT), en ",". Starts with a BOM so Excel reads UTF-8.
  function toCSV(list, l) {
    var T = lang(l), sep = T.sep, rows = [T.csv.join(sep)];
    var arr = list && list.rows ? list.rows : list || [];
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i], d = describe(r, l);
      rows.push([r.line || i + 1, r.input != null ? String(r.input).trim() : r.value, r.type ? T.type[r.type] : '',
        d.verdict, d.reason, d.details.join(' | ')].map(function (c) { return csvCell(c, sep); }).join(sep));
    }
    return '\ufeff' + rows.join('\r\n') + '\r\n';
  }

  return {
    version: '2026-12-23',
    MAX_LINES: MAX_LINES,
    clean: clean,
    check: check,
    checkList: checkList,
    checkNif: function (v) { return check(v); },
    nifCheckDigit: nifCheckDigit,
    nibCheckDigits: function (first19) { return 98 - mod97(String(first19) + '00'); },
    ibanCheckDigits: function (cc, bban) { var d = 98 - mod97(ibanDigits(String(cc).toUpperCase() + '00' + String(bban).toUpperCase())); return (d < 10 ? '0' : '') + d; },
    mod97: mod97,
    format: format,
    describe: describe,
    toCSV: toCSV,
    labels: L
  };
});
