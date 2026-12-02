"""Build a reviewed starter inventory from the user-supplied printing guide.
The guide itself stays private; old chat citation tokens are not treated as sources.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRD = 'https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf'


def write(path, data):
    p = ROOT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def main():
    land = {
      'Arctic': ['Hold Person', 'Spike Growth', 'Sleet Storm', 'Slow', 'Freedom of Movement', 'Ice Storm', 'Commune with Nature', 'Cone of Cold'],
      'Coast': ['Mirror Image', 'Misty Step', 'Water Breathing', 'Water Walk', 'Control Water', 'Freedom of Movement', 'Conjure Elemental', 'Scrying'],
      'Desert': ['Blur', 'Silence', 'Create Food and Water', 'Protection from Energy', 'Blight', 'Hallucinatory Terrain', 'Insect Plague', 'Wall of Stone'],
      'Forest': ['Barkskin', 'Spider Climb', 'Call Lightning', 'Plant Growth', 'Divination', 'Freedom of Movement', 'Commune with Nature', 'Tree Stride'],
      'Grassland': ['Invisibility', 'Pass without Trace', 'Daylight', 'Haste', 'Divination', 'Freedom of Movement', 'Dream', 'Insect Plague'],
      'Mountain': ['Spider Climb', 'Spike Growth', 'Lightning Bolt', 'Meld into Stone', 'Stone Shape', 'Stoneskin', 'Passwall', 'Wall of Stone'],
      'Swamp': ['Darkness', 'Acid Arrow', 'Water Walk', 'Stinking Cloud', 'Freedom of Movement', 'Locate Creature', 'Insect Plague', 'Scrying'],
      'Underdark': ['Spider Climb', 'Web', 'Gaseous Form', 'Stinking Cloud', 'Greater Invisibility', 'Stone Shape', 'Cloudkill', 'Insect Plague'],
    }
    grants = []
    for terrain, names in land.items():
        for name in names:
            grants.append({'spell': name, 'class': 'Druid', 'kind': 'subclass', 'grant': 'Circle of the Land: ' + terrain})
    for circle, names in {
      'Spores': ['Chill Touch', 'Blindness/Deafness', 'Gentle Repose', 'Animate Dead', 'Gaseous Form', 'Blight', 'Confusion', 'Cloudkill', 'Contagion'],
      'Stars': ['Guidance', 'Guiding Bolt'],
      'Wildfire': ['Burning Hands', 'Cure Wounds', 'Flaming Sphere', 'Scorching Ray', 'Plant Growth', 'Revivify', 'Aura of Life', 'Fire Shield', 'Flame Strike', 'Mass Cure Wounds'],
    }.items():
        grants += [{'spell': name, 'class': 'Druid', 'kind': 'subclass', 'grant': 'Circle of ' + circle} for name in names]
    optional = ['Protection from Evil and Good', 'Augury', 'Continual Flame', 'Enlarge/Reduce', 'Aura of Vitality', 'Elemental Weapon', 'Revivify', 'Divination', 'Fire Shield', 'Cone of Cold', 'Flesh to Stone', 'Symbol', 'Incendiary Cloud', 'Summon Beast', 'Summon Elemental', 'Summon Fey']
    grants += [{'spell': n, 'class': 'Druid', 'kind': 'optional', 'grant': "Tasha's Additional Druid Spells"} for n in optional]
    write('data/research/druid-relations.json', {
      'edition': '2014', 'scope': 'Druid class relationships only; 2014-engine publications.',
      'classCoverage': {'Druid': {'subclass': 'reviewed', 'optional': 'reviewed'}},
      'sources': [{'book': 'PHB-2014', 'pages': '68-69'}, {'book': 'TCoE', 'pages': '35-40'}, {'url': SRD, 'note': 'Land circle tables; Underdark is PHB supplemental.'}],
      'grants': grants,
      'summoning': [
        {'id': 'conjure-animals', 'name': 'Conjure Animals', 'class': 'Druid', 'types': ['Beast'], 'maxCR': 2, 'source': {'book': 'PHB-2014', 'page': 225}},
        {'id': 'conjure-minor-elementals', 'name': 'Conjure Minor Elementals', 'class': 'Druid', 'types': ['Elemental'], 'maxCR': 2, 'source': {'book': 'PHB-2014', 'page': 226}},
        {'id': 'conjure-woodland-beings', 'name': 'Conjure Woodland Beings', 'class': 'Druid', 'types': ['Fey'], 'maxCR': 2, 'source': {'book': 'PHB-2014', 'page': 226}},
        {'id': 'conjure-elemental', 'name': 'Conjure Elemental', 'class': 'Druid', 'types': ['Elemental'], 'maxCR': 9, 'source': {'book': 'PHB-2014', 'page': 225}, 'note': 'Includes upcasting through a ninth-level slot; base limit is CR 5.'},
        {'id': 'conjure-fey', 'name': 'Conjure Fey', 'class': 'Druid', 'types': ['Fey', 'Beast'], 'maxCR': 9, 'source': {'book': 'PHB-2014', 'page': 226}, 'note': 'Includes upcasting; base limit is CR 6.'},
        {'id': 'giant-insect', 'name': 'Giant Insect', 'class': 'Druid', 'ids': ['giant-centipede', 'giant-spider', 'giant-wasp', 'giant-scorpion'], 'source': {'book': 'PHB-2014', 'page': 245}},
        {'id': 'find-familiar', 'name': 'Wild Companion / Find Familiar', 'class': 'Druid', 'ids': ['bat', 'cat', 'crab', 'frog', 'hawk', 'lizard', 'octopus', 'owl', 'poisonous-snake', 'quipper', 'rat', 'raven', 'sea-horse', 'spider', 'weasel'], 'source': {'book': 'PHB-2014', 'page': 240}, 'note': 'Optional Wild Companion; forms have familiar rules and do not attack.'},
        {'id': 'animate-dead', 'name': 'Circle of Spores / Animate Dead', 'class': 'Druid', 'ids': ['skeleton', 'zombie'], 'source': {'book': 'PHB-2014', 'page': 212}}
      ],
      'summoningResearch': 'SRD creature candidates for the listed 2014 spells. DM adjudication and spell-specific conditions still apply; all-publication coverage is incomplete.'
    })
    text = (ROOT / 'private/reference/druid-printing-guide.txt').read_text(encoding='utf8')
    entries = []
    section = ''
    level = 0
    for line in text.splitlines():
        if line.startswith('### Player’s Handbook spellbook'): section = 'PHB-2014'
        if line.startswith('### Xanathar’s Guide'): section = 'XGtE'
        if line.startswith('### Tasha'): section = ''
        if section and line.startswith('|') and (';' in line or '→' in line):
            cells = line.split('|')
            if len(cells) < 4: continue
            label = cells[1].replace('*', '').strip()
            m = re.match(r'(\d)', label)
            if m: level = int(m[1])
            elif label.lower().startswith('cantrip'): level = 0
            else: continue
            for item in cells[2].split(';'):
                m = re.fullmatch(r'\s*(.*?)\s+(\d+)\s*', item)
                if m:
                    entries.append({'kind': 'spell', 'name': m[1], 'level': level, 'source': {'book': section, 'page': int(m[2])}, 'status': 'guide-listed', 'category': 'spells'})
    circles = [('Land','PHB-2014',68),('Moon','PHB-2014',69),('Dreams','XGtE',22),('Shepherd','XGtE',23),('Spores','TCoE',36),('Stars','TCoE',38),('Wildfire','TCoE',39)]
    entries += [{'kind': 'subclass', 'name': 'Circle of the ' + n if n in ['Land','Moon','Shepherd'] else 'Circle of ' + n,
                 'source': {'book': b, 'page': p}, 'category': 'subclasses', 'status': 'guide-listed'} for n,b,p in circles]
    for entry in entries:
        if entry['kind'] == 'subclass':
            spans = {'Circle of the Land': '68-69', 'Circle of Spores': '36-37', 'Circle of Stars': '38-39', 'Circle of Wildfire': '39-40'}
            entry['source']['pages'] = spans.get(entry['name'], str(entry['source']['page']))
    for n,b,p in [('Summon Beast','TCoE',109),('Summon Elemental','TCoE',111),('Summon Fey','TCoE',112),('Summon Draconic Spirit','FToD',21)]:
        entries.append({'kind':'spell','name':n,'source':{'book':b,'page':p,**({'pages':'109-110'} if n=='Summon Beast' else {})},'category':'summoning','status':'guide-listed'})
    # Candidate names are explicit inventory evidence, not inferred from imports.
    candidates = [
      ('Clawfoot','ERLW',289),('Fastieth','ERLW',289),('Almiraj','ToA',211),('Flying Monkey','ToA',220),('Giant Snapping Turtle','ToA',222),('Jaculi','ToA',225),
      ('Giant Crayfish','TftYP',235),('Giant Lightning Eel','TftYP',236),('Giant Subterranean Lizard','TftYP',236),
      ('Giant Coral Snake','GoS',236),('Giant Sea Eel','GoS',237),('Sea Lion','GoS',252),('Fox','IDRotF',288),('Hare','IDRotF',294),
      ('Mountain Goat','IDRotF',305),('Reindeer','IDRotF',307),('Seal','IDRotF',308),('Giant Dragonfly','WBtW',234),('Giant Snail','WBtW',234),('Relic Sloth','SCC',210),
      ('Giant Rocktopus','OotA',28),('Giant White Moray Eel','GoS',None),('Giant Crane','WBtW',None),('Giant Swan','WBtW',None),('Female Steeder','OotA',None),
      ('Giant Space Hamster','BAM',None),('Space Eel','BAM',None),('Space Guppy','BAM',None),('Space Mollymawk','BAM',None),('Space Swine','BAM',None),
      ('Giant Coyote','JttRC',None),('Jagged Koi Prawn','JttRC',None),('Macaw','JttRC',None),('Pangolin','JttRC',None),('Saltwater Salamander','JttRC',None),('Sword Spider','MBoJV',None),
      ('Brontosaurus','VGM',139),('Deinonychus','VGM',139),('Dimetrodon','VGM',139),('Hadrosaurus','VGM',140),('Quetzalcoatlus','VGM',140),('Stegosaurus','VGM',140),('Velociraptor','VGM',140),('Dolphin','VGM',208)
    ]
    entries += [{'kind':'creature','name':n,'source':{'book':b,**({'page':p} if p is not None else {})},'category':'wild-shape','status':'unverified' if p is None or n=='Hare' else 'guide-listed'} for n,b,p in candidates]
    # Additional known circle/optional grants, verified by name against the
    # supplied PHB pages; these were absent from the guide's base-list table.
    for name, level, page in [('Aura of Life',4,216),('Aura of Vitality',3,216),('Elemental Weapon',3,237)]:
        entries.append({'kind':'spell','name':name,'level':level,'source':{'book':'PHB-2014','page':page},'category':'spells','status':'verified-local'})
    # Explicitly selected 2022 reprints for this 2014-engine handbook. Keep the
    # guide's original VGM expectations; do not silently equate all reprints.
    reprint_pages = {'Brontosaurus':95, 'Deinonychus':95, 'Dimetrodon':95,
                     'Hadrosaurus':96, 'Quetzalcoatlus':96, 'Stegosaurus':96,
                     'Velociraptor':96, 'Dolphin':97}
    for entry in entries:
        if entry['source']['book'] == 'VGM' and entry['name'] in reprint_pages:
            entry['acceptedReprints'] = [{'book':'MotM', 'page':reprint_pages[entry['name']],
                'note':'Selected updated 2022 reprint for the 2014 rules engine, transcribed from the supplied local PDF. Original VGM version remains distinct; confirm publication choice with the DM.'}]
    write('manifests/druid.json', {
      'title': 'Druid Handbook — 2014 Coverage Inventory', 'edition': '2014',
      'evidence': [{'name': 'User-supplied Druid Compendium Printing Guide — D&D 5e 2014 Rules', 'note': 'Original retained privately. Embedded chat citation IDs are not independently resolvable. Guide page claims remain provisional until checked.'}, {'url': SRD, 'pages': '105-113'}, {'book':'PHB-2014','pages':'216,237','note':'Additional circle/optional grant names checked directly in the supplied local PHB; no proprietary descriptions copied into the public inventory.'}],
      'research': {'spells':'PHB/XGtE guide inventory and SRD base list; other supplements and optional grants require ongoing review.', 'subclasses':'Seven-circle inventory; page claims from guide, checked against supplied PDFs when assembled.', 'wild-shape':'Incomplete across publications; no claim that imported Beast coverage is exhaustive.', 'summoning':'Incomplete all-publication Fey/Elemental and upcast inventory; spirit spells listed separately.'},
      'entries': entries,
      'officialPackets': [{'source':'PHB-2014','pages':'64-69,208'},{'source':'XGtE','pages':'21-26'},{'source':'TCoE','pages':'35-40,109-112'}]
    })
    print(f'Seeded {len(entries)} guide expectations, preserving unverified page gaps.')


if __name__ == '__main__':
    main()
