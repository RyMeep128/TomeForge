"""Review all 319 SRD spells against the official source, retaining exact IDs.

Ordered whole-entry comparison, every metadata field, explicit table checks,
and image-reviewed corrections. Writes hash-bound proofs, not a blanket flag.
"""
import copy
import importlib.util
import json
import re
import unicodedata
from pathlib import Path
from source_review import ROOT, load, save, proof

spec = importlib.util.spec_from_file_location('rules', ROOT / 'scripts/import-rules.py')
rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)


def canon(text):
    text = unicodedata.normalize('NFKD', text).lower()
    text = re.sub(r'at higher levels\.?', '', text)
    text = re.sub(r'(?m)^\s*[-*•]\s+', '', text)
    text = re.sub(r'(?<![a-z])[-‐‑–−]\s*(?=\d)', '−', text)
    text = re.sub(r'(?<=\d)\s*x\s*(?=\d)', '×', text)
    return re.sub('[^a-z0-9+×−]', '', text)


def table(headers, rows):
    return '\n'.join('| ' + ' | '.join(row) + ' |' for row in [headers, ['---'] * len(headers), *rows])


def without_tables(text):
    return '\n'.join(line for line in text.splitlines() if not line.startswith(('|', '#')))


def reviewed_tables(name, original):
    """Cells transcribed and checked against the official page images."""
    text = re.sub(r'\bDM\b', 'GM', original)
    if name == 'Animate Objects':
        return text
    if name == 'Control Weather':
        precipitation = table(['Stage', 'Condition'], [
            ['1', 'Clear'], ['2', 'Light clouds'], ['3', 'Overcast or ground fog'],
            ['4', 'Rain, hail, or snow'], ['5', 'Torrential rain, driving hail, or blizzard']])
        temperature = table(['Stage', 'Condition'], [[str(i + 1), name] for i, name in enumerate(
            ['Unbearable heat', 'Hot', 'Warm', 'Cool', 'Cold', 'Arctic cold'])])
        wind = table(['Stage', 'Condition'], [[str(i + 1), name] for i, name in enumerate(
            ['Calm', 'Moderate wind', 'Strong wind', 'Gale', 'Storm'])])
        return text.replace('1d4 x 10', '1d4 × 10') + '\n\n#### Precipitation\n\n' + precipitation + '\n\n#### Temperature\n\n' + temperature + '\n\n#### Wind\n\n' + wind
    if name == 'Creation':
        cells = table(['Material', 'Duration'], [['Vegetable matter', '1 day'], ['Stone or crystal', '12 hours'],
            ['Precious metals', '1 hour'], ['Gems', '10 minutes'], ['Adamantine or mithral', '1 minute']])
        before = text.split('**Vegetable matter**')[0].rstrip() + '.'
        after = 'Using any material' + text.split('Using any material', 1)[1]
        return before + '\n\n' + cells + '\n\n' + after
    if name == 'Reincarnate':
        cells = table(['d100', 'Race'], [
            ['01-04', 'Dragonborn'], ['05-13', 'Dwarf, hill'], ['14-21', 'Dwarf, mountain'],
            ['22-25', 'Elf, dark'], ['26-34', 'Elf, high'], ['35-42', 'Elf, wood'],
            ['43-46', 'Gnome, forest'], ['47-52', 'Gnome, rock'], ['53-56', 'Half-elf'],
            ['57-60', 'Half-orc'], ['61-68', 'Halfling, lightfoot'], ['69-76', 'Halfling, stout'],
            ['77-96', 'Human'], ['97-00', 'Tiefling']])
        before = text.split('**01-04**')[0].strip().replace('d 100', 'd100')
        after = 'The reincarnated creature' + text.split('The reincarnated creature', 1)[1]
        return before + '\n\n' + cells + '\n\n' + after
    if name == 'Teleport':
        cells = table(['Familiarity', 'Mishap', 'Similar Area', 'Off Target', 'On Target'], [
            ['Permanent circle', '—', '—', '—', '01-100'], ['Associated object', '—', '—', '—', '01-100'],
            ['Very familiar', '01-05', '06-13', '14-24', '25-100'],
            ['Seen casually', '01-33', '34-43', '44-53', '54-100'],
            ['Viewed once', '01-43', '44-53', '54-73', '74-100'],
            ['Description', '01-43', '44-53', '54-73', '74-100'],
            ['False destination', '01-50', '51-100', '—', '—']])
        marker = 'The GM rolls d100 and consults the table.'
        if marker not in text:
            raise ValueError('Teleport introduction changed')
        return text.replace(marker, marker + '\n\n' + cells, 1)
    raise ValueError(name)


def main():
    source = rules.Source('SRD 5.1')
    ledger = load()
    records = {}
    for file in (ROOT / 'library/imported/open5e/spells').glob('*.json'):
        record = json.loads(file.read_text(encoding='utf8'))
        prior = ledger['records'].get(record['id'])
        if prior:
            for k, value in prior['previous'].items():
                if value is None:
                    record.pop(k, None)
                else:
                    record[k] = value
            record.pop('reviewStatus', None)
            record.pop('reviewEvidence', None)
        records[rules.key(record['name'])] = record
    anchors = [r for n in range(114, 195) for r in source.page(n)
               if 'GillSans' in r['fonts'] and 11.8 < r['size'] < 12.2 and rules.key(r['text']) in records]
    anchors.sort(key=lambda r: (r['page'], r['col'], r['y']))
    if len(anchors) != 319:
        raise ValueError('Expected exactly 319 independently located spell headings')
    changes = []
    for i, anchor in enumerate(anchors):
        original = records[rules.key(anchor['text'])]
        start = (anchor['page'], anchor['col'], anchor['y'])
        end = (anchors[i + 1]['page'], anchors[i + 1]['col'], anchors[i + 1]['y']) if i + 1 < len(anchors) else (195, 0, 0)
        source_rows = source.span(start, end)[1:]
        expected = rules.spell_record(rules.record(source, original['name'], 'spell', start, end, source_rows), source_rows, set(original['classes']))
        if expected is None:
            raise ValueError(f"Could not independently parse {original['name']}")
        checks = ['Every casting field compared to the official entry; formatting-only punctuation/case ignored.',
                  'Full description and scaling compared in source order, not a word-presence count.']
        # The official PDF contains these two printing mistakes. The supplied
        # PHB p.212 image was checked before restoring the intended wording.
        if original['name'] == 'Animal Friendship':
            expected['higherLevel'] = expected['higherLevel'].replace('additional beast t level above 1st', 'additional beast for each slot level above 1st')
            checks.append('SRD p.115 truncated upcasting phrase resolved against the supplied PHB p.212 image.')
        if original['name'] == 'Animal Messenger':
            expected['higherLevel'] = expected['higherLevel'].replace('3nd level', '3rd level')
            checks.append('SRD p.115 ordinal printing error checked against PHB p.212: 3rd level.')
        patch = {}
        for field in ['level', 'school', 'castingTime', 'range', 'duration', 'concentration', 'ritual', 'description', 'higherLevel']:
            before, after = original[field], expected[field]
            if canon(before) != canon(after) if isinstance(before, str) else before != after:
                patch[field] = after
        for flag in ['verbal', 'somatic', 'material']:
            if original['components'][flag] != expected['components'][flag]:
                patch['components'] = expected['components']
        if canon(original['components']['description']) != canon(expected['components']['description']):
            patch['components'] = expected['components']
        special = original['name'] in ['Animate Objects', 'Control Weather', 'Creation', 'Reincarnate', 'Teleport']
        if special:
            fixed = reviewed_tables(original['name'], original['description'])
            prose_rows = [r for r in source_rows if not ('Calibri' in r['fonts'] and 'Cambria' not in r['fonts'])]
            prose = rules.spell_record(rules.record(source, original['name'], 'spell', start, end, prose_rows), prose_rows, set(original['classes']))
            if canon(without_tables(fixed)) != canon(prose['description']):
                raise ValueError(f"Non-table prose mismatch requires review: {original['name']}")
            patch['description'] = fixed
            checks.append('Every table header, row, outcome range, and cell checked against the official page image.')
        if original['level'] == 0 and original['higherLevel']:
            patch['description'] = expected['description']
            patch['higherLevel'] = ''
            checks.append('Cantrip scaling retained in the description, rather than mislabeled slot upcasting.')
        pages = sorted({r['page'] for r in source_rows})
        patch['source'] = dict(book='SRD 5.1', page=anchor['page'])
        patch['sourcePages'] = pages
        evidence = dict(book='SRD 5.1', sha256=source.hash, pages=pages, url=rules.SRD_URL)
        ledger['records'][original['id']] = proof(original, patch, evidence,
            'Full official digital-source comparison; source images inspected for discrepancies and tables.', checks)
        changes.append(dict(id=original['id'], name=original['name'], fields=[k for k in patch if k not in ['source', 'sourcePages']], pages=pages))
    save(ledger)
    dest = ROOT / 'data/research/srd-spell-review.json'
    dest.write_text(json.dumps(dict(sourceHash=source.hash, compared=319, entries=changes), ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f'Reviewed 319 spell entries; {sum(bool(e["fields"]) for e in changes)} have source corrections.')


if __name__ == '__main__':
    main()
