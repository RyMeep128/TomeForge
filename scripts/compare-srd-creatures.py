"""Independently reconstruct official SRD stat blocks for field-by-field review."""
import copy
from fractions import Fraction
import importlib.util
import json
import re
from source_review import ROOT

spec = importlib.util.spec_from_file_location('spells', ROOT / 'scripts/review-srd-spells.py')
spells = importlib.util.module_from_spec(spec)
spec.loader.exec_module(spells)
rules = spells.rules
LABELS = ['Armor Class', 'Hit Points', 'Speed', 'Saving Throws', 'Skills', 'Damage Vulnerabilities',
          'Damage Resistances', 'Damage Immunities', 'Condition Immunities', 'Senses', 'Languages', 'Challenge']
ABILITY_NAMES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma']
ABBREVIATIONS = dict(zip(['Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'], [n.title() for n in ABILITY_NAMES]))
SECTIONS = {'Actions': 'ACTION', 'Reactions': 'REACTION', 'Legendary Actions': 'LEGENDARY_ACTION', 'Bonus Actions': 'BONUS_ACTION'}
LABEL_ALIASES = {'Damage Resistance': 'Damage Resistances', 'Damage Immunity': 'Damage Immunities',
                 'Damage Vulnerability': 'Damage Vulnerabilities', 'Condition Immunity': 'Condition Immunities'}


def joined(rows):
    text = ' '.join(r['text'] for r in rows)
    text = re.sub(r'(?<=[a-z])[-‐‑] (?=[a-z])', '', text)
    return text.replace('−', '-').replace('–', '-')


def modifiers(text, abbreviations=False):
    values = {}
    for name, value in re.findall(r'([A-Za-z ]+?)\s*([+−-]\s*\d+)(?=,|$|\s*\()', text):
        name = name.strip()
        values[ABBREVIATIONS.get(name, name) if abbreviations else name] = int(value.replace('−', '-').replace(' ', ''))
    return values


def parse(record, rows):
    candidate = copy.deepcopy(record)
    first_ac = next(i for i, row in enumerate(rows) if row['text'].startswith('Armor Class '))
    first = re.sub(r'-{2,}', '-', joined(rows[:first_ac]))
    candidate['typeLine'] = first
    size_type, alignment = first.rsplit(',', 1)
    candidate['alignment'] = alignment.strip()
    candidate['size'] = size_type.split()[0]
    type_text = size_type.partition(' ')[2]
    candidate['swarm'] = 'swarm of' in type_text
    if not candidate['swarm']:
        candidate['type'] = type_text[:1].upper() + type_text[1:]
    labels, active, stat_rows = {}, None, []
    challenge_index = None
    for i, row in enumerate(rows[1:], 1):
        text = row['text']
        label = next((label for label in LABELS if text.startswith(label + ' ')), None)
        actual_label = label
        if not label:
            actual_label = next((alias for alias in LABEL_ALIASES if text.startswith(alias + ' ')), None)
            label = LABEL_ALIASES.get(actual_label)
        if label:
            active = label
            labels[label] = text[len(actual_label):].strip()
            if label == 'Challenge':
                challenge_index = i
                break
        elif rules.key(text) == 'strdexconintwischa':
            active = 'abilities'
        elif active == 'abilities':
            stat_rows.append(row)
        elif active:
            labels[active] += ' ' + text
    if challenge_index is None:
        raise ValueError('Missing challenge line')
    ac = re.fullmatch(r'(\d+)(?:\s*\((.*)\))?', labels['Armor Class'])
    if not ac:
        candidate['armorClass'] = int(re.match(r'\d+', labels['Armor Class'])[0])
        candidate['armorClassText'] = labels['Armor Class']
    else:
        candidate['armorClass'] = int(ac[1])
        candidate['armorDetail'] = ac[2] or ''
    hp = re.fullmatch(r'(\d+)\s*\(([^)]+)\)', labels['Hit Points'])
    if not hp:
        raise ValueError('Unparsed hit points: ' + labels['Hit Points'])
    candidate['hitPoints'], candidate['hitDice'] = int(hp[1]), hp[2].replace(' ', '')
    speed = {}
    primary_speed = re.sub(r'\([^)]*\)', '', labels['Speed'])
    if re.search(r'\((?!hover\))', labels['Speed']):
        candidate['speedText'] = labels['Speed']
    for mode, value in re.findall(r'(?:\b(burrow|climb|fly|swim)\s+)?(\d+)\s*ft\.', primary_speed):
        speed[mode or 'walk'] = int(value)
    candidate['speed'] = speed
    candidate['hover'] = 'hover' in labels['Speed']
    ability_pairs = re.findall(r'(\d+)\s*\(([+−-]?\d+)\)', joined(stat_rows))
    if len(ability_pairs) != 6:
        raise ValueError('Unparsed ability scores: ' + joined(stat_rows))
    candidate['abilities'] = {name: int(pair[0]) for name, pair in zip(ABILITY_NAMES, ability_pairs)}
    for score, modifier in ability_pairs:
        if (int(score) - 10) // 2 != int(modifier.replace('−', '-')):
            raise ValueError('Printed ability modifier requires image review')
    candidate['saves'] = modifiers(labels.get('Saving Throws', ''), True)
    candidate['skills'] = modifiers(labels.get('Skills', ''))
    if '(' in labels.get('Skills', ''):
        candidate['skillsText'] = labels['Skills']
    candidate['defenses'] = [dict(label=label, text=labels[label]) for label in LABELS if label.startswith(('Damage ', 'Condition ')) and label in labels]
    candidate['senses'] = labels.get('Senses', '')
    candidate['languages'] = labels.get('Languages', '—')
    cr = re.fullmatch(r'([0-9/]+)\s*\(([0-9,]+)\s*XP\)', labels['Challenge'])
    if not cr:
        raise ValueError('Unparsed challenge: ' + labels['Challenge'])
    candidate['cr'] = float(Fraction(cr[1]))
    candidate['experiencePoints'] = int(cr[2].replace(',', ''))
    traits, actions, current, section, intro, lore = [], [], None, 'TRAIT', [], []
    def finish():
        nonlocal current
        if current:
            current['description'] = joined(current.pop('rows')).strip()
            if current.pop('kind') == 'trait':
                traits.append(current)
            else:
                previous = next((a for a in record['actions'] if a['section'] == current['section'] and rules.key(a['name'].split('(')[0]) == rules.key(current['name'].split('(')[0])), None)
                current['attacks'] = copy.deepcopy(previous['attacks']) if previous else []
                attack = re.search(r'(?:Melee|Ranged|Melee or Ranged) (Weapon|Spell) Attack: ([+-]\d+) to hit', current['description'])
                if attack:
                    if not current['attacks']:
                        current['attacks'] = [{}]
                    for parsed_attack in current['attacks']:
                        parsed_attack['to_hit_mod'] = int(attack[2])
                        parsed_attack['attack_type'] = attack[1].upper()
                        reach = re.search(r'reach (\d+) ft', current['description'])
                        distance = re.search(r'range (\d+)(?:/(\d+))? (?:ft|feet)', current['description'])
                        parsed_attack['reach'] = int(reach[1]) if reach else None
                        parsed_attack['range'] = int(distance[1]) if distance else None
                        parsed_attack['long_range'] = int(distance[2]) if distance and distance[2] else None
                        damage = re.search(r'Hit: \d+ \((\d+)d(\d+)(?: ([+-]) (\d+))?\) (\w+) damage', current['description'])
                        if damage:
                            parsed_attack.update(damage_die_count=int(damage[1]), damage_die_type='D' + damage[2],
                                damage_bonus=int((damage[3] or '+') + (damage[4] or '0')), damage_type=damage[5])
                else:
                    current['attacks'] = []
                actions.append(current)
            current = None
    for row in rows[challenge_index + 1:]:
        text = row['text']
        if 'Cambria' in row['fonts'] and 'Calibri' not in row['fonts']:
            finish()
            lore.append(row)
            continue
        if text in SECTIONS:
            finish()
            section = SECTIONS[text]
            continue
        root_x = row['x'] - row['col'] * 271.2
        known = {rules.key(feature['name'].split('(')[0]) for feature in record['traits'] + record['actions']}
        prefix = rules.key(text.split('.')[0].split('(')[0])
        heading = root_x < 62 and '.' in text and ':' not in text.split('.')[0] and row['parts'][0].get('leadBold') and ('Calibri-BoldItalic' in row['fonts'] or prefix in known)
        if heading:
            finish()
            title, body = text.split('.', 1)
            current = dict(kind='trait' if section == 'TRAIT' else 'action', name=title,
                           rows=[dict(row, text=body.strip())])
            if section != 'TRAIT':
                current.update(section=section, order=sum(a['section'] == section for a in actions))
                cost = re.search(r'\s*\(Costs (\d+) Actions\)$', title)
                if cost:
                    current['name'] = title[:cost.start()]
                    current['cost'] = int(cost[1])
        elif current:
            current['rows'].append(row)
        elif section == 'LEGENDARY_ACTION':
            intro.append(row)
        elif text.strip():
            raise ValueError('Unassigned source body: ' + text)
    finish()
    candidate['traits'], candidate['actions'] = traits, actions
    candidate['description'] = joined(lore)
    candidate['legendaryDescription'] = joined(intro)
    return candidate


def main():
    source = rules.Source('SRD 5.1')
    records = [json.loads(p.read_text(encoding='utf8')) for p in (ROOT / 'library/imported/open5e/creatures').glob('*.json')]
    by_name = {rules.key(r['name']): r for r in records}
    all_rows = [r for p in list(range(261, 358)) + list(range(366, 404)) for r in source.page(p)]
    anchors, boundaries = [], [(358, 0, 0)]
    for row in all_rows:
        pos = row['page'], row['col'], row['y']
        alias = rules.ALIASES.get(row['text'], row['text'])
        if 'Calibri-Bold' in row['fonts'] and 11.8 < row['size'] < 12.2 and rules.key(alias) in by_name:
            anchors.append((pos, by_name[rules.key(alias)]))
            boundaries.append(pos)
        elif ('GillSans' in row['fonts'] and row['size'] >= 13 or row['text'].startswith('Variant:')
              or row['fonts'] == 'Calibri-Bold' and 11.8 < row['size'] < 12.2):
            boundaries.append(pos)
    anchors.sort(key=lambda v: v[0])
    boundaries.sort()
    results, failures = [], []
    for start, record in anchors:
        end = next((pos for pos in boundaries if pos > start), (403, 2, 0))
        body = source.span(start, end)[1:]
        try:
            candidate = parse(record, body)
            pages = sorted({r['page'] for r in body})
            candidate['source'] = dict(book='SRD 5.1', page=start[0])
            candidate['sourcePages'] = pages
            fields = [key for key in candidate if key not in ['source', 'sourcePages', 'typeLine', 'experiencePoints'] and candidate[key] != record.get(key)]
            results.append(dict(id=record['id'], name=record['name'], pages=pages, candidate=candidate, changedFields=fields))
        except ValueError as error:
            failures.append(dict(id=record['id'], name=record['name'], page=start[0], reason=str(error)))
    destination = ROOT / 'private/reference/source-review/srd-creature-comparison.json'
    destination.write_text(json.dumps(dict(parsed=len(results), failures=failures, entries=results), ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(f'Located {len(anchors)} stat blocks; parsed {len(results)}; {len(failures)} require structural review.')
    print(failures[:15])


if __name__ == '__main__':
    main()
