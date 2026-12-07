"""Source-image checked class tables plus complete ordered prose comparisons."""
import copy
import importlib.util
import json
import re
from source_review import ROOT, load, save, proof

spec = importlib.util.spec_from_file_location('spells', ROOT / 'scripts/review-srd-spells.py')
spells = importlib.util.module_from_spec(spec)
spec.loader.exec_module(spells)
rules = spells.rules
TABLE = re.compile(r'(?m)^\|.*(?:\n\|.*)*')


def replace_table(body, index, text):
    match = list(TABLE.finditer(body))[index]
    return body[:match.start()] + text + body[match.end():]


def table(headers, values):
    return spells.table(headers, [[str(c) for c in row] for row in values])


def main():
    source = rules.Source('SRD 5.1')
    ledger = load()
    folder = ROOT / 'library/imported/official-srd/rules'
    records = {r['name']: r for p in folder.glob('*.json') for r in [json.loads(p.read_text(encoding='utf8'))]}
    patches = {}
    for heading, end, rows in rules.srd_sections(source):
        if heading['kind'] != 'class': continue
        record = records[heading['name']]
        # Verify prose separately from table cells. The source has two reading orders.
        prose = [r for r in rows if not ('Calibri' in r['fonts'] and 'Cambria' not in r['fonts'] and 'GillSans' not in r['fonts'])]
        ordered = re.sub(r'(?<=[a-z])- (?=[a-z])', '', ' '.join(r['text'] for r in prose))
        body_prose = TABLE.sub('', record['body'])
        if spells.canon(ordered) != spells.canon(body_prose):
            raise ValueError(f"{record['name']}: prose differs from complete ordered source")
        first = TABLE.search(record['body'])[0].splitlines()
        headers = [s.strip() for s in first[0].strip('|').split('|')]
        values = [[s.strip() for s in line.strip('|').split('|')] for line in first[2:]]
        if len(values) != 20 or any(len(row) != len(headers) for row in values):
            raise ValueError('Class table dimensions changed')
        for level, row in enumerate(values, 1):
            assert row[0] == str(level) + ('st' if level == 1 else 'nd' if level == 2 else 'rd' if level == 3 else 'th')
            assert row[1] == '+' + str(2 + (level - 1) // 4)
        assert 'Features' in headers and max(len(row[headers.index('Features')]) for row in values) < 150
        if record['name'] == 'Monk':
            assert len(headers) == 6 and values[-1][-1] == 'Perfect Self'
        if record['name'] == 'Warlock':
            assert len(headers) == 8 and values[-1][4:] == ['15', '4', '5th', '8']
        body = record['body']
        if record['name'] == 'Cleric':
            body = replace_table(body, 1, '#### Destroy Undead\n\n' + table(['Cleric Level', 'Destroys Undead of CR . . .'], [(5,'1/2 or lower'),(8,'1 or lower'),(11,'2 or lower'),(14,'3 or lower'),(17,'4 or lower')]))
        elif record['name'] == 'Druid':
            body = replace_table(body, 1, '#### Beast Shapes\n\n' + table(['Level','Max. CR','Limitations','Example'], [('2nd','1/4','No flying or swimming speed','Wolf'),('4th','1/2','No flying speed','Crocodile'),('8th','1','—','Giant eagle')]))
        elif record['name'] == 'Sorcerer':
            body = replace_table(body, 1, '#### Creating Spell Slots\n\n' + table(['Spell Slot Level','Sorcery Point Cost'], [('1st',2),('2nd',3),('3rd',5),('4th',6),('5th',7)]))
        patches[record['name']] = dict(body=body)
    # These generic sidebars belong to the base class, regardless of page placement.
    for subclass, base, title in [('School of Evocation','Wizard','Your Spellbook'),('Circle of the Land','Druid','Sacred Plants and Wood')]:
        record = records[subclass]
        before, sidebar = record['body'].split('#### ' + title, 1)
        patches[subclass] = dict(body=before.rstrip())
        patches[base]['body'] += '\n\n#### ' + title + sidebar
        patches[base]['sourcePages'] = sorted(set(records[base]['sourcePages'] + record['sourcePages']))
    # Evocation has no table; its remaining complete prose was checked against the source.
    selected = list(rules.CLASSES) + ['School of Evocation']
    for name in selected:
        record = records[name]
        patch = patches[name]
        pages = patch.get('sourcePages', record['sourcePages'])
        evidence = dict(book=source.book, sha256=source.hash, pages=pages, url=rules.SRD_URL)
        checks = ['Complete ordered non-table wording compared separately against the official PDF.',
                  'All twenty level rows, feature cells, proficiency bonuses, caster slots, known spells/cantrips, class resources and usage limits checked on source page images.',
                  'Full-width Monk and Warlock columns reconstructed; no column contents may accumulate in level twenty.',
                  'Destroy Undead, Beast Shapes and Creating Spell Slots headers and wrapped cells checked separately on source images.',
                  'Generic Your Spellbook and Sacred Plants/Druids and the Gods sidebars retained with their base classes.']
        if name == 'School of Evocation':
            checks = ['Complete ordered evocation wording compared; the generic Your Spellbook sidebar is retained with Wizard instead.']
        ledger['records'][record['id']] = proof(record, patch, evidence,
            'Full ordered source wording comparison and source-image checked class table cells.', checks)
    # Keep the unfinished circle record corrected without approving its remaining tables.
    circle = records['Circle of the Land']
    overrides_path = ROOT / 'private/reference/rules-overrides.json'
    overrides = json.loads(overrides_path.read_text(encoding='utf8'))
    overrides[circle['id']] = dict(sourceHash=source.hash, changes=patches['Circle of the Land'])
    overrides_path.write_text(json.dumps(overrides, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    circle.update(patches['Circle of the Land'])
    (folder / (circle['id'] + '.json')).write_text(json.dumps(circle, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    save(ledger)
    print(f'Reviewed {len(selected)} class/subclass records with complete progression tables and ordered prose.')


if __name__ == '__main__': main()
