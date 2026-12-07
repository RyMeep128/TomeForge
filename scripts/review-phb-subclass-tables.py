"""Rebuild PHB subclass tables from image-checked cells, retaining interrupted prose.

The candidate rows have already undergone two independent image readings and
individual source-crop resolution. Table boundaries below are explicit: a table
can interrupt a feature in mid-sentence, so the next heading is not a safe end.
"""
import copy
import importlib.util
import json
import re
from source_review import ROOT, baseline, load, save, proof

spec = importlib.util.spec_from_file_location('subclasses', ROOT/'scripts/review-phb-subclasses.py')
subclasses = importlib.util.module_from_spec(spec)
spec.loader.exec_module(subclasses)
rules = subclasses.ocr.rules


def table(title, headers, values):
    lines = ['| ' + ' | '.join(map(str, row)) + ' |' for row in [headers, ['---']*len(headers), *values]]
    return '#### '+title+'\n\n'+'\n'.join(lines)


SPELLS = {
    'Knowledge Domain': 'command, identify;augury, suggestion;nondetection, speak with dead;arcane eye, confusion;legend lore, scrying',
    'Life Domain': 'bless, cure wounds;lesser restoration, spiritual weapon;beacon of hope, revivify;death ward, guardian of faith;mass cure wounds, raise dead',
    'Light Domain': 'burning hands, faerie fire;flaming sphere, scorching ray;daylight, fireball;guardian of faith, wall of fire;flame strike, scrying',
    'Nature Domain': 'animal friendship, speak with animals;barkskin, spike growth;plant growth, wind wall;dominate beast, grasping vine;insect plague, tree stride',
    'Tempest Domain': 'fog cloud, thunderwave;gust of wind, shatter;call lightning, sleet storm;control water, ice storm;destructive wave, insect plague',
    'Trickery Domain': 'charm person, disguise self;mirror image, pass without trace;blink, dispel magic;dimension door, polymorph;dominate person, modify memory',
    'War Domain': 'divine favor, shield of faith;magic weapon, spiritual weapon;crusader’s mantle, spirit guardians;freedom of movement, stoneskin;flame strike, hold monster',
    'Oath of Devotion': 'protection from evil and good, sanctuary;lesser restoration, zone of truth;beacon of hope, dispel magic;freedom of movement, guardian of faith;commune, flame strike',
    'Oath of Ancients': 'ensnaring strike, speak with animals;moonbeam, misty step;plant growth, protection from energy;ice storm, stoneskin;commune with nature, tree stride',
    'Oath of Vengeance': 'bane, hunter’s mark;hold person, misty step;haste, protection from energy;banishment, dimension door;hold monster, scrying',
    'The Archfey': 'faerie fire, sleep;calm emotions, phantasmal force;blink, plant growth;dominate beast, greater invisibility;dominate person, seeming',
    'The Fiend': 'burning hands, command;blindness/deafness, scorching ray;fireball, stinking cloud;fire shield, wall of fire;flame strike, hallow',
    'The Great Old One': 'dissonant whispers, Tasha’s hideous laughter;detect thoughts, phantasmal force;clairvoyance, sending;dominate beast, Evard’s black tentacles;dominate person, telekinesis',
}
BOUNDS = {
    'Knowledge Domain': (14,21), 'Life Domain': (12,19), 'Light Domain': (13,20),
    'Nature Domain': (13,20), 'Tempest Domain': (14,22), 'Trickery Domain': (11,18), 'War Domain': (16,23),
    'Oath of Devotion': (31,38), 'Oath of Ancients': (31,38), 'Oath of Vengeance': (30,37),
    'The Archfey': (14,21), 'The Fiend': (14,21), 'The Great Old One': (18,25),
    'Circle of the Land': (38,86), 'Eldritch Knight': (63,84), 'Arcane Trickster': (64,86),
    'Draconic Bloodline': (13,25), 'Way of the Four Elements': (43,49), 'Wild Magic': (45,152),
}
ENVIRONMENTS = {
    'Arctic': ['hold person, spike growth','sleet storm, slow','freedom of movement, ice storm','commune with nature, cone of cold'],
    'Coast': ['mirror image, misty step','water breathing, water walk','control water, freedom of movement','conjure elemental, scrying'],
    'Desert': ['blur, silence','create food and water, protection from energy','blight, hallucinatory terrain','insect plague, wall of stone'],
    'Forest': ['barkskin, spider climb','call lightning, plant growth','divination, freedom of movement','commune with nature, tree stride'],
    'Grassland': ['invisibility, pass without trace','daylight, haste','divination, freedom of movement','dream, insect plague'],
    'Mountain': ['spider climb, spike growth','lightning bolt, meld into stone','stone shape, stoneskin','passwall, wall of stone'],
    'Swamp': ['darkness, Melf’s acid arrow','water walk, stinking cloud','freedom of movement, locate creature','insect plague, scrying'],
    'Underdark': ['spider climb, web','gaseous form, stinking cloud','greater invisibility, stone shape','cloudkill, insect plague'],
}


def spell_table(name):
    if name.endswith('Domain'):
        title, levels, label = name+' Spells', ['1st','3rd','5th','7th','9th'], 'Cleric Level'
    elif name.startswith('Oath'):
        title, levels, label = name+' Spells', ['3rd','5th','9th','13th','17th'], 'Paladin Level'
    else:
        title, levels, label = name.removeprefix('The ')+' Expanded Spells', ['1st','2nd','3rd','4th','5th'], 'Spell Level'
    return table(title, [label,'Spells'], list(zip(levels,SPELLS[name].split(';'))))


def caster_table(name):
    known = [3,4,4,4,5,6,6,7,8,8,9,10,10,11,11,11,12,13]
    values = []
    for level, spells in zip(range(3,21),known):
        cantrips = (3 if name=='Arcane Trickster' else 2) + int(level>=10)
        slots = [2 if level==3 else 3 if level<7 else 4,
                 '—' if level<7 else 2 if level<10 else 3,
                 '—' if level<13 else 2 if level<16 else 3,
                 '—' if level<19 else 1]
        ordinal = str(level)+('rd' if level==3 else 'th')
        values.append([ordinal,cantrips,spells,*slots])
    return table(name+' Spellcasting', ['Rogue Level' if name=='Arcane Trickster' else 'Fighter Level',
        'Cantrips Known','Spells Known','1st','2nd','3rd','4th'],values)


def wild_magic(rows):
    values = []
    for row in rows[45:]:
        text = row['text'].replace('8788','87-88')
        text = text.replace('I bonus action','1 bonus action').replace('O hit','0 hit')
        m = re.match(r'^(\d{2})-+(\d{2})\s*(.*)',text)
        if m:
            values.append([m[1]+'–'+m[2],m[3]])
        elif text not in ['WILD MAGIC SURGE','dOLP Effect','0OLP Effect']:
            assert values, text
            values[-1][1] += ' '+text
    assert len(values)==50
    for index,(roll,effect) in enumerate(values):
        assert roll == f'{index*2+1:02}–{(index*2+2)%100:02}', roll
    values[11][1] = values[11][1].replace('Spell can','spell can')
    values[39][1] = values[39][1].replace('illusory','Illusory',1)
    values[45][1] = values[45][1].rstrip('.')+'.'
    return table('Wild Magic Surge',['d100','Effect'],values)


def main():
    source = rules.Source('PHB-2014')
    candidates = json.loads((ROOT/'private/reference/source-review/phb-subclass-candidates.json').read_text(encoding='utf8'))
    ledger = load(private=True)
    relocations = []
    for entry in candidates:
        name = entry['name']
        if name not in BOUNDS: continue
        record = baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='subclass' and record['name']==name
        rows = copy.deepcopy(entry['rows'])
        first,last = BOUNDS[name]
        assert len(rows)>=last, name
        if name in SPELLS: rendered = spell_table(name)
        elif name in ['Arcane Trickster','Eldritch Knight']: rendered = caster_table(name)
        elif name=='Circle of the Land':
            rendered = '\n\n'.join(table(n,['Druid Level','Circle Spells'],list(zip(['3rd','5th','7th','9th'],spells))) for n,spells in ENVIRONMENTS.items())
        elif name=='Draconic Bloodline':
            rendered = table('Draconic Ancestry',['Dragon','Damage Type'],list(zip(
                ['Black','Blue','Brass','Bronze','Copper','Gold','Green','Red','Silver','White'],
                ['Acid','Lightning','Fire','Lightning','Acid','Fire','Poison','Fire','Cold','Cold'])))
        elif name=='Way of the Four Elements':
            rendered = table('Spells and Ki Points',['Monk Levels','Maximum Ki Points for a Spell'],
                [['5th–8th',3],['9th–12th',4],['13th–16th',5],['17th–20th',6]])
        else: rendered = wild_magic(rows)
        omit = set(range(first,last))
        sidebar = None
        if name=='Oath of Devotion': sidebar = ('Paladin',62,80,'Breaking Your Oath')
        if name=='The Great Old One': sidebar = ('Warlock',59,len(rows),'Eldritch Invocations')
        if name=='Way of the Four Elements': sidebar = ('Monk',134,len(rows),'Monastic Orders')
        if sidebar:
            parent,start,end,title = sidebar
            assert rules.key(rows[start]['text'])==rules.key(title), (name,rows[start]['text'])
            relocations.append(dict(parent=parent,fromId=record['id'],title=title,sourceHash=source.hash,
                body=rules.markdown(rows[start:end]),pages=sorted({r['page'] for r in rows[start:end]})))
            omit.update(range(start,end))
        insertion = {'Arcane Trickster':5,'Eldritch Knight':11}.get(name,first)
        output = []
        for index,row in enumerate(rows):
            if index==insertion: output.append(dict(rendered=rendered))
            if index not in omit: output.append(row)
        body = rules.markdown(output)
        # Normalize heading presentation without altering printed feature wording.
        old = {rules.key(h):h for h in re.findall(r'(?m)^#### (.*)$',record['body'])}
        body = re.sub(r'(?m)^#### (.*)$',lambda m:'#### '+old.get(rules.key(m[1]),m[1]),body)
        body = body.replace('officiallooking','official-looking')
        if name=='Eldritch Knight': assert 'during a short rest. The weapon must be within your' in body
        if name=='Arcane Trickster': assert 'You can perform one of these tasks without being' in body
        if name=='Oath of Devotion': assert 'reactions. For its action' in body and 'Breaking Your Oath' not in body
        pages = sorted({r['page'] for index,r in enumerate(rows) if not sidebar or not sidebar[1]<=index<sidebar[2]})
        provenance = copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete independently read subclass wording; tables rebuilt from source images, retaining feature continuations across table boundaries.')
        ledger['records'][record['id']] = proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Two independent image readings, resolved source crops, and individual image-checked numerical table cells.',
            ['Every subclass table header, row, level, spell name, and numerical cell checked against the supplied PHB page images.',
             'All eight Land environments, eighteen levels of each third-caster progression, ten draconic ancestries, and fifty Wild Magic outcomes retained.',
             'Weapon Bond, Mage Hand Legerdemain, and Turn the Unholy continuations joined around intervening tables and sidebars.',
             'Generic oath, monastic order, and invocation material preserved separately for its base class.'])
    # Preserve the generic material immediately, including during a reimport.
    for relocation in relocations:
        ident = relocation['parent'].lower()+'-class-phb-2014'
        file = ROOT/'private/content/rules-import'/(ident+'.json')
        record = json.loads(file.read_text(encoding='utf8'))
        assert record['kind']=='class', ident
        if record.get('reviewStatus')=='reviewed':
            assert relocation['body'] in record['body'] and set(relocation['pages'])<=set(record['sourcePages'])
            continue
        if relocation['body'] not in record['body']:
            record['body'] += '\n\n'+relocation['body']
        record['sourcePages'] = sorted(set(record['sourcePages']+relocation['pages']))
        file.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    (ROOT/'private/reference/source-review/phb-class-relocations.json').write_text(json.dumps(relocations,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    save(ledger,private=True)
    print(f'Reviewed {len(BOUNDS)} PHB subclasses; preserved {len(relocations)} generic class sections.')


if __name__=='__main__': main()
