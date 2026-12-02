#!/usr/bin/env python3
"""Import 2014 SRD spells and optional authorized local additions for TomeForge.
Python 3.10+, standard library only. Run with --help for options.
Local files must use the 5e-bits spell JSON format (a list of records).
"""
import argparse
import json
from pathlib import Path
from urllib.request import urlopen, Request

URL = 'https://raw.githubusercontent.com/5e-bits/5e-database/main/src/2014/en/5e-SRD-Spells.json'
CLASSES = ('artificer', 'bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard')
CREDIT = ('This work includes material taken from the System Reference Document 5.1 '
          '(SRD 5.1) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. '
          'The SRD 5.1 is licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/. '
          'Data obtained from 5e-bits/5e-database; reformatted and indexed by class.')


def names(values):
    return sorted({v['name'] if isinstance(v, dict) else v for v in values or []})


def paragraphs(value):
    return [value] if isinstance(value, str) else (value or [])


def normalize(raw, default_source):
    school = raw['school']
    if isinstance(school, dict):
        school = school['name']
    level = int(raw['level'])
    if not 0 <= level <= 9:
        raise ValueError(f"Invalid spell level: {raw['name']}")
    spell = {
        'id': raw['index'], 'name': raw['name'], 'edition': '2014',
        'level': level, 'school': school,
        'casting_time': raw['casting_time'], 'range': raw['range'],
        'components': raw['components'], 'material': raw.get('material'),
        'duration': raw['duration'], 'ritual': raw.get('ritual', False),
        'concentration': raw.get('concentration', False),
        'description': paragraphs(raw.get('desc')),
        'higher_level': paragraphs(raw.get('higher_level')),
        'classes': names(raw.get('classes')), 'subclasses': names(raw.get('subclasses')),
        'source': raw.get('source', default_source), 'page': raw.get('page'),
    }
    for field in ('damage', 'heal_at_slot_level', 'dc', 'area_of_effect', 'attack_type'):
        if field in raw:
            spell[field] = raw[field]
    return spell


def render(spell):
    level = spell['level']
    school = spell['school'].lower()
    category = f'{school.capitalize()} cantrip' if level == 0 else f'{level}{ {1:"st", 2:"nd", 3:"rd"}.get(level,"th")}-level {school}'
    if spell['ritual']:
        category += ' (ritual)'
    components = ', '.join(spell['components'])
    if spell['material']:
        components += f" ({spell['material']})"
    duration = spell['duration']
    if spell['concentration'] and not duration.lower().startswith('concentration'):
        duration = 'Concentration, ' + duration
    lines = [f"#### {spell['name']}", f'*{category}*', '',
             f"**Casting Time:** {spell['casting_time']}  ",
             f"**Range:** {spell['range']}  ", f'**Components:** {components}  ',
             f'**Duration:** {duration}', '', *spell['description']]
    if spell['higher_level']:
        lines += ['', '**At Higher Levels.** ' + '\n\n'.join(spell['higher_level'])]
    source = spell['source'] + (f", p. {spell['page']}" if spell['page'] is not None else '')
    lines += ['', f"*Source: {source}*", '']
    # Separate source description paragraphs, preserving Markdown within paragraphs.
    start = lines.index(f'**Duration:** {duration}') + 2
    end = start + len(spell['description'])
    lines[start:end] = ['\n\n'.join(spell['description'])]
    return '\n'.join(lines)


def dump(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('spell-output'))
    parser.add_argument('--input', type=Path, help='Local SRD JSON instead of downloading')
    parser.add_argument('--extra', type=Path, action='append', default=[], help='Authorized local spell records; repeat as needed; matching IDs replace earlier records')
    args = parser.parse_args()
    if args.input:
        raw = json.loads(args.input.read_text(encoding='utf-8'))
    else:
        with urlopen(Request(URL, headers={'User-Agent': 'TomeForge/1.0'}), timeout=60) as response:
            raw = json.load(response)
    spells = {}
    for record in raw:
        spell = normalize(record, 'SRD 5.1')
        if spell['id'] in spells:
            raise ValueError(f"Duplicate SRD ID: {spell['id']}")
        spells[spell['id']] = spell
    for path in args.extra:
        for record in json.loads(path.read_text(encoding='utf-8')):
            if not record.get('source'):
                raise ValueError(f"Local record must identify its source: {record['name']}")
            spell = normalize(record, record['source'])
            spells[spell['id']] = spell
    if not spells:
        raise ValueError('No spells found')
    ordered = sorted(spells.values(), key=lambda s: (s['level'], s['name'].casefold(), s['id']))
    classes = sorted(set(CLASSES) | {c.lower() for s in ordered for c in s['classes']})
    index = {c: {str(level): [] for level in range(10)} for c in classes}
    subclasses = {}
    for spell in ordered:
        for c in spell['classes']:
            index[c.lower()][str(spell['level'])].append(spell['id'])
        for sub in spell['subclasses']:
            subclasses.setdefault(sub, {str(level): [] for level in range(10)})[str(spell['level'])].append(spell['id'])
    dump(args.out / 'spells.json', spells)
    dump(args.out / 'class-index.json', index)
    dump(args.out / 'subclass-index.json', subclasses)
    for c, levels in index.items():
        sections = [f'# {c.title()} Spells', '']
        count = 0
        for level, ids in levels.items():
            if not ids:
                continue
            sections += ['## Cantrips' if level == '0' else f'## Level {level} Spells', '']
            sections += [render(spells[i]) for i in ids]
            count += len(ids)
        if not count:
            sections.append('*No base-class spells in the imported data.*')
        sections += ['', '### Attribution', CREDIT, '']
        target = args.out / 'classes' / f'{c}.md'
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text('\n'.join(sections), encoding='utf-8')
        print(f'{c.title()}: {count}')
    (args.out / 'ATTRIBUTION.md').write_text(CREDIT + '\n', encoding='utf-8')
    print(f'{len(spells)} unique spells written to {args.out}')


if __name__ == '__main__':
    main()
