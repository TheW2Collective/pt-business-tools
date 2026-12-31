# An independent Python oracle (Decimal, day by day) that writes the JS test fixtures.
# Run from the repository root: python3 -I scripts/oracle.py   (rewrites test/fixtures/*.json)
import json, random
from datetime import date, timedelta
from decimal import Decimal as D, ROUND_HALF_UP
R = json.load(open('data/rates.json'))
SEM = [(date.fromisoformat(r['from']), date.fromisoformat(r['to']), D(str(r['s3'])), D(str(r['dl62']))) for r in R['semesters']]
def rate(d, kind, contract):
    if contract is not None: return D(str(contract))
    if kind == 'civil': return D(str(R['civil']['rate']))
    for a, b, s3, dl in SEM:
        if a <= d <= b: return s3 if kind == 's3' else dl
    raise LookupError(d)
def interest(cents, due, paid, kind, contract=None, actual=False):
    tot = D(0); d = due + timedelta(1)
    while d <= paid:
        y = d.year; div = 366 if actual and (y % 4 == 0 and (y % 100 or y % 400 == 0)) else 365
        tot += D(cents) * rate(d, kind, contract) / 100 / div; d += timedelta(1)
    return int(tot.quantize(D('1'), ROUND_HALF_UP))
rnd = random.Random(283)
cases = []
fixed = [  # name, cents, due, paid, kind, contract, actual
 ('worked ex1 dl62', 100000, '2026-07-31', '2026-09-29', 'dl62', None, False),
 ('worked ex1 s3', 100000, '2026-07-31', '2026-09-29', 's3', None, False),
 ('worked ex2 across 1 Jul', 250000, '2026-06-15', '2026-08-14', 'dl62', None, False),
 ('worked ex3 civil', 80000, '2026-03-10', '2026-06-08', 'civil', None, False),
 ('one day into 2026-1', 100000, '2025-12-31', '2026-01-01', 'dl62', None, False),
 ('one day into 2026-2', 100000, '2026-06-30', '2026-07-01', 'dl62', None, False),
 ('due on last day of a semester', 123456, '2024-06-30', '2024-07-31', 's3', None, False),
 ('due on first day of a semester', 123456, '2024-07-01', '2024-07-31', 's3', None, False),
 ('leap February 2024 /365', 1000000, '2024-02-27', '2024-03-01', 'dl62', None, False),
 ('leap February 2024 /366', 1000000, '2024-02-27', '2024-03-01', 'dl62', None, True),
 ('whole leap year 2024 /365', 1000000, '2023-12-31', '2024-12-31', 'dl62', None, False),
 ('whole leap year 2024 /366', 1000000, '2023-12-31', '2024-12-31', 'dl62', None, True),
 ('across 1 Jan 2023 rate jump', 500000, '2022-12-01', '2023-02-01', 'dl62', None, False),
 ('2020 to 2026, all 14 semesters', 1000000, '2019-12-31', '2026-12-31', 'dl62', None, False),
 ('contract rate 5 %', 100000, '2026-06-15', '2026-08-14', 'dl62', 5, False),
 ('contract rate 12.75 % across 1 Jan', 333333, '2025-11-30', '2026-02-28', 's3', 12.75, False),
 ('civil across 2024 leap day', 50000, '2024-02-01', '2024-04-01', 'civil', None, False),
 ('one cent', 1, '2026-01-01', '2026-12-31', 'dl62', None, False),
 ('big amount', 9999999999, '2021-03-15', '2026-11-20', 'dl62', None, False),
]
for n, c, due, paid, k, ct, act in fixed:
    cases.append(dict(name=n, cents=c, due=due, paid=paid, kind=k, contractRate=ct, actual=act,
                      interest=interest(c, date.fromisoformat(due), date.fromisoformat(paid), k, ct, act)))
lo, hi = date(2020, 1, 1), date(2026, 12, 31)
while len(cases) < 60:
    due = lo - timedelta(1) + timedelta(rnd.randrange((hi - lo).days))
    paid = due + timedelta(rnd.randrange(1, 900))
    if paid > hi: continue
    k = rnd.choice(['dl62', 's3', 'civil']); c = rnd.randrange(1, 5_000_000_00); act = rnd.random() < 0.2
    ct = rnd.choice([None, None, None, round(rnd.uniform(0, 20), 2)])
    cases.append(dict(name=f'random {len(cases)}', cents=c, due=due.isoformat(), paid=paid.isoformat(), kind=k, contractRate=ct, actual=act,
                      interest=interest(c, due, paid, k, ct, act)))
json.dump(cases, open('test/fixtures/juros-cases.json', 'w'), indent=0)
# NIF: 1000 random numbers, first digit only 0 or 5-9 (companies and entities, never a person's number range)
def nif_ok(n):
    s = sum(int(c) * w for c, w in zip(n[:8], range(9, 1, -1))); r = s % 11
    return (0 if r < 2 else 11 - r) == int(n[8])
nifs = []
for i in range(1000):
    n = rnd.choice('056789') + ''.join(rnd.choice('0123456789') for _ in range(8))
    nifs.append([n, nif_ok(n) and n[0] != '0'])
json.dump(nifs, open('test/fixtures/nif-random.json', 'w'))
print(len(cases), 'interest cases;', sum(v for _, v in nifs), 'of 1000 random NIFs valid')
for c in cases[:4]: print(c['name'], c['interest'])
