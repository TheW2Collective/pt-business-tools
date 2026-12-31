# Rebuild data/rates.json from the notice texts in dl/ (save each notice PDF in dl/, then on macOS:
#   swift scripts/pdftext.swift dl/X.pdf > dl/X.txt ; any PDF-to-text tool will do). Run from the repository root:
#   python3 -I scripts/rates.py
# Every figure is read from the notice text, never typed: § 3 (s3) and § 5 + DL 62/2013 (dl62) for the semester the notice names.
import glob, json, re, datetime
AT = 'https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/legislacao/diplomas_legislativos/Documents/'
FILES = {  # text file -> (PDF url, DR fallback when the PDF has no header line)
 'Aviso_1568_2020': AT + 'Aviso_1568_2020.pdf', 'Aviso_2239_2021': AT + 'Aviso_2239_2021.pdf',
 'Aviso_13486_2021': AT + 'Aviso_13486_2021.pdf', 'Aviso_1535_2022': AT + 'Aviso_1535_2022.pdf',
 'Aviso_13997_2022': AT + 'Aviso_13997_2022.pdf', 'Aviso_1672_2023': AT + 'Aviso_1672_2023.pdf',
 'Aviso_14922_2023': AT + 'Aviso_14922_2023.pdf', 'Aviso_1850_2024': AT + 'Aviso_1850_2024.pdf',
 'Aviso_14751_2024_2': AT + 'Aviso_14751_2024_2.pdf', 'aviso-1278_2025_2': AT + 'Aviso_1278_2025_2.pdf',
 'aviso-16792_2025_2': AT + 'Aviso_16792_2025_2.pdf', 'aviso-822-2026': 'https://at.madeira.gov.pt/ficheiros/aviso-822-2026-2.pdf',
 'aviso-16623-2026': 'https://lexpoint.pt/conteudos/1073/147220/legislacao/aviso-no-1662320262-dr-no-1272026-serie-ii-de-03072026',
 'dr10974': 'https://diariodarepublica.pt/dr/detalhe/aviso/10974-2020-138963755',
}
EXTRA = json.load(open('src/rates-extra.json')) if glob.glob('src/rates-extra.json') else {}
rows = []
for stem, url in FILES.items():
    fs = glob.glob(f'dl/{stem}.txt')
    if not fs: print('missing', stem); continue
    t = re.sub(r'\s+', ' ', open(fs[0], encoding='utf-8', errors='replace').read())
    av = re.search(r'Aviso n\.º (\d+/\d{4}(?:/2)?)', t).group(1)
    dr = re.search(r'Diário da República n\.º (\d+/\d{4}), Série II de (\d{4}-\d\d-\d\d)', t)
    if dr: drn, drd = dr.group(1), dr.group(2)
    else:  # the 2.ª série page header: "2.ª série N.º 127 03-07-2026"
        h = re.search(r'2\.ª série N\.º (\d+) (\d\d)-(\d\d)-(\d{4})', t); drn, drd = f'{h.group(1)}/{h.group(4)}', f'{h.group(4)}-{h.group(3)}-{h.group(2)}'
    got = {}
    for m in re.finditer(r'(§ ?[35]\.º).{0,200}?em vigor no ([12])\.º semestre de (\d{4}), é de (\d+(?:,\d+)?) ?%', t):
        got['s3' if '3' in m.group(1) else 'dl62'] = (float(m.group(4).replace(',', '.')), int(m.group(2)), int(m.group(3)))
    assert set(got) == {'s3', 'dl62'}, (stem, got)
    (a, s, y), (b, s2, y2) = got['s3'], got['dl62']; assert (s, y) == (s2, y2) and round(b - a, 2) == 1.0, (stem, got)
    rows.append({'from': f'{y}-{"01" if s == 1 else "07"}-01', 'to': f'{y}-{"06-30" if s == 1 else "12-31"}', 's3': a, 'dl62': b,
                 'aviso': f'Aviso n.º {av}', 'dr': f'Diário da República n.º {drn}, 2.ª série, {drd}', 'url': url or EXTRA.get(stem, {}).get('url')})
rows.sort(key=lambda r: r['from'])
for p, n in zip(rows, rows[1:]):  # no gaps, no overlaps
    assert datetime.date.fromisoformat(p['to']) + datetime.timedelta(1) == datetime.date.fromisoformat(n['from']), (p['from'], n['from'])
out = {
 'about': 'Taxas supletivas de juros moratórios (Portaria 277/2013, art. 2.º and 3.º). One row per semester: s3 = credits of commercial businesses, '
          '§ 3.º art. 102.º Código Comercial (ECB rate + 7 pp); dl62 = commercial transactions, § 5.º art. 102.º and DL 62/2013 (ECB rate + 8 pp). '
          'Figures typed from each notice (Aviso) in the Diário da República, 2.ª série, never computed from the ECB rate.',
 'portaria': {'ref': 'Portaria n.º 277/2013, de 26 de agosto', 'url': 'https://diariodarepublica.pt/dr/detalhe/portaria/277-2013-499511'},
 'civil': {'rate': 4.0, 'ref': 'Portaria n.º 291/2003, de 8 de abril, 1.º (Código Civil, art. 559.º, n.º 1)', 'from': '2003-05-01',
           'url': 'https://diariodarepublica.pt/dr/detalhe/portaria/291-2003-223663'},
 'checked': datetime.date.today().isoformat(),
 'next': {'from': '2027-01-01', 'due': '2027-01-15', 'status': 'TODO: notice for the 1st semester of 2027 not yet published on ' + datetime.date.today().isoformat() +
          ' (Portaria 277/2013 art. 3.º: published by 15 January). Add a row when it is out; until then the engine refuses dates from 2027-01-01.'},
 'semesters': rows}
json.dump(out, open('data/rates.json', 'w'), ensure_ascii=False, indent=1)
print(len(rows), 'semesters', rows[0]['from'], '->', rows[-1]['to'])
for r in rows: print(r['from'], r['s3'], r['dl62'], r['aviso'], '|', r['dr'])
