# Scripts (run from the repository root)

- `python3 -I scripts/rates.py` rebuilds `data/rates.json` from the notice texts in `dl/` (not in the repository). Each January and July: save the new Aviso as `dl/<name>.pdf`, extract its text (`swift scripts/pdftext.swift dl/<name>.pdf > dl/<name>.txt` on macOS, or any PDF-to-text tool), add the name and the notice's address to `FILES` in the script, and run it. It reads both rates from the notice text itself, and stops if the commercial rate is not the other plus 1 point or if the semesters do not join up.
- `python3 -I scripts/oracle.py` writes `test/fixtures/` again: 60 interest cases worked out day by day with Python's Decimal, and 1,000 random NIFs, as an independent check on the JavaScript.
- Then `node --test`.
