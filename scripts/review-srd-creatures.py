"""Review complete digital SRD stat blocks and image-checked derived variants."""
import copy
import importlib.util
import json
from source_review import ROOT, load, save, proof

spec = importlib.util.spec_from_file_location('comparison', ROOT / 'scripts/compare-srd-creatures.py')
comparison = importlib.util.module_from_spec(spec)
spec.loader.exec_module(comparison)


def main():
    comparison.main()
    report = json.loads((ROOT / 'private/reference/source-review/srd-creature-comparison.json').read_text(encoding='utf8'))
    if report['failures'] or report['parsed'] != 317:
        raise ValueError('Incomplete stat block parsing; refusing review')
    ledger = load()
    folder = ROOT / 'library/imported/open5e/creatures'
    records = {r['id']: r for p in folder.glob('*.json') for r in [json.loads(p.read_text(encoding='utf8'))]}
    candidates = {e['id']: e['candidate'] for e in report['entries']}
    checks = ['Every source stat block located independently by printed heading and column order.',
              'All ability scores and printed modifiers, AC, HP/dice, movement, saves, skills, defenses, senses, languages, CR and XP compared.',
              'Complete feature wording and usage limits retained in source order with separate action, reaction, and legendary-action sections.',
              'Printed discrepancies checked on source images: bear attacks, dragon movement, Solar death threshold, devil CR/immunities, swarm skills, NPC HP/skills, Kraken attacks, Purple Worm attacks, Assassin damage and Harpy/Werewolf wording.',
              'Structured attack hit bonuses, reach, ranges, and primary damage synchronized with source text.']
    for ident, candidate in candidates.items():
        if candidate['name'] in ['Ancient White Dragon', 'Adult White Dragon', 'Young White Dragon']:
            for feature in candidate['traits']:
                feature['description'] = feature['description'].replace('extra moment.', 'extra movement.')
    # Variants explicitly modify a complete base stat block, retaining inherited traits.
    base_rat = candidates['giant-rat-srd51-2014']
    rat = copy.deepcopy(base_rat)
    for field in ['id', 'name', 'provenance']:
        rat[field] = records['giant-rat-diseased-srd51-2014'][field]
    rat['actions'][0]['description'] = records[rat['id']]['actions'][0]['description']
    candidates[rat['id']] = rat
    base_insects = candidates['swarm-of-insects-srd51-2014']
    for variant in ['beetles', 'centipedes', 'spiders', 'wasps']:
        ident = f'swarm-of-{variant}-srd51-2014'
        candidate = copy.deepcopy(base_insects)
        for field in ['id', 'name', 'provenance']:
            candidate[field] = records[ident][field]
        candidate['sourcePages'] = [389, 390, 391]
        if variant == 'beetles':
            candidate['speed']['burrow'] = 5
        elif variant == 'centipedes':
            candidate['actions'][0]['description'] += ' A creature reduced to 0 hit points by a swarm of centipedes is stable but poisoned for 1 hour, even after regaining hit points, and paralyzed while poisoned in this way.'
        elif variant == 'spiders':
            candidate['traits'] += [
                dict(name='Spider Climb', description='The swarm can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.'),
                dict(name='Web Sense', description='While in contact with a web, the swarm knows the exact location of any other creature in contact with the same web.'),
                dict(name='Web Walker', description='The swarm ignores movement restrictions caused by webbing.')]
        else:
            candidate['speed'] = dict(walk=5, fly=30)
        candidates[ident] = candidate
    for ident, candidate in candidates.items():
        record = records[ident]
        if record['name'] in ['Ancient White Dragon', 'Adult White Dragon', 'Young White Dragon']:
            extra = ['Retained unambiguous movement wording for the printed source typo "extra moment" in Ice Walk.']
        elif ident == 'giant-rat-diseased-srd51-2014' or ident.startswith('swarm-of-') and ident not in {e['id'] for e in report['entries']}:
            extra = ['Variant box checked on source image (p.378 or p.391); inherited base traits and statistics retained.']
        else:
            extra = []
        patch = {k: v for k, v in candidate.items() if k not in ['id', 'kind', 'edition', 'reviewStatus', 'reviewEvidence'] and (v != record.get(k) or k not in record)}
        evidence = dict(book='SRD 5.1', sha256=comparison.rules.SRD_SHA256, pages=candidate['sourcePages'], url='https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf')
        if ident in ledger['records']:
            # Keep the original import fingerprint on repeat runs.
            previous = ledger['records'][ident]
            if record.get('reviewStatus') == 'reviewed':
                for key, value in previous['previous'].items():
                    if value is None: record.pop(key, None)
                    else: record[key] = value
                patch = {k: v for k, v in candidate.items() if k not in ['id', 'kind', 'edition', 'reviewStatus', 'reviewEvidence'] and (v != record.get(k) or k not in record)}
        ledger['records'][ident] = proof(record, patch, evidence,
            'Complete field-by-field and ordered digital source comparison; source-image review of substantive differences and variants.', checks + extra)
    save(ledger)
    print(f'Reviewed {len(candidates)}/322 creatures with source-bound evidence.')


if __name__ == '__main__':
    main()
