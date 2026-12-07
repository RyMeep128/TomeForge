"""Compose the Rogue reference from reviewed metadata and existing components.

Only names, schools, page locations, and original teaching prose are public.
Proprietary source text remains in the user's local PDF registry.
Run from any directory after editing the reviewed tables below.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def write(file, value):
    path = ROOT / file
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(value, dict) and 'entries' in value and path.exists():
        previous = json.loads(path.read_text(encoding='utf8'))
        mappings = {e['name']: e['recordIds'] for e in previous.get('entries', []) if e.get('recordIds')}
        for entry in value['entries']:
            if entry['name'] in mappings:
                entry['recordIds'] = mappings[entry['name']]
    path.write_text(value if isinstance(value, str) else json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def key(name):
    return re.sub('[^a-z0-9]', '', name.lower())


ALIASES = {
    "Tasha's Hideous Laughter": 'Hideous Laughter', "Tenser's Floating Disk": 'Floating Disk',
    "Melf's Acid Arrow": 'Acid Arrow', "Nystul's Magic Aura": "Arcanist's Magic Aura",
    "Leomund's Tiny Hut": 'Tiny Hut', "Evard's Black Tentacles": 'Black Tentacles',
    "Leomund's Secret Chest": 'Secret Chest', "Mordenkainen's Faithful Hound": 'Faithful Hound',
    "Mordenkainen's Private Sanctum": 'Private Sanctum', "Otiluke's Resilient Sphere": 'Resilient Sphere',
}
# Reviewed against the official SRD 5.1 PDF already present in the local research
# cache. These are SRD printed pages, not guessed Monster Manual equivalents.
SRD_CREATURE_PAGES = {
    'Bat': 367, 'Cat': 369, 'Crab': 370, 'Frog': 372, 'Hawk': 382,
    'Lizard': 383, 'Octopus': 384, 'Owl': 385, 'Poisonous Snake': 386,
    'Quipper': 387, 'Rat': 387, 'Raven': 387, 'Sea Horse': 389,
    'Spider': 389, 'Weasel': 392, 'Skeleton': 346, 'Zombie': 356,
    'Killer Whale': 383, 'Giant Scorpion': 378, 'Elephant': 371,
    'Giant Crocodile': 374, 'Triceratops': 279, 'Giant Shark': 379,
    'Mammoth': 384, 'Giant Ape': 373, 'Tyrannosaurus Rex': 279,
}
PHB = [
    'Acid Splash:211;Blade Ward:218;Chill Touch:221;Dancing Lights:230;Fire Bolt:242;Friends:244;Light:255;Mage Hand:256;Mending:259;Message:259;Minor Illusion:260;Poison Spray:266;Prestidigitation:267;Ray of Frost:271;Shocking Grasp:275;True Strike:284',
    "Alarm:211;Burning Hands:220;Charm Person:221;Chromatic Orb:221;Color Spray:222;Comprehend Languages:224;Detect Magic:231;Disguise Self:233;Expeditious Retreat:238;False Life:239;Feather Fall:239;Find Familiar:240;Fog Cloud:243;Grease:246;Identify:252;Illusory Script:252;Jump:254;Longstrider:256;Mage Armor:256;Magic Missile:257;Protection from Evil and Good:270;Ray of Sickness:271;Shield:275;Silent Image:276;Sleep:276;Tasha's Hideous Laughter:280;Tenser's Floating Disk:282;Thunderwave:282;Unseen Servant:284;Witch Bolt:289",
    "Alter Self:211;Arcane Lock:215;Blindness/Deafness:219;Blur:219;Cloud of Daggers:222;Continual Flame:227;Crown of Madness:229;Darkness:230;Darkvision:230;Detect Thoughts:231;Enlarge/Reduce:237;Flaming Sphere:242;Gentle Repose:245;Gust of Wind:248;Hold Person:251;Invisibility:254;Knock:254;Levitate:255;Locate Object:256;Magic Mouth:257;Magic Weapon:257;Melf's Acid Arrow:259;Mirror Image:260;Misty Step:260;Nystul's Magic Aura:263;Phantasmal Force:264;Ray of Enfeeblement:271;Rope Trick:272;Scorching Ray:273;See Invisibility:274;Shatter:275;Spider Climb:277;Suggestion:279;Web:287",
    "Animate Dead:212;Bestow Curse:218;Blink:219;Clairvoyance:222;Counterspell:228;Dispel Magic:234;Fear:239;Feign Death:240;Fireball:241;Fly:243;Gaseous Form:244;Glyph of Warding:245;Haste:250;Hypnotic Pattern:252;Leomund's Tiny Hut:255;Lightning Bolt:255;Magic Circle:256;Major Image:258;Nondetection:263;Phantom Steed:265;Protection from Energy:270;Remove Curse:271;Sending:274;Sleet Storm:276;Slow:277;Stinking Cloud:278;Tongues:283;Vampiric Touch:285;Water Breathing:287",
    "Arcane Eye:214;Banishment:217;Blight:219;Confusion:224;Conjure Minor Elementals:226;Control Water:227;Dimension Door:233;Evard's Black Tentacles:238;Fabricate:239;Fire Shield:242;Greater Invisibility:246;Hallucinatory Terrain:249;Ice Storm:252;Leomund's Secret Chest:254;Locate Creature:256;Mordenkainen's Faithful Hound:261;Mordenkainen's Private Sanctum:262;Otiluke's Resilient Sphere:264;Phantasmal Killer:265;Polymorph:266;Stone Shape:278;Stoneskin:278;Wall of Fire:285",
]
# Non-SRD PHB metadata checked against the local class list and spell entries.
MISSING_SCHOOLS = {
    'Blade Ward': 'Abjuration', 'Friends': 'Enchantment', 'Chromatic Orb': 'Evocation',
    'Ray of Sickness': 'Necromancy', 'Witch Bolt': 'Evocation', 'Cloud of Daggers': 'Conjuration',
    'Crown of Madness': 'Enchantment', 'Phantasmal Force': 'Illusion', 'Feign Death': 'Necromancy',
}
# School codes keep the reviewed supplemental tables compact.
SCHOOLS = dict(a='Abjuration', c='Conjuration', d='Divination', e='Enchantment',
               v='Evocation', i='Illusion', n='Necromancy', t='Transmutation')
XGE = [
    'Control Flames:152:t;Create Bonfire:152:c;Frostbite:156:v;Gust:157:t;Infestation:158:c;Mold Earth:162:t;Shape Water:164:t;Thunderclap:168:v;Toll the Dead:169:n',
    'Absorb Elements:150:a;Catapult:150:t;Cause Fear:151:n;Earth Tremor:155:v;Ice Knife:157:c;Snare:165:a',
    "Aganazzar's Scorcher:150:v;Dragon's Breath:154:t;Dust Devil:154:c;Earthbind:154:t;Maximilian's Earthen Grasp:161:t;Mind Spike:162:d;Pyrotechnics:163:t;Shadow Blade:164:i;Skywrite:165:t;Snilloc's Snowball Swarm:165:v;Warding Wind:170:v",
    "Catnap:151:e;Enemies Abound:155:e;Erupting Earth:155:t;Flame Arrows:156:t;Life Transference:160:n;Melf's Minute Meteors:161:v;Summon Lesser Demons:167:c;Thunder Step:168:c;Tidal Wave:168:c;Tiny Servant:168:t;Wall of Sand:170:v;Wall of Water:170:v",
    'Charm Monster:151:e;Elemental Bane:155:t;Sickening Radiance:164:v;Storm Sphere:166:v;Summon Greater Demon:166:c;Vitriolic Sphere:170:v;Watery Sphere:170:c',
]
TCE = [
    'Booming Blade:106:v;Green-Flame Blade:107:v;Lightning Lure:107:v;Mind Sliver:108:e;Sword Burst:115:c',
    "Tasha's Caustic Brew:115:v",
    "Tasha's Mind Whip:115:e",
    'Intellect Fortress:107:a;Spirit Shroud:108:n;Summon Fey:112:c;Summon Shadowspawn:113:c;Summon Undead:114:n',
    'Summon Aberration:109:c;Summon Construct:111:c;Summon Elemental:111:c',
]


def main():
    records = [json.loads(p.read_text(encoding='utf-8')) for p in (ROOT / 'library/imported/open5e/spells').glob('*.json')]
    by_name = {key(r['name']): r for r in records}
    spells = []
    for book, levels in [('PHB-2014', PHB), ('XGtE', XGE), ('TCoE', TCE)]:
        for level, text in enumerate(levels):
            for part in text.split(';'):
                name, page, *code = part.split(':')
                record = by_name.get(key(ALIASES.get(name, name))) if book == 'PHB-2014' else None
                school = SCHOOLS[code[0]] if code else record['school'] if record else MISSING_SCHOOLS[name]
                access = 'Cantrip' if level == 0 else 'E/I' if school in ['Enchantment', 'Illusion'] else 'ANY'
                spells.append(dict(name=name, level=level, school=school, access=access,
                                   source=dict(book=book, page=int(page)), **({'id': record['id'], 'libraryName': record['name']} if record else {})))
    # Optional expanded Wizard list: campaign approval is required for AT use.
    for name, level, page in [('Augury', 2, 215), ('Enhance Ability', 2, 237), ('Speak with Dead', 3, 277), ('Divination', 4, 234)]:
        record = by_name[key(name)]
        spells.append(dict(name=name, level=level, school=record['school'], access='ANY', optional=True,
                           source=dict(book='PHB-2014', page=page), id=record['id'], libraryName=record['name']))
    spells.sort(key=lambda s: s['name'].lower())
    corrections = [
        'Cause Fear is necromancy, so it requires an unrestricted selection (XGtE pp. 149, 151).',
        'Beast Bond is not on the XGtE Wizard list; it is excluded (XGtE pp. 147–149).',
        'Life Transference is a third-level Wizard spell and is included (XGtE pp. 149, 160).',
        'Mind Spike begins on XGtE p. 162, not p. 166.',
        'Multi-page source entries include their continuation pages; Tasha spirit blocks remain with their spells.',
        'The four optional expanded Wizard-list spells need separate campaign approval (TCoE p. 75).',
        'The supplied PHB is an early printing; current 2014 errata governs the spell replacement explanation.',
    ]
    evidence = [
        dict(name='User-supplied Rogue Class Compendium Printing Guide', note='Chat citation IDs cannot be resolved. Corrections are recorded below; no blanket verification claim.'),
        dict(book='PHB-2014', pages='94–98, 210–211, selected spell entries', note='Local original PDF; registry maps printed page N to PDF sheet N+1.'),
        dict(book='XGtE', pages='44–48, 78–85, 149–171', note='Local Wizard list checked for class and school; names/pages checked at entries.'),
        dict(book='TCoE', pages='62–64, 75, 105–116', note='Local spell table, Wizard expansion, and complete spell/spirit presentations.'),
        dict(url='https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf', note='Existing local official SRD PDF checked for the 26 reused SRD creature page locators.'),
        dict(url='https://www.dndbeyond.com/sources/dnd/sae/players-handbook-2014', note='Official current 2014 PHB errata; Arcane Trickster replacement exceptions include level 3.'),
        dict(url='https://www.dndbeyond.com/sources/dnd/basic-rules-2014/classes', note='Official 2014 Rogue rules; Sneak Attack once per turn.'),
    ]
    write('data/research/rogue-spells.json', dict(edition='2014', cutoff='2023-12-31', evidence=evidence, corrections=corrections, spells=spells))
    rows = ['# Arcane Trickster Spell Selector', '', 'This alphabetical selector covers the PHB, Xanathar’s, and Tasha’s Wizard options through 4th level. **E/I** meets the normal school restriction. **ANY** needs an unrestricted selection. **Cantrip** has no school restriction. All leveled choices require an appropriate slot level and a known-spell selection.', '', 'PHB entries use reusable SRD components when available, sometimes under generic SRD names. The other full entries appear in the source packets after the shared spells. Source-page neighbors do not grant spell access. **Optional** marks the expanded Wizard-list choices from Tasha’s p. 75; ask the DM before using them for Arcane Trickster.', '', '| Spell | Level / school | Access | Source |', '|:---|:---|:---|:---|']
    for s in spells:
        label = s['name'] + (' (optional)' if s.get('optional') else '')
        if s.get('id'):
            reference = f'<ContentRef id="{s["id"]}" />'
            label = (reference + (' (optional)' if s.get('optional') else '')) if s['name'] == s['libraryName'] else label + '<br/>' + reference
        rows.append(f'| {label} | {s["level"]} / {s["school"]} | {s["access"]} | {s["source"]["book"]} {s["source"]["page"]} |')
    # A normal table can split at row boundaries; a guide-table wrapper is atomic.
    write('handbooks/sections/rogue-spell-selector.brew', '\n'.join(rows) + '\n')
    shared = ['# Shared Wizard Spell Entries', '', 'These complete reusable entries supply the spells selected by the spell selector. Generic SRD names refer to the corresponding PHB spells. Optional expanded-list spells appear here as references, not automatic access.', '']
    for level in range(5):
        shared += [f'## {"Cantrips" if level == 0 else "Level " + str(level)}', '']
        shared += [f'<Spell id="{s["id"]}" />' for s in sorted(spells, key=lambda s: s['name'].lower()) if s['level'] == level and s.get('id')]
    write('handbooks/sections/rogue-spells.brew', '\n'.join(shared) + '\n')
    supplemental = [json.loads(p.read_text(encoding='utf8')) for p in (ROOT/'private/content/rules-import').glob('*.json')]
    by_source = {(r['source']['book'], key(r['name'])): r for r in supplemental if r['kind'] == 'spell'}
    spirits = {'Summon Aberration': 'Aberrant Spirit', 'Summon Construct': 'Construct Spirit',
               'Summon Elemental': 'Elemental Spirit', 'Summon Fey': 'Fey Spirit',
               'Summon Shadowspawn': 'Shadow Spirit', 'Summon Undead': 'Undead Spirit'}
    packets = []
    for book in ['PHB-2014', 'XGtE', 'TCoE']:
        packets += ['<SectionBreak />', f'# {book} Supplemental Spell Entries', '',
                    'These reusable spell entries supplement the SRD entries above. Use the selector to determine Wizard eligibility and school restrictions.', '']
        for spell in spells:
            if spell['source']['book'] != book or spell.get('id'):
                continue
            record = by_source.get((book, key(spell['name'])))
            if record is None:
                raise ValueError(f"Missing reusable spell {book}: {spell['name']}; run npm run import:rules first")
            packets.append(f'<Spell id="{record["id"]}" />')
            if book == 'XGtE' and key(record['name']) == key('Tiny Servant'):
                packets.append('<Rules id="tiny-servant-rules-xgte-2014" />')
        if book == 'TCoE':
            for name in spirits.values():
                record = next((r for r in supplemental if r['kind'] == 'rules' and r['name'] == name), None)
                if record is None:
                    raise ValueError(f'Missing reusable template {name}; run npm run import:rules first')
                packets.append(f'<Rules id="{record["id"]}" />')
        packets.append('')
    write('handbooks/sections/rogue-source-spells.brew', '\n'.join(packets))
    entries = [dict(kind='spell', name=s.get('libraryName', s['name']), level=s['level'], school=s['school'], access=s['access'], source=s['source'], status='source-reviewed', category='optional-spells' if s.get('optional') else 'spells') for s in spells]
    for name, book, pages in [('Thief','PHB-2014','97'),('Assassin','PHB-2014','97'),('Arcane Trickster','PHB-2014','97-98'),('Inquisitive','XGtE','45-46'),('Mastermind','XGtE','46-47'),('Scout','XGtE','47'),('Swashbuckler','XGtE','47-48'),('Phantom','TCoE','62-63'),('Soulknife','TCoE','63-65')]:
        entries.append(dict(kind='subclass',name=name,source=dict(book=book,pages=pages),status='source-reviewed',category='subclasses'))
    creature_sections = [
        ('Find Familiar', 'Ordinary familiar forms only. Familiars cannot attack. Variant familiars need specific permission; a Pact of the Chain list is not an Arcane Trickster list.', [('Bat',318),('Cat',320),('Crab',320),('Frog',322),('Hawk',330),('Lizard',332),('Octopus',333),('Owl',333),('Poisonous Snake',334),('Quipper',335),('Rat',335),('Raven',335),('Sea Horse',337),('Spider',337),('Weasel',340)]),
        ('Animate Dead', 'Include these rules when you learn Animate Dead. The spell determines how creatures are created and controlled.', [('Skeleton',272),('Zombie',316)]),
        ('Polymorph Favorites', 'Optional transformation shortlist. Polymorph uses the target’s level or CR limit, not a Druid Wild Shape limit. Read the spell for mental statistics, equipment, concentration, and reversion. This is not every official Beast.', [('Ankylosaurus',79),('Killer Whale',331),('Giant Scorpion',327),('Elephant',322),('Stegosaurus',140),('Giant Crocodile',324),('Brontosaurus',139),('Triceratops',80),('Giant Shark',328),('Mammoth',332),('Giant Ape',323),('Tyrannosaurus Rex',80)]),
    ]
    creatures = {key(r['name']): r for p in (ROOT/'library/imported/open5e/creatures').glob('*.json') for r in [json.loads(p.read_text(encoding='utf-8'))]}
    private = {key(r['name']): r for p in (ROOT/'private/content/motm').glob('*.json') for r in [json.loads(p.read_text(encoding='utf-8'))]}
    blocks = []
    for title, lead, names in creature_sections:
        blocks += ['<SectionBreak />', '# '+title, '', lead, '']
        for name, page in names:
            record = creatures.get(key(name)) or private.get(key(name))
            entry = dict(kind='creature',name=name,source=dict(book='VGM' if name in ['Brontosaurus','Stegosaurus'] else 'MM-2014',page=page),status='guide-listed',category='creatures')
            if not record:
                entries.append(entry)
                blocks += [f'**{name} — reference gap:** {entry["source"]["book"]} p. {page} (guide locator). No complete reusable entry or local source PDF is available.', '']
                continue
            if name in ['Brontosaurus','Stegosaurus']:
                entry['acceptedReprints'] = [dict(book=record['source']['book'], page=record['source']['page'],note='Reviewed 2022 reprint, 2014 engine; not a verbatim Volo transcription.')]
                blocks += [f'**{name}:** this book uses the reviewed {record["source"]["book"]} p. {record["source"]["page"]} reprint.', '']
            else:
                entry['acceptedReprints'] = [dict(book='SRD 5.1',page=SRD_CREATURE_PAGES[name],note='Reusable SRD creature; SRD locator reviewed locally. MM page is the supplied guide’s print locator, not independently verified against a local MM.')]
            entries.append(entry)
            blocks += [f'<Creature id="{record["id"]}" />', '']
    write('handbooks/sections/rogue-creatures.brew','\n'.join(blocks))
    # Missing supplements remain audit expectations, never broken PDF requests.
    for name, book, pages in [('Magic item operating rules','DMG-2014','135-141'),('Spell Scroll','DMG-2014','200'),('Poisons','DMG-2014','257-258'),('Setting spells','SCC','37-38'),('Acquisitions Incorporated spells','AI','75-77'),('Fizban Wizard spells','FToD','19-21'),('Air Bubble','AAG','22'),('Dunamancy spells','EGtW',None),('2023 Book of Many Things spells','BMT',None),('2023 Planescape spells','SatO',None)]:
        entries.append(dict(kind='rules',name=name,source=dict(book=book,**({'pages':pages} if pages else {})),status='unverified' if not pages else 'guide-listed',category='optional-missing'))
    thief_support = {'Magic item operating rules', 'Spell Scroll', 'Poisons'}
    core_entries = [e for e in entries if e['kind'] == 'subclass' or e['name'] in thief_support]
    companion_entries = [e for e in entries if e not in core_entries]
    def rules(name, book, pages):
        return dict(kind='rules', name=name, source=dict(book=book, pages=pages), status='source-reviewed', category='rules')
    core_entries += [rules(name, book, pages) for name, book, pages in [
        ('Rogue class rules', 'PHB-2014', '94-98'), ('Equipment', 'PHB-2014', '143-157'),
        ('Multiclassing', 'PHB-2014', '163-165'), ('PHB feats', 'PHB-2014', '165-170'),
        ('Ability checks and skills', 'PHB-2014', '173-179'), ('Combat rules', 'PHB-2014', '189-198'),
        ('Expanded tool guidance', 'XGtE', '78-85'), ('Optional Tasha feats', 'TCoE', '79-81')]]
    companion_entries += [rules(name, book, pages) for name, book, pages in [
        ('Spellcasting rules', 'PHB-2014', '201-205'), ('Wizard spell list', 'PHB-2014', '210-211'),
        ('Optional expanded Wizard choices', 'TCoE', '75')]]
    write('manifests/rogue.json', dict(title='Rogue Handbook — 2014 Coverage Inventory', edition='2014', evidence=evidence,
        research=dict(subclasses='All nine archetypes, including Arcane Trickster, use reusable records; text review remains separate from metadata review.',
                      rules='Shared beginner instruction, class rules, equipment, tools, combat, and optional character-building rules.',
                      companion='Casting lessons, spell libraries, creatures, and their indexes are in Rogue: Arcane Trickster; they are not missing core-handbook expectations.',
                      supplements='SRD magic item operation, Spell Scroll, and poison rules provide optional Thief support.'), entries=core_entries))
    write('manifests/rogue-arcane-trickster.json', dict(title='Rogue: Arcane Trickster — 2014 Coverage Inventory', edition='2014', evidence=evidence,
        research=dict(spells='PHB/XGtE/TCoE Wizard metadata through level 4 reviewed locally, including separately marked optional expanded-list choices.',
                      creatures='Ordinary familiars, Skeleton/Zombie, and the available Polymorph shortlist; explicit SRD/MotM alternatives retain original-source expectations.',
                      core='Use The Rogue Handbook for the complete class and all nine subclasses, equipment, tools, combat, and feats.',
                      supplements='Unavailable setting books, Ankylosaurus, and unknown 2023 page locations remain explicit gaps; no all-publication completeness claim.'), entries=companion_entries))
    print(f'Composed {len(spells)} spell options, nine subclasses, and {sum(len(x[2]) for x in creature_sections)} creature references.')


if __name__ == '__main__':
    main()
