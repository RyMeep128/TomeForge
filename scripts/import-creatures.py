#!/usr/bin/env python3
"""TomeForge 2014 SRD creature importer; Python 3.10+, no dependencies.
Local input/extra files use 5e-bits monster JSON format (list of records).
Indexes identify candidate forms, not permission to use them in a game.
"""
import argparse
import json
from fractions import Fraction
from pathlib import Path
from urllib.request import urlopen, Request

URL = 'https://raw.githubusercontent.com/5e-bits/5e-database/main/src/2014/en/5e-SRD-Monsters.json'
CREDIT = ('This work includes material taken from the System Reference Document 5.1 '
          '(SRD 5.1) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. '
          'The SRD 5.1 is licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/. '
          'Data obtained from 5e-bits/5e-database; reformatted and indexed.')
STATS = ('strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma')
NAMED = {
    'find-familiar': ('bat','cat','crab','frog','hawk','lizard','octopus','owl','poisonous-snake','quipper','rat','raven','sea-horse','spider','weasel'),
    'find-steed': ('warhorse','pony','camel','elk','mastiff'),
    'moon-elemental-wild-shape': ('air-elemental','earth-elemental','fire-elemental','water-elemental'),
    'pact-of-the-chain-extra': ('imp','pseudodragon','quasit','sprite'),
}
# Base-slot candidates. Some spells have multiple quantity/CR choices;
# terrain, material, DM choice, and upcasting restrictions are not encoded.
FILTERS = {
    'conjure-animals': ('beast', (2, 1, '1/2', '1/4')),
    'conjure-woodland-beings': ('fey', (2, 1, '1/2', '1/4')),
    'conjure-minor-elementals': ('elemental', (2, 1, '1/2', '1/4')),
    'conjure-elemental': ('elemental', (5,)),
    'conjure-celestial': ('celestial', (4,)),
    'conjure-fey-beast-form': ('beast', (6,)),
    'conjure-fey': ('fey', (6,)),
    'animate-dead': (None, ()),
}

def cr(c):
    return Fraction(str(c['challenge_rating']))


def normalize(raw, source):
    # Preserve all structured source fields including nested action mechanics.
    c = dict(raw)
    c['id'] = c['index']
    c['edition'] = '2014'
    c['source'] = c.get('source', source)
    c['page'] = c.get('page')
    c['type'] = c['type'].lower()
    if cr(c) < 0 or not isinstance(c.get('speed'), dict):
        raise ValueError(f"Invalid CR or speed: {c['name']}")
    return c


def has_speed(c, movement):
    value = str(c['speed'].get(movement, '0')).strip()
    return value not in ('', '0', '0 ft.', '0 ft', 'None')


def wild_level(c, moon=False):
    if c['type'] != 'beast':
        return None
    for level in range(2, 21):
        limit = (max(1, level // 3) if moon else
                 Fraction(1, 4) if level < 4 else Fraction(1, 2) if level < 8 else 1)
        if cr(c) > limit or (level < 4 and has_speed(c, 'swim')) or (level < 8 and has_speed(c, 'fly')):
            continue
        return level
    return None


def by_cr(c):
    return cr(c), c['name'].casefold(), c['id']


def label(v):
    if isinstance(v, dict):
        return v.get('name', v.get('index', str(v)))
    return str(v)


def armor(c):
    value = c.get('armor_class', 'Unknown')
    if not isinstance(value, list):
        return str(value)
    result = []
    for a in value:
        if not isinstance(a, dict):
            result.append(str(a)); continue
        detail = ', '.join(label(x) for x in (a.get('armor') or []))
        detail = detail or a.get('type', '').replace('_',' ')
        result.append(str(a.get('value', '?')) + (f' ({detail})' if detail else ''))
    return '; '.join(result)


def render(c):
    # Plain Markdown compatible with Homebrewery; JSON retains structured data.
    subtype = f" ({c['subtype']})" if c.get('subtype') else ''
    lines = [f"#### {c['name']}", f"*{c.get('size','')} {c['type']}{subtype}, {c.get('alignment','')}*", '',
             f"**Armor Class:** {armor(c)}  ",
             f"**Hit Points:** {c.get('hit_points','?')} ({c.get('hit_points_roll', c.get('hit_dice','?'))})  ",
             '**Speed:** ' + ', '.join(f'{k} {v}' for k,v in c['speed'].items()) + '  ', '',
             '| STR | DEX | CON | INT | WIS | CHA |', '|:---:|:---:|:---:|:---:|:---:|:---:|',
             '| ' + ' | '.join(f'{c[s]} ({(c[s]-10)//2:+d})' if s in c else '?' for s in STATS) + ' |', '']
    for prefix, heading in [('Saving Throw:', 'Saving Throws'), ('Skill:', 'Skills')]:
        vals = []
        for p in c.get('proficiencies', []):
            name = label(p.get('proficiency', {}))
            if name.startswith(prefix):
                vals.append(f"{name[len(prefix):].strip()} {p['value']:+d}")
        if vals:
            lines.append(f'**{heading}:** ' + ', '.join(vals) + '  ')
    for field, heading in [('damage_vulnerabilities','Damage Vulnerabilities'),('damage_resistances','Damage Resistances'),('damage_immunities','Damage Immunities'),('condition_immunities','Condition Immunities')]:
        if c.get(field):
            lines.append(f'**{heading}:** ' + ', '.join(label(v) for v in c[field]) + '  ')
    senses = ', '.join(f"{k.replace('_',' ')} {v}" for k,v in c.get('senses',{}).items())
    lines += [f'**Senses:** {senses or "—"}  ', f"**Languages:** {c.get('languages') or '—'}  ",
              f"**Challenge:** {cr(c)} ({c.get('xp','?')} XP)", '']
    if c.get('desc'):
        lines += [str(c['desc']), '']
    for field, heading in [('special_abilities','Traits'),('actions','Actions'),('bonus_actions','Bonus Actions'),('reactions','Reactions'),('legendary_actions','Legendary Actions'),('mythic_actions','Mythic Actions'),('lair_actions','Lair Actions')]:
        if c.get(field):
            lines += [f'##### {heading}', '']
            for a in c[field]:
                lines += [f"**{a.get('name', 'Ability')}.** {a.get('desc', '')}", ''] if isinstance(a,dict) else [str(a), '']
    source = c['source'] + (f", p. {c['page']}" if c['page'] is not None else '')
    return '\n'.join(lines + [f'*Source: {source}*', ''])


def dump(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def write_book(path, title, creatures):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('# ' + title + '\n\n' + '\n\n'.join(render(c) for c in creatures) + '\n\n' + CREDIT + '\n', encoding='utf-8')


def build(raw, extras, out):
    records = {}
    for dataset, source in [(raw, 'SRD 5.1'), *extras]:
        for row in dataset:
            c = normalize(row, source)
            if c['id'] in records:
                raise ValueError(f"Duplicate creature ID: {c['id']}. Use distinct IDs for variants.")
            records[c['id']] = c
    creatures = sorted(records.values(), key=by_cr)
    dump(out / 'creatures.json', creatures)
    types = {}
    ratings = {}
    for c in creatures:
        types.setdefault(c['type'], []).append(c['id'])
        ratings.setdefault(str(cr(c)), []).append(c['id'])
    dump(out / 'type-index.json', types)
    dump(out / 'cr-index.json', ratings)
    wild = {}
    for moon in (False, True):
        key = 'moon' if moon else 'standard'
        eligible = [(c, wild_level(c, moon)) for c in creatures]
        eligible = [(c, level) for c, level in eligible if level is not None]
        wild[key] = {c['id']: level for c, level in eligible}
        for level in sorted({level for c,level in eligible}):
            write_book(out / 'wild-shape' / key / f'level-{level:02}.md', f'{key.title()} Wild Shape: new forms at level {level}', [c for c,l in eligible if l == level])
    dump(out / 'wild-shape-index.json', wild)
    summons = {}
    missing = {}
    for name, ids in NAMED.items():
        summons[name] = [i for i in ids if i in records]
        missing[name] = [i for i in ids if i not in records]
    for name, (typ, limits) in FILTERS.items():
        if not limits:
            continue
        summons[name] = {str(Fraction(limit)): [c['id'] for c in creatures if c['type'] == typ and cr(c) <= Fraction(limit)] for limit in limits}
    summons['animate-dead'] = [i for i in ('skeleton','zombie') if i in records]
    missing['animate-dead'] = [i for i in ('skeleton','zombie') if i not in records]
    dump(out / 'summon-index.json', summons)
    dump(out / 'missing-named-forms.json', {k:v for k,v in missing.items() if v})
    for name, group in summons.items():
        ids = set(group if isinstance(group,list) else [i for group_ids in group.values() for i in group_ids])
        write_book(out / 'summons' / f'{name}.md', name.replace('-',' ').title() + ' — candidate forms', [c for c in creatures if c['id'] in ids])
    for typ, ids in types.items():
        write_book(out / 'types' / f'{typ}.md', typ.title() + ' Creatures', [records[i] for i in ids])
    (out / 'ATTRIBUTION.md').write_text(CREDIT + '\n', encoding='utf-8')
    print(f'Imported {len(creatures)} creatures; {len(types.get("beast", []))} beasts; {len(wild["standard"])} standard / {len(wild["moon"])} Moon Wild Shape candidates.')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--input', type=Path, help='Use a downloaded 5e-bits JSON file instead of fetching')
    p.add_argument('--extra', type=Path, action='append', default=[], help='Authorized local supplemental JSON; repeat as needed')
    p.add_argument('--out', type=Path, default=Path('creature-output'))
    args = p.parse_args()
    if args.input:
        raw = json.loads(args.input.read_text(encoding='utf-8'))
    else:
        with urlopen(Request(URL, headers={'User-Agent':'TomeForge/1.0'}), timeout=60) as r:
            raw = json.load(r)
    extras = [(json.loads(path.read_text(encoding='utf-8')), path.stem) for path in args.extra]
    build(raw, extras, args.out)

if __name__ == '__main__':
    main()
