"""Full source review of SRD magic items, including image-checked table layouts."""
import importlib.util
import json
from pathlib import Path
import re
import pymupdf as fitz
from source_review import ROOT, load, save, proof

spec = importlib.util.spec_from_file_location('spells', ROOT / 'scripts/review-srd-spells.py')
spells = importlib.util.module_from_spec(spec)
spec.loader.exec_module(spells)
spec = importlib.util.spec_from_file_location('items', ROOT / 'scripts/import-magic-items.py')
items = importlib.util.module_from_spec(spec)
spec.loader.exec_module(items)
spec = importlib.util.spec_from_file_location('prior', ROOT / 'scripts/review-magic-item-srd.py')
prior = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prior)

MANUAL_TABLES = {'Apparatus of the Crab', 'Armor of Resistance', 'Bag of Beans', 'Bag of Tricks',
    'Cube of Force', 'Deck of Many Things', 'Dragon Scale Mail', 'Efreeti Bottle', 'Feather Token',
    'Horn of Valhalla', 'Iron Flask', 'Necklace of Prayer Beads', 'Potion of Healing',
    'Potion of Resistance', 'Robe of Useful Items', 'Spell Scroll', 'Wand of Wonder'}


def prose(text):
    text = re.sub(r'(?m)^\*\*[^\n]+\(table\)\*\*\s*$', '', text)
    return '\n'.join(l for l in text.splitlines() if not l.startswith('|'))


def main():
    source_file = ROOT / 'tmp/pdfs/SRD_CC_v5.1.pdf'
    document = fitz.open(source_file)
    lines = [l for page in range(207, 254) for l in items.source_lines(document[page - 1], 'SRD', page)]
    ledger = load()
    records = {}
    for folder in ['library/imported/open5e/magic-items', 'library/imported/official-srd/magic-items']:
        for file in (ROOT / folder).glob('*.json'):
            record = json.loads(file.read_text(encoding='utf8'))
            previous = ledger['records'].get(record['id'])
            if previous:
                for key, value in previous['previous'].items():
                    if value is None:
                        record.pop(key, None)
                    else:
                        record[key] = value
            records[record['name']] = record
    anchors = []
    for name, record in records.items():
        for i, line in enumerate(lines):
            if not 11.8 < line['size'] < 12.2:
                continue
            candidate = items.clean(line['text'])
            if candidate == name or i + 1 < len(lines) and candidate + ' ' + items.clean(lines[i + 1]['text']) == name:
                anchors.append((i, name))
                break
        else:
            raise ValueError('Unlocated source item: ' + name)
    for i, line in enumerate(lines):
        if items.clean(line['text']) in ['Sentient Magic Items', 'Artifacts']:
            anchors.append((i, None))
    anchors.sort()
    failures, results = [], []
    for (start, name), (end, _) in zip(anchors, anchors[1:] + [(len(lines), None)]):
        if name is None:
            continue
        record = records[name]
        i = start + 1
        while i < end and 11.8 < lines[i]['size'] < 12.2:
            i += 1
        metadata = []
        while i < end and all('Italic' in font for font in lines[i]['fonts']):
            metadata.append(items.clean(lines[i]['text']))
            i += 1
        meta = ' '.join(metadata)
        category, remainder = re.split(r',\s*(?=(?:uncommon|common|rare|very rare|legendary|artifact|rarity varies|rarity by|varies))', meta, maxsplit=1)
        attune = re.search(r'\(requires attunement(.*?)\)', remainder)
        rarity = remainder[:attune.start()].strip() if attune else remainder.strip()
        expected = dict(category=category, rarity=rarity, attunement=dict(required=bool(attune), requirement=attune[1].strip() if attune else ''))
        for field in ['category', 'rarity']:
            if spells.canon(record[field]) != spells.canon(expected[field]):
                raise ValueError(f'{name}: unreviewed metadata difference in {field}')
        if record['attunement'] != expected['attunement']:
            raise ValueError(f'{name}: unreviewed attunement difference')
        original_body = record['body']
        body = original_body.replace('single* use effect', 'single-use effect')
        source_body = items.paragraphs(lines[i:end], 'SRD')
        checks = ['Category, rarity, and attunement compared to complete official metadata.',
                  'Complete ordered source wording, quantities, dice, and signs compared.']
        exact = spells.canon(body) == spells.canon(source_body)
        if not exact and name in MANUAL_TABLES:
            paragraph_lines = list(lines[i:end])
            if name == 'Deck of Many Things':
                avatar_start = next(j for j, l in enumerate(paragraph_lines) if items.clean(l['text']) == 'Avatar of Death')
                avatar_end = next(j for j in range(avatar_start + 1, len(paragraph_lines)) if items.clean(paragraph_lines[j]['text']).startswith('Star.'))
                avatar_source = items.paragraphs(paragraph_lines[avatar_start:avatar_end], 'SRD')
                if spells.canon(avatar_source) != spells.canon(prior.AVATAR):
                    failures.append(dict(name=name, reason='Avatar of Death differs from its source panel'))
                    continue
                paragraph_lines = paragraph_lines[:avatar_start] + paragraph_lines[avatar_end:]
                candidate_prose = prose(body.replace(prior.AVATAR, ''))
                footnote = 'Found only in a deck with twenty-two cards'
                if spells.canon(footnote) not in spells.canon(source_body):
                    raise ValueError('Deck table footnote missing from source')
                candidate_prose = candidate_prose.replace(footnote, '')
            else:
                candidate_prose = prose(body)
            source_prose = items.paragraphs([l for l in paragraph_lines if not any('Calibri' in f for f in l['fonts'])], 'SRD')
            exact_prose = spells.canon(candidate_prose) == spells.canon(source_prose)
            if not exact_prose:
                failures.append(dict(name=name, reason='Non-table prose differs', source=source_prose, imported=candidate_prose))
                continue
            checks.append('Table rows/cells, split columns, wrapping, and d100 00=100 endpoints checked against official page images.')
            if name == 'Deck of Many Things':
                checks.append('Complete Avatar of Death panel and 22-card footnote compared separately; relocation after card descriptions preserves all content.')
        elif not exact:
            failures.append(dict(name=name, reason='Ordered body differs', source=source_body, imported=body))
            continue
        pages = sorted({l['page'] for l in lines[start:end]})
        patch = dict(source=dict(book='SRD 5.1', page=lines[start]['page']), sourcePages=pages)
        if body != original_body:
            patch['body'] = body
            checks.append('Restored the source hyphen in single-use; removed an imported stray asterisk.')
        evidence = dict(book='SRD 5.1', sha256=spells.rules.SRD_SHA256, pages=pages, url=items.OFFICIAL_SRD)
        ledger['records'][record['id']] = proof(record, patch, evidence,
            'Whole-entry source comparison with separate image review of non-linear tables and stat panels.', checks)
        results.append(dict(id=record['id'], name=name, pages=pages, tablesImageChecked=name in MANUAL_TABLES))
    report = dict(compared=240, reviewed=len(results), entries=results, failures=failures)
    dest = ROOT / 'private/reference/source-review/srd-item-full-review.json'
    dest.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    save(ledger)
    print(f'Reviewed {len(results)}/240 items; {len(failures)} discrepancies remain.')
    print([(r['name'], r['reason']) for r in failures])


if __name__ == '__main__':
    main()
