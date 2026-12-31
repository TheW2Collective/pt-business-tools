// Late-payment interest (juros de mora) from Node. Run from the repository root: node examples/late-interest.node.js
'use strict';
const W2Juros = require('../src/late-interest.js');
const rates = require('../data/rates.json');   // the official rate of every semester since 2020

// 1 000 EUR between businesses (DL 62/2013), due 31 July 2026, paid 29 September 2026
const result = W2Juros.calc({ cents: 100000, kind: 'dl62', due: '2026-07-31', paid: '2026-09-29' }, rates);
if (!result.ok) throw new Error(W2Juros.message(result, 'en'));

const words = W2Juros.describe(result, 'en');   // or 'pt'
console.log(words.headline);
for (const line of words.segments) console.log('  ' + line);
console.log(words.sources);

// The same debt as a civil debt (4 % a year, no 40 EUR compensation)
const civil = W2Juros.calc({ cents: 100000, kind: 'civil', due: '2026-07-31', paid: '2026-09-29' }, rates);
console.log('Civil: ' + W2Juros.money(civil.interestCents, 'en'));

// The newest published rate for commercial transactions (the last semester in rates.json)
const now = W2Juros.current('dl62', rates, rates.semesters[rates.semesters.length - 1].from);
console.log('DL 62/2013 rate: ' + W2Juros.pct(now.rate, 'en') + ' (' + now.row.aviso + ')');
