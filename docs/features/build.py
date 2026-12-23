# Builds catalogue.json and FEATURES.md from features.py and requirements.json, and fails if any requirement is
# unassigned. Run: python3 docs/features/build.py
import json, os, sys, collections
D = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, D)
from features import F
R = json.load(open(os.path.join(D, 'requirements.json')))
NAMES = {'A': 'Accubate SRS', 'E': 'Explara SRS', 'S': 'Sched SRS', 'T': 'Tracxn SRS', 'P': 'ProGull whitepaper'}
# Tracxn acceptance tests restate requirements; each is attached to the feature it exercises.
TESTS = {1:'shell.search',2:'shell.search',3:'lists.url-state',4:'lists.views',5:'lists.table',6:'lists.table',7:'lists.filters',8:'lists.filters',9:'directory.databases',10:'lists.export',11:'lists.export',12:'lists.saved-searches',13:'directory.profile',14:'directory.profile-actions',15:'directory.sectors',16:'funding.deals',17:'assistant',18:'directory.lists',19:'account.profile',20:'nfr.portability'}
prefixes = [(src, f[0]) for f in F for src in f[5]]
def owner(r):
    if r['src'] == 'T' and r['no'].startswith('19.2.'): return TESTS[int(r['no'].split('.')[2])]
    if r['pri'] in ('Withdrawn', 'Non', 'Wit') or r['text'].startswith('Withdrawn'): return 'withdrawn'
    rid = r['src'] + ':' + r['no']; best = None
    for p, key in prefixes:
        if rid == p or rid.startswith(p + '.'):
            if best is None or len(p) > len(best[0]): best = (p, key)
    return best and best[1]
F.append(('withdrawn', 'None', 'Withdrawn requirements', 'Requirements their own documents withdrew in favour of another.', 'Kept for traceability only.', [], 'na'))
keys = {f[0] for f in F}; assert len(keys) == len(F), 'duplicate feature key'
out, missing = [], []
for r in R:
    k = owner(r)
    if not k: missing.append(r['src'] + ':' + r['no'] + ' ' + r['text'][:70]); continue
    out.append({**r, 'feature': k})
if missing: print('UNASSIGNED', len(missing)); print('\n'.join(missing)); sys.exit(1)
by = collections.defaultdict(list)
for r in out: by[r['feature']].append(r)
empty = [f[0] for f in F if not by[f[0]] and not f[0].startswith('na.')]
if empty: print('features without requirements:', empty)
cat = [{'key': f[0], 'module': f[1], 'title': f[2], 'intent': f[3], 'how': f[4], 'status': f[6],
        'requirements': [{'id': r['src'] + ':' + r['no'], 'priority': r['pri'], 'text': r['text']} for r in by[f[0]]]} for f in F]
json.dump(cat, open(os.path.join(D, 'catalogue.json'), 'w'), indent=1, ensure_ascii=False)
live = [r for r in out if r['feature'] != 'withdrawn' and r['pri'] != 'Test']
st = collections.Counter(f[6] for f in F); rs = collections.Counter(next(x[6] for x in F if x[0] == r['feature']) for r in live)
L = ['# onenasscom feature repository', '',
 'Every requirement of the five reference specifications, grouped into features by what they do and why. Built by `docs/features/build.py` from `features.py` (the features) and `requirements.json` (the requirements as extracted); `catalogue.json` is the machine-readable result.', '',
 '| Source | Requirements |', '|---|---|'] + [f'| {NAMES[s]} | {n} |' for s, n in sorted(collections.Counter(r["src"] for r in live).items())] + [
 f'| Total | {len(live)} |', '', 'Withdrawn requirements and acceptance tests are kept in the catalogue but not counted.', '',
 '| Status | Features | Requirements |', '|---|---|---|'] + [f'| {s} | {st[s]} | {rs[s]} |' for s in ('have', 'partial', 'build', 'na')] + ['']
mod = None
for f in F:
    if f[1] != mod: mod = f[1]; L += [f'## {mod}', '']
    ids = ', '.join(r['src'] + ':' + r['no'] for r in by[f[0]])
    L += [f'### {f[2]} ({f[6]})', '', f'**Intent.** {f[3]}', '', f'**How it works in onenasscom.** {f[4]}', '', f'**Sources.** {ids}', '']
open(os.path.join(D, 'FEATURES.md'), 'w').write('\n'.join(L))
print('features', len(F), dict(st), '| live requirements', len(live), dict(rs))
