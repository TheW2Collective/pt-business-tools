// Check NIFs, IBANs and NIBs from Node. Run from the repository root: node examples/nif-iban.node.js
'use strict';
const W2Check = require('../src/nif-iban.js');
const data = {
  banks: require('../data/banks.json'),          // Banco de Portugal bank list: names the bank
  countries: require('../data/iban-countries.json') // SWIFT registry: IBAN length per country
};

for (const value of ['123456789', '123456798', 'PT50 1234 4321 1234 5678 9017 2', '1234 4321 1234 5678 9017 2']) {
  const result = W2Check.check(value, data);
  const words = W2Check.describe(result, 'en');   // or 'pt'
  console.log(words.title);
  console.log('  ' + words.reason + (words.details.length ? ' ' + words.details.join('; ') : ''));
}

// A pasted list (one value per line, up to 2 000), and a CSV for a spreadsheet
const list = W2Check.checkList('123456789\n\n999999999\nPT50 1234 4321 1234 5678 9017 2', data);
console.log(list.ok + ' correctly written, ' + list.bad + ' with an error');
console.log(W2Check.toCSV(list, 'en'));
