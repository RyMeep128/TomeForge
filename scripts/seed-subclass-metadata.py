"""Extract factual class/subclass inventory metadata from configured 2014 books.

No descriptions or PDF pages are copied into the content library. Runtime query,
GUI, and publishing use the resulting JSON and never read these source PDFs.
"""
import hashlib
import json
import sys
from pathlib import Path
import re
import unicodedata

import pymupdf as fitz

ROOT = Path(__file__).resolve().parents[1]
registry = json.loads((ROOT / 'sourcebooks/registry.local.json').read_text(encoding='utf8'))
CLASSES = 'Barbarian Bard Cleric Druid Fighter Monk Paladin Ranger Rogue Sorcerer Warlock Wizard'.split()
LEVELS = dict(zip(CLASSES, [3, 3, 1, 2, 3, 3, 3, 3, 3, 1, 1, 2]))
LEVELS['Artificer'] = 3


def key(s):
    return re.sub('[^a-z0-9]', '', unicodedata.normalize('NFKD', s).lower())


def slug(s):
    return re.sub('[^a-z0-9]+', '-', unicodedata.normalize('NFKD', s).lower()).strip('-')


def printed(book, sheet):
    if book == 'SRD 5.1':
        return sheet
    spans = [s for s in registry[book]['pageMap'] if s['pdfStart'] <= sheet <= s['pdfStart'] + s['printedEnd'] - s['printedStart']]
    if len(spans) != 1:
        raise ValueError(f'{book}: ambiguous sheet {sheet}')
    return spans[0]['printedStart'] + sheet - spans[0]['pdfStart']


docs, sources = {}, []
for book, pages in [('PHB-2014', [3]), ('XGtE', [3, 7]), ('TCoE', [3])]:
    if registry[book]['edition'] != '2014':
        raise ValueError('Only 2014-engine books are supported')
    file = ROOT / 'sourcebooks' / registry[book]['file']
    docs[book] = fitz.open(file)
    sources.append(dict(book=book, sourceHash=hashlib.sha256(file.read_bytes()).hexdigest(), evidencePages=pages,
                        method='Source bookmarks/contents and class-subclass summary table; factual inventory only'))
rows, classes = {}, {}


def add_class(name, book, page):
    row = classes.setdefault(name, dict(key=slug(name), name=name, selectionLevel=LEVELS[name], baseSources=[]))
    source = dict(book=book, page=page)
    if source not in row['baseSources']:
        row['baseSources'].append(source)


def add(name, parent, book, page, aliases=()):
    row = rows.setdefault((parent, name), dict(key=slug(name), name=name, classKey=slug(parent), aliases=[], sources=[]))
    for alias in aliases:
        if alias != name and alias not in row['aliases']:
            row['aliases'].append(alias)
    row['sources'].append(dict(book=book, page=page))


def phb_name(parent, name):
    if parent == 'Barbarian':
        return 'Path of the ' + name
    if parent == 'Bard':
        return 'College of ' + name
    if parent == 'Cleric':
        return name + ' Domain'
    if parent == 'Druid':
        return 'Circle of the ' + name
    if parent == 'Monk':
        return 'Way of ' + ('Shadow' if name == 'Shadow' else 'the ' + name)
    if parent == 'Paladin':
        return 'Oath of ' + ('the Ancients' if name == 'Ancients' else name)
    if parent == 'Warlock':
        return 'The ' + name
    if parent == 'Wizard':
        return 'School of ' + name
    return 'Arcane Trickster' if name == 'Arcane Trickser' else name


parent = None
for depth, name, sheet in docs['PHB-2014'].get_toc():
    if depth == 2 and name in CLASSES and 47 <= sheet < 122:
        parent = name
        add_class(name, 'PHB-2014', printed('PHB-2014', sheet))
    elif depth == 3 and parent and 47 <= sheet < 122:
        canonical = phb_name(parent, name)
        aliases = [name]
        if name == 'Ancients':
            aliases.append('Oath of Ancients')  # Preserve the existing import's spelling/ID.
        add(canonical, parent, 'PHB-2014', printed('PHB-2014', sheet), aliases)
    elif depth <= 1:
        parent = None

# PHB bookmarks sometimes place detailed spell-table links after the class chapter.
assert sum(any(s['book'] == 'PHB-2014' for s in r['sources']) for r in rows.values()) == 40


def contents(doc):
    result = []
    for line in doc[3].get_text().splitlines():
        match = re.match(r'^(.+?)\s*\.{2,}\s*([0-9lISOB]+)\s*$', line.strip())
        if match:
            number = match[2].translate(str.maketrans({'l': '1', 'I': '1', 'S': '5', 'O': '0', 'B': '8'}))
            result.append((match[1].strip().rstrip('.'), int(number)))
    return result


xcontents = dict((key(name), page) for name, page in contents(docs['XGtE']))
lines = [s.strip() for s in docs['XGtE'][7].get_text().splitlines() if s.strip()]
for i, name in enumerate(lines):
    if name not in CLASSES or i + 2 >= len(lines) or not re.fullmatch(r'[123](st|nd|rd)', lines[i + 2]):
        continue
    subclass = lines[i + 1].replace('O ath', 'Oath').replace('Wal ker', 'Walker')
    if int(lines[i + 2][0]) != LEVELS[name]:
        raise ValueError(f'Unexpected selection level for {name}')
    page = xcontents.get(key(subclass))
    if page is None:
        raise ValueError(f'XGtE contents location missing for {subclass}')
    add(subclass, name, 'XGtE', page)

excluded = {key(s) for s in ['Class Features', 'Artificer Infusions', 'Optional Class Features', 'Optional Class Feature',
                             'Maneuver Options', 'Battle Master Builds', 'Beast Master Companions', 'Eldritch Invocation Options']}
parent = None
for name, page in contents(docs['TCoE']):
    if name in LEVELS and 9 <= page <= 75:
        parent = name
        if name == 'Artificer':
            add_class(name, 'TCoE', page)
    elif parent and 9 <= page < 79 and key(name) not in excluded:
        add(name.replace('Swarm keeper', 'Swarmkeeper'), parent, 'TCoE', page)

# The independent SRD inventory supplies source locations; parent identity comes
# from its explicitly equivalent PHB subclass, not from provider class labels.
srd = json.loads((ROOT / 'data/research/srd-content-inventory.json').read_text(encoding='utf8'))
for e in srd['entries']:
    if e['kind'] == 'class':
        add_class(e['name'], 'SRD 5.1', e['source']['page'])
    elif e['kind'] == 'subclass':
        matches = [r for r in rows.values() if key(e['name']) in {key(r['name']), *map(key, r['aliases'])}]
        if len(matches) != 1:
            raise ValueError(f'Ambiguous SRD subclass {e["name"]}')
        r = matches[0]
        add(r['name'], next(c['name'] for c in classes.values() if c['key'] == r['classKey']), 'SRD 5.1', e['source']['page'])

counts = {book: sum(any(s['book'] == book for s in r['sources']) for r in rows.values()) for book in ['SRD 5.1', 'PHB-2014', 'XGtE', 'TCoE']}
assert counts == {'SRD 5.1': 12, 'PHB-2014': 40, 'XGtE': 31, 'TCoE': 30}, counts
assert len(classes) == 13
out = dict(schemaVersion=1, ruleset='2014', scope='SRD 5.1, PHB, Xanathar, and Tasha class/subclass inventories; not all 2014 publications',
           sources=sources, expectedBySource=counts,
           classes=sorted(classes.values(), key=lambda c: c['name']), subclasses=sorted(rows.values(), key=lambda r: (r['classKey'], r['name'])))
file = ROOT / 'data/research/class-subclass-inventory.json'
text = json.dumps(out, ensure_ascii=False, indent=2) + '\n'
if '--check' in sys.argv:
    if file.read_text(encoding='utf8') != text:
        raise ValueError('Class/subclass metadata differs from the configured source inventory')
else:
    file.write_text(text, encoding='utf8')
print(json.dumps(dict(classes=len(classes), subclasses=len(rows), sources=counts)))
