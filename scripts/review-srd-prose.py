"""Verify complete ordered wording of SRD entries without non-linear tables.
Entries containing tables remain pending for cell/layout review.
"""
import importlib.util
import json
import re
from source_review import ROOT, load, save, proof

spec = importlib.util.spec_from_file_location('spells', ROOT / 'scripts/review-srd-spells.py')
spells = importlib.util.module_from_spec(spec)
spec.loader.exec_module(spells)


def main():
    source = spells.rules.Source('SRD 5.1')
    ledger = load()
    reviewed, pending = [], []
    for heading, end, rows in spells.rules.srd_sections(source):
        ident = f"{spells.rules.slug(heading.get('idName', heading['name']))}-{heading['kind']}-srd51-2014"
        file = ROOT / 'library/imported/official-srd/rules' / (ident + '.json')
        record = json.loads(file.read_text(encoding='utf8'))
        if ident in ledger['records']:
            reviewed.append(ident)
            continue
        has_tables = any(line.startswith('|') for line in record['body'].splitlines())
        if has_tables:
            pending.append(dict(id=ident, reason='Table cells and associated sidebars require separate verification.'))
            continue
        ordered = re.sub(r'(?<=[a-z])- (?=[a-z])', '', ' '.join(row['text'] for row in rows))
        if spells.canon(ordered) != spells.canon(record['body']):
            raise ValueError(f'{ident}: ordered source wording differs; refusing review')
        if record['name'] != heading['name']:
            raise ValueError(f'{ident}: incomplete source heading')
        evidence = dict(book='SRD 5.1', sha256=source.hash, pages=record['sourcePages'], url=spells.rules.SRD_URL)
        if ident not in ledger['records']:
            ledger['records'][ident] = proof(record, {}, evidence,
                'Complete ordered digital source comparison for an entry without non-linear tables.',
                ['Full source heading and exact section boundaries checked.',
                 'Complete ordered wording, numbers, dice, and arithmetic signs match the official source.',
                 'No table cells are inferred or excluded from this entry.'])
        reviewed.append(ident)
    save(ledger)
    report = dict(reviewed=reviewed, pending=pending)
    (ROOT / 'private/reference/source-review/srd-prose-review.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(f'Reviewed {len(reviewed)} prose entries; {len(pending)} remain pending table/sidebox review.')


if __name__ == '__main__':
    main()
