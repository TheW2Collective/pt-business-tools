# pt-business-tools

Small, tested JavaScript for everyday Portuguese business checks. No dependencies, no build step, nothing sent anywhere: each file runs as a plain `<script>` in the browser or with `require` in Node 18 or later.

[Leia em português](README.pt.md)

## What is in it

- **`src/nif-iban.js`** checks a Portuguese NIF or NIPC (check digit with weights 9 to 2, modulo 11; type from the first digits, Decreto-Lei 14/2013, art. 4.º and 6.º), any IBAN (ISO 13616, MOD 97-10, length for 102 countries) and a NIB, and names the bank.
- **`src/late-interest.js`** works out late-payment interest (juros de mora) semester by semester, with each semester's official rate since 2020 as its Aviso in the Diário da República gives it (Portaria 277/2013, DL 62/2013; civil 4 %, Portaria 291/2003).
- **`src/wifi-card.js`** turns a network name and password into the `WIFI:` text phone cameras read, and draws the QR code itself (ISO/IEC 18004, level M) as SVG, PNG or canvas.

## Install

Copy the file from `src/`, and its data from `data/`, into your project:

```html
<script src="nif-iban.js"></script>
<script>W2Check.describe(W2Check.check('123456789'), 'en').verdict;   // "Correctly written"</script>
```

In Node: `require('./nif-iban.js')`. `examples/` has a short Node script and a plain HTML page for each engine (serve the folder, for example with `python3 -m http.server`).

## Limits

- A right check digit does not prove that a NIF or an IBAN exists, or whose it is. For EU VAT numbers, use VIES.
- The interest is a calculation, not legal advice. Dates after the last semester in `data/rates.json` are refused, not guessed.

## Data and upkeep

- **`data/banks.json`:** Banco de Portugal "Lista IBAN", list dated 4 December 2026 (read 23 December 2026), 170 institutions under 103 bank codes.
- **`data/rates.json`:** 14 semesters, 2020 to the end of 2026, each with its Aviso and link. **Each January and July** the new notice comes out (by 15 January / 15 July); add its row with `scripts/rates.py`, then run `scripts/oracle.py` and `node --test`. The 1st semester of 2027 is not out yet, so dates from 1 January 2027 get "not published yet".
- **`data/iban-countries.json`:** the SWIFT IBAN registry, 102 countries.

## Tests

`node --test`: 69 tests, no download, including 1,000 random NIFs and 60 interest cases checked against an independent Python oracle. Test numbers are official examples or generated ones.

## API

### `W2Check` (src/nif-iban.js)

| Call | Returns |
|---|---|
| `check(value, {banks, countries})` | `{type: 'nif' \| 'iban' \| 'nib' \| null, ok, code, kind?, expected?, bank?, iban?, nib?, ...}`. Spaces, dots, hyphens and quotes are ignored. Data is optional: without it, the bank name and the per-country length are skipped. |
| `checkList(text, data)` | `{rows, ok, bad, blank, truncated, max}` for up to 2,000 lines; blank lines skipped, line numbers kept |
| `describe(result, 'pt' \| 'en')` | `{title, verdict, reason, details[]}` in pt-PT or English |
| `toCSV(list, 'pt' \| 'en')` | CSV text (`;` in pt, `,` in en), with values that a spreadsheet would read as a formula defused |
| `nifCheckDigit('12345678')`, `nibCheckDigits(19 digits)`, `ibanCheckDigits('PT', bban)` | the check digits |

The verdict says "Correctly written" or "Has an error", never "valid", for the reason under Limits. The check-digit method for the NIF is the one invoicing software uses; the decree says only that the last digit is a check digit.

### `W2Juros` (src/late-interest.js)

| Call | Returns |
|---|---|
| `calc({cents, kind, due \| received, paid, contractRate?, compensation?}, rates, options?)` | `{ok, code, days, interestCents, compensationCents, totalCents, segments[], notices[], ...}` |
| `describe(result, 'pt' \| 'en')` | `{headline, segments[], dueNote, sources, copy}` |
| `message(result, lang)`, `money(cents, lang)`, `pct(rate, lang)`, `current(kind, rates, isoDate?)` | words, amounts and the rate in force on a date |

- `kind` is `'dl62'` (between businesses, or a business and a public body), `'s3'` (other debt owed to a commercial business) or `'civil'`.
- Interest runs from the day after the due date. With `received` instead of `due`, the due date is 30 days later (DL 62/2013, art. 4.º).
- The 40 EUR compensation (art. 7.º) is on by default for `dl62` and never applies to civil debts.
- Maths is exact (integers, BigInt) and rounded once, to the cent.
- Options: `perSemester` (default `true`: each semester's rate on its own days) and `dayBasis` (default `365`; `'actual'` divides leap-year days by 366).

### `W2Wifi` (src/wifi-card.js)

| Call | Returns |
|---|---|
| `wifi({ssid, password, security: 'WPA' \| 'WEP' \| 'nopass', hidden})` | `{ok, code, payload, security, warnings[]}`; `\ ; , : "` escaped |
| `encode(text, {mask?, minVersion?, eci?})` | the QR matrix: `{version, size, mask, get(x, y), ...}`, byte mode, versions 1 to 10, the mask chosen by the ISO 18004 penalty score; past 213 bytes `{ok: false, code: 'too-long'}`. A 32-byte name and a 63-character password fit even when every character is escaped. |
| `toSVG(qr, {title?})`, `toPNG(qr, {scale, dpi?})`, `drawCanvas(qr, canvas, {scale})` | one-path SVG; a 1-bit PNG as a `Uint8Array`, with no canvas needed |
| `parseWifi(text)`, `card(fields, {langs})` | reads a `WIFI:` text back; the texts for a printed card in Portuguese and English |

## Licence

MIT. Corrections are welcome as issues, especially a new semester's rate or a change to the bank list.

Made by [The W2 Collective](https://thew2collective.com/), a software company in Funchal, Madeira. The same kind of code runs in our free [VAT calculator](https://thew2collective.com/en/portugal-vat-calculator/) and [working days counter](https://thew2collective.com/en/portugal-working-days/).

<!-- To add when live (check each with curl -4 for a 200 first; never link a page before it is live):
- NIF and IBAN checker: https://thew2collective.com/en/portugal-nif-iban-checker/ (PT https://thew2collective.com/validar-nif-e-iban/)
- Late-payment interest calculator: https://thew2collective.com/en/portugal-late-payment-interest-calculator/ (PT https://thew2collective.com/calcular-juros-de-mora/)
- Wi-Fi card for holiday lets: https://thew2collective.com/en/holiday-let-welcome-book/#wifi (PT https://thew2collective.com/livro-de-informacoes-alojamento-local/#wifi)
-->
