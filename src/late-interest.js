/* W2 late-payment interest engine ("juros de mora", cook job 283, 23 Dec 2026). Plain JS, no dependencies.
 * Runs in the browser (window.W2Juros) and in Node (require('./late-interest.js')). Nothing is sent anywhere.
 *
 * Law
 * - DL 62/2013 art. 4.º n.º 2: interest runs "a contar do dia subsequente à data de vencimento", without any letter first.
 *   Art. 4.º n.º 3 a): with no agreed due date, 30 days after the debtor receives the invoice. Art. 4.º n.º 1: a rate agreed
 *   in the contract replaces the legal one. Art. 7.º: 40 € minimum compensation per late transaction.
 * - Portaria 277/2013 art. 2.º: s3 (n.º 1, § 3.º art. 102.º Código Comercial) = ECB rate + 7 pp; dl62 (n.º 2, DL 62/2013)
 *   = ECB rate + 8 pp; art. 3.º: each semester's figures are published by notice in the DR by 15 January / 15 July.
 *   rates.json holds the published figure of every semester (typed from the notice, never computed here).
 * - Civil debts: Código Civil art. 559.º and Portaria 291/2003: 4 % a year (rates.json "civil").
 *
 * Formula: interest = sum over the late days of amount x (the annual rate in force on that day) / day basis.
 * Simple interest, rounded half-up to the cent once, at the end. Integer maths (cents x basis points x days) with BigInt.
 *
 * OPEN CHOICES FOR DANIEL (job 278, "Decisions" 1). Both defaults are 278's recommendation and must be stated on the page:
 *   1. perSemester (default true): each semester's rate applies to the days inside that semester. false = the rate in force
 *      on the first late day is used for the whole period.
 *   2. dayBasis (default 365): calendar days / 365, also in leap years. 'actual' = days in a leap year count /366.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.W2Juros = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 86400000;
  var COMPENSATION_CENTS = 4000;   // DL 62/2013 art. 7.º n.º 1: "um montante mínimo de 40,00 EUR"
  var DEFAULTS = { perSemester: true, dayBasis: 365 };

  // 'YYYY-MM-DD' -> whole days since 1970-01-01 (UTC, so no clock or DST change can move a date). NaN if not a real date.
  function dayNum(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3], t = Date.UTC(y, mo - 1, d), dt = new Date(t);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return NaN;
    return t / DAY;
  }
  function isoOf(n) { return new Date(n * DAY).toISOString().slice(0, 10); }
  function yearOf(n) { return new Date(n * DAY).getUTCFullYear(); }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function bp(rate) { return Math.round(rate * 100); }   // 10.40 % -> 1040 basis points (the data has at most 2 decimals)

  function semesterOf(n, rates) {
    var s = rates && rates.semesters || [];
    for (var i = s.length - 1; i >= 0; i--) {
      if (n >= dayNum(s[i].from) && n <= dayNum(s[i].to)) return s[i];
    }
    return null;
  }

  // The rate for one day: {rate, id, row} or {error}
  function rateFor(n, kind, rates, contractRate) {
    if (contractRate != null) return { rate: contractRate, id: 'contract' };
    if (kind === 'civil') {
      var c = rates && rates.civil;
      if (!c) return { error: 'no-data' };
      if (c.from && n < dayNum(c.from)) return { error: 'before-data', first: c.from };
      return { rate: c.rate, id: 'civil' };
    }
    var row = semesterOf(n, rates);
    if (!row) {
      var s = rates && rates.semesters || [];
      if (!s.length) return { error: 'no-data' };
      return n < dayNum(s[0].from) ? { error: 'before-data', first: s[0].from } : { error: 'after-data', last: s[s.length - 1].to };
    }
    return { rate: row[kind], id: row.from, row: row };
  }

  /* calc(input, rates, options)
   * input: {
   *   cents:        amount owed in cents (invoice total with VAT and charges, DL 62/2013 art. 3.º h)), integer > 0
   *   kind:         'dl62' (between businesses or with a public body, default) | 's3' (other commercial credit) | 'civil'
   *   due:          'YYYY-MM-DD' due date; or leave it out and give
   *   received:     'YYYY-MM-DD' date the debtor received the invoice (no due date agreed: due = received + 30 days)
   *   paid:         'YYYY-MM-DD' payment date (the page defaults it to today); interest counts up to and including it
   *   contractRate: optional annual % agreed in the contract (replaces the legal rate)
   *   compensation: optional boolean, the 40 €; default true for dl62, false for s3; never for civil
   * }
   * Returns {ok:true, ...} or {ok:false, code, ...}. Money in cents.
   */
  function calc(input, rates, options) {
    var o = {}, k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    if (options) for (k in options) o[k] = options[k];
    var x = input || {};
    var kind = x.kind || 'dl62';
    if (kind !== 'dl62' && kind !== 's3' && kind !== 'civil') return { ok: false, code: 'kind' };
    var cents = x.cents;
    if (typeof cents !== 'number' || !isFinite(cents) || cents !== Math.floor(cents) || cents <= 0) return { ok: false, code: 'amount' };
    var contract = x.contractRate;
    if (contract === '' || contract === undefined) contract = null;
    if (contract != null && (typeof contract !== 'number' || !isFinite(contract) || contract < 0 || contract > 100)) return { ok: false, code: 'contract-rate' };

    var due, dueRule = 'agreed';
    if (x.due) due = dayNum(x.due);
    else if (x.received) { due = dayNum(x.received) + 30; dueRule = 'received+30'; }   // DL 62/2013 art. 4.º n.º 3 a)
    else return { ok: false, code: 'due-missing' };
    if (isNaN(due)) return { ok: false, code: 'date', field: x.due ? 'due' : 'received' };
    var paid = dayNum(x.paid);
    if (isNaN(paid)) return { ok: false, code: 'date', field: 'paid' };

    var compensation = kind === 'civil' ? false : x.compensation != null ? !!x.compensation : kind === 'dl62';
    var base = { ok: true, code: 'ok', kind: kind, cents: cents, due: isoOf(due), dueRule: dueRule, paid: isoOf(paid),
      contractRate: contract, perSemester: !!o.perSemester, dayBasis: o.dayBasis === 'actual' ? 'actual' : 365 };

    if (paid <= due) {   // paid on time: no interest, no 40 €
      base.code = 'not-late'; base.days = 0; base.interestCents = 0; base.compensationCents = 0; base.totalCents = 0;
      base.segments = []; base.notices = []; return base;
    }

    var first = due + 1;
    var fixed = null;   // perSemester false: the first late day's rate for the whole period
    if (!o.perSemester) { fixed = rateFor(first, kind, rates, contract); if (fixed.error) return errorOut(fixed); }

    // Walk day by day and group equal (rate, divisor) runs into segments. Even 20 years is only 7 300 steps.
    var segs = [], num = BigInt(0), cur = null;
    for (var n = first; n <= paid; n++) {
      var r = fixed || rateFor(n, kind, rates, contract);
      if (r.error) return errorOut(r);
      var div = base.dayBasis === 'actual' && isLeap(yearOf(n)) ? 366 : 365;
      var key = r.id + '|' + r.rate + '|' + div;
      if (!cur || cur.key !== key) {
        cur = { key: key, from: isoOf(n), to: isoOf(n), days: 0, rate: r.rate, divisor: div, source: r.row || null, kindOfRate: r.id === 'contract' ? 'contract' : kind === 'civil' ? 'civil' : 'legal' };
        segs.push(cur);
      }
      cur.to = isoOf(n); cur.days++;
    }
    // Sum exactly: interest in cents = sum(cents x bp x days / (10 000 x divisor)), one rounding at the end.
    var den = BigInt(1), i;
    var divisors = {};
    for (i = 0; i < segs.length; i++) divisors[segs[i].divisor] = 1;
    for (k in divisors) den *= BigInt(k);
    den *= BigInt(10000);
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      num += BigInt(cents) * BigInt(bp(s.rate)) * BigInt(s.days) * (den / (BigInt(10000) * BigInt(s.divisor)));
      s.interest = roundDiv(BigInt(cents) * BigInt(bp(s.rate)) * BigInt(s.days), BigInt(10000) * BigInt(s.divisor));   // shown per row; may differ by a cent from the total
      delete s.key;
    }
    var interest = roundDiv(num, den);
    var notices = [];
    for (i = 0; i < segs.length; i++) if (segs[i].source && notices.indexOf(segs[i].source.aviso) < 0) notices.push(segs[i].source.aviso);

    base.days = paid - due;
    base.segments = segs.map(function (s) {
      var out = { from: s.from, to: s.to, days: s.days, rate: s.rate, divisor: s.divisor, rateType: s.kindOfRate, interestCents: s.interest };
      if (s.source) { out.aviso = s.source.aviso; out.dr = s.source.dr; out.url = s.source.url; }
      return out;
    });
    base.interestCents = interest;
    base.compensationCents = compensation ? COMPENSATION_CENTS : 0;
    base.totalCents = interest + base.compensationCents;
    base.notices = notices;
    return base;
  }

  function roundDiv(a, b) {   // half-up for non-negative a, b
    return Number((a * BigInt(2) + b) / (b * BigInt(2)));
  }

  function errorOut(r) {
    var out = { ok: false, code: r.error };
    if (r.first) out.first = r.first;
    if (r.last) out.last = r.last;
    return out;
  }

  // The rate in force on a date (for the page lead: "10,40 % ao ano no 2.º semestre de 2026"). {rate, row} or null.
  function current(kind, rates, iso) {
    var n = iso ? dayNum(iso) : Math.floor(Date.now() / DAY);
    var r = rateFor(n, kind || 'dl62', rates, null);
    return r.error ? null : { rate: r.rate, row: r.row || null };
  }

  // ---- Words (plain pt-PT and British English) ----
  var L = {
    pt: {
      kind: {
        dl62: 'Entre empresas, ou entre uma empresa e uma entidade pública (DL 62/2013)',
        s3: 'Outro crédito de uma empresa comercial',
        civil: 'Dívida civil, por exemplo de um particular'
      },
      code: {
        ok: '',
        'not-late': 'Pago dentro do prazo: não há juros de mora.',
        amount: 'Escreva o valor em dívida, por exemplo 1000 ou 1 234,56.',
        kind: 'Escolha quem deve.',
        'contract-rate': 'Escreva a taxa do contrato em %, por exemplo 8 ou 8,5.',
        'due-missing': 'Escreva a data de vencimento ou a data em que o devedor recebeu a fatura.',
        date: 'Esta data não existe. Use dia, mês e ano.',
        'before-data': 'Só temos as taxas desde {first}. Para datas anteriores, veja o aviso desse semestre no Diário da República.',
        'after-data': 'A taxa depois de {last} ainda não foi publicada. Sai no Diário da República até 15 de janeiro ou 15 de julho.',
        'no-data': 'Faltam as taxas.'
      },
      rateType: { legal: 'taxa legal', contract: 'taxa do contrato', civil: 'taxa civil' },
      dueRule: 'Sem data acordada: vence 30 dias depois de receber a fatura ({due}).',
      semester: ['1.º semestre', '2.º semestre'],
      line: '{days} dias de atraso sobre {amount}: juros de {interest}',
      lineComp: '{days} dias de atraso sobre {amount}: juros de {interest}, mais {comp} de indemnização (DL 62/2013, art. 7.º), total {total}',
      seg: '{from} a {to}: {days} dias a {rate} = {interest}',
      sources: 'Taxas: {notices}.',
      copy: 'Juros de mora de {amount} vencidos a {due} e pagos a {paid} ({kind}): {result}. {segs}. Fórmula: valor × taxa × dias ÷ {div}. {sources}',
      dayWord: 'dias', dayOne: 'dia'
    },
    en: {
      kind: {
        dl62: 'Between businesses, or a business and a public body (DL 62/2013)',
        s3: 'Other debt owed to a commercial business',
        civil: 'Civil debt, for example owed by a private person'
      },
      code: {
        ok: '',
        'not-late': 'Paid on time: there is no late interest.',
        amount: 'Type the amount owed, for example 1000 or 1,234.56.',
        kind: 'Choose who owes the money.',
        'contract-rate': 'Type the contract rate in %, for example 8 or 8.5.',
        'due-missing': 'Type the due date, or the date the debtor received the invoice.',
        date: 'This date does not exist. Use day, month and year.',
        'before-data': 'We have the rates from {first} only. For earlier dates, see that semester\'s notice in the Diário da República.',
        'after-data': 'The rate after {last} has not been published yet. It comes out in the Diário da República by 15 January or 15 July.',
        'no-data': 'The rates are missing.'
      },
      rateType: { legal: 'legal rate', contract: 'contract rate', civil: 'civil rate' },
      dueRule: 'No agreed date: due 30 days after the invoice was received ({due}).',
      semester: ['1st half', '2nd half'],
      line: '{days} days late on {amount}: interest of {interest}',
      lineComp: '{days} days late on {amount}: interest of {interest}, plus {comp} compensation (DL 62/2013, art. 7), total {total}',
      seg: '{from} to {to}: {days} days at {rate} = {interest}',
      sources: 'Rates: {notices}.',
      copy: 'Late-payment interest on {amount} due on {due} and paid on {paid} ({kind}): {result}. {segs}. Formula: amount × rate × days ÷ {div}. {sources}',
      dayWord: 'days', dayOne: 'day'
    }
  };
  function T(l) { return l === 'en' ? L.en : L.pt; }
  function fill(s, o) { return s.replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : String(o[k]); }); }

  // House format: Intl pt-PT / en-GB, euro sign, grouping always (as /calculadora-iva/).
  function money(c, l) {
    try { return new Intl.NumberFormat(l === 'en' ? 'en-GB' : 'pt-PT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(c / 100); }
    catch (e) { var v = (c / 100).toFixed(2); return l === 'en' ? '€' + v : v.replace('.', ',') + ' €'; }
  }
  function pct(r, l) {
    var s = r === Math.floor(r) ? String(r) : (Math.round(r * 100) / 100).toFixed(2);   // 4 %, 10,40 % (as the notices write it)
    return (l === 'en' ? s : s.replace('.', ',')) + ' %';
  }
  function date(iso, l) { var p = iso.split('-'); return l === 'en' ? p[2] + '/' + p[1] + '/' + p[0] : p[2] + '/' + p[1] + '/' + p[0]; }

  function message(res, l) {
    var t = T(l);
    return fill(t.code[res.code] || '', { first: res.first ? date(res.first, l) : '', last: res.last ? date(res.last, l) : '' });
  }

  // Words for a result: {headline, segments[], dueNote, sources, copy}
  function describe(res, l) {
    var t = T(l);
    if (!res.ok || res.code === 'not-late') return { headline: message(res, l), segments: [], dueNote: '', sources: '', copy: '' };
    var o = { days: res.days, amount: money(res.cents, l), interest: money(res.interestCents, l), comp: money(res.compensationCents, l), total: money(res.totalCents, l) };
    var segs = res.segments.map(function (s) {
      return fill(t.seg, { from: date(s.from, l), to: date(s.to, l), days: s.days, rate: pct(s.rate, l) + (s.divisor === 366 ? ' ÷ 366' : ''), interest: money(s.interestCents, l) });
    });
    var head = fill(res.compensationCents ? t.lineComp : t.line, o);
    var sources = res.notices.length ? fill(t.sources, { notices: res.notices.join(', ') }) : '';
    return {
      headline: head,
      segments: segs,
      dueNote: res.dueRule === 'received+30' ? fill(t.dueRule, { due: date(res.due, l) }) : '',
      sources: sources,
      copy: fill(t.copy, { amount: o.amount, due: date(res.due, l), paid: date(res.paid, l), kind: t.kind[res.kind].replace(/ \(.*\)$/, ''),
        result: head.replace(/^.*?: /, ''), segs: segs.join('; '), div: res.dayBasis === 'actual' ? '365 (366)' : '365', sources: sources }).replace(/\s+$/, '')
    };
  }

  return {
    version: '2026-12-23',
    COMPENSATION_CENTS: COMPENSATION_CENTS,
    DEFAULTS: DEFAULTS,
    calc: calc,
    current: current,
    describe: describe,
    message: message,
    money: money,
    pct: pct,
    dayNum: dayNum,
    isoOf: isoOf,
    labels: L
  };
});
