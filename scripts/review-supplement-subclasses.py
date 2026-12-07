"""Image-checked supplement subclass wording, progression/spell tables and spirit."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclass-tables.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.rules
FEATURES={
 'Circle Of Dreams':(9,15,['Balm of the Summer Court','Hearth of Moonlight and Shadow','Hidden Paths','Walker in Dreams']),
 'Circle O F The Shepherd':(19,25,['Speech of the Woods, Spirit Totem','Mighty Summoner','Guardian Spirit','Faithful Summons']),
 'Inquisitive':(8,15,['Ear for Deceit, Eye for Detail, Insightful Fighting','Steady Eye','Unerring Eye','Eye for Weakness']),
 'Mastermind':(5,11,['Master of Intrigue, Master of Tactics','Insightful Manipulator','Misdirection','Soul of Deceit']),
 'Scout':(8,14,['Skirmisher, Survivalist','Superior Mobility','Ambush Master','Sudden Strike']),
 'Swashbuckler':(8,14,['Fancy Footwork, Rakish Audacity','Panache','Elegant Maneuver','Master Duelist']),
}
PANEL='''#### Wildfire Spirit

*Small elemental*

**Armor Class** 13 (natural armor)

**Hit Points** 5 + five times your druid level

**Speed** 30 ft., fly 30 ft. (hover)

| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 10 (+0) | 14 (+2) | 14 (+2) | 13 (+1) | 15 (+2) | 11 (+0) |

**Damage Immunities** fire

**Condition Immunities** charmed, frightened, grappled, prone, restrained

**Senses** darkvision 60 ft., passive Perception 12

**Languages** understands the languages you speak

**Challenge** —

**Proficiency Bonus (PB)** equals your bonus

#### Actions

**Flame Seed.** *Ranged Weapon Attack:* your spell attack modifier to hit, range 60 ft., one target you can see. *Hit:* 1d6 + PB fire damage.

**Fiery Teleportation.** The spirit and each willing creature of your choice within 5 feet of it teleport up to 15 feet to unoccupied spaces you can see. Then each creature within 5 feet of the space that the spirit left must succeed on a Dexterity saving throw against your spell save DC or take 1d6 + PB fire damage.'''
NOTES={
 'Mastermind':(11,15,'Oh, please. If anyone is a mastermind around here, it’s me. You’re like a master doofus or a master dummy. No, you are!'),
 'Swashbuckler':(59,62,'What’s a swashbuckler? Do you swash buckles or buckle swashes? You can’t tell me you don’t think that word is funny.'),
 'Circle Of Spores':(0,4,'I’m an avid collector of spores, molds, and fungi—my most prized find being a sapiens zuggtmata from the depths of Mount Zogon. I wouldn’t want it steering a corpse around and touching my stuff, though. —Tasha'),
 'Circle Of Stars':(0,3,'What about the dark places between the stars? Don’t you realize that’s where the good stuff is? —Tasha'),
 'Circle Of Wildfire':(0,3,'I can’t tell you how many times I’ve burned everything to the ground and started over. —Tasha'),
 'Phantom':(0,4,'Collecting the souls of your defeated foes in everyday objects—what a good idea. Though, I’d probably need an encyclopedia to hold all my anti-admirers. —Tasha'),
 'Soulknife':(0,3,'I also have the ability to manifest my thoughts in ways that cut people. I call this power ... words. —Tasha'),
}
CAPTIONS={
 'Circle O F The Shepherd':{35},
 'Circle Of Spores':{53,54,55,109,110}, 'Circle Of Stars':{103},
 'Circle Of Wildfire':{23,24,121}, 'Phantom':{97,98}, 'Soulknife':{11,12,91},
}


def main():
    ledger=load(private=True)
    for book in ['XGtE','TCoE']:
        source=rules.Source(book)
        entries=json.loads((ROOT/f'private/reference/source-review/{book}-subclass-ocr-comparison.json').read_text(encoding='utf8'))
        for entry in entries:
            record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
            assert record['kind']=='subclass'
            name=entry['name'];rows=copy.deepcopy(entry['rows']);omit=set(CAPTIONS.get(name,set()));insert={}
            canonical={'Circle O F The Shepherd':'Circle of the Shepherd'}.get(name,name.replace(' Of ',' of '))
            if name in FEATURES:
                first,last,features=FEATURES[name]
                levels=['2nd','6th','10th','14th'] if name.startswith('Circle') else ['3rd','9th','13th','17th']
                insert[first]=s.table(canonical+' Features',['Druid Level' if name.startswith('Circle') else 'Rogue Level','Feature'],list(zip(levels,features)))
                omit.update(range(first,last))
            if name=='Circle Of Spores':
                insert[35]=s.table('Circle of Spores Spells',['Druid Level','Spells'],list(zip(['2nd','3rd','5th','7th','9th'],
                    ['chill touch','blindness/deafness, gentle repose','animate dead, gaseous form','blight, confusion','cloudkill, contagion'])))
                omit.update(range(35,42))
            if name=='Circle Of Stars':
                insert[39]=s.table('Star Map',['d6','Map Form'],list(enumerate([
                    'A scroll covered with depictions of constellations','A stone tablet with fine holes drilled through it',
                    'A speckled owlbear hide, tooled with raised marks','A collection of maps bound in an ebony cover',
                    'A crystal that projects starry patterns when placed before a light','Glass disks that depict constellations'],1)))
                omit.update(range(39,48))
            if name=='Circle Of Wildfire':
                insert[25]=s.table('Circle of Wildfire Spells',['Druid Level','Spells'],list(zip(['2nd','3rd','5th','7th','9th'],
                    ['burning hands, cure wounds','flaming sphere, scorching ray','plant growth, revivify','aura of life, fire shield','flame strike, mass cure wounds'])))
                omit.update(range(25,32));insert[52]=PANEL;omit.update(range(52,74))
            if name in NOTES:
                first,last,note=NOTES[name];insert[first]='> '+note;omit.update(range(first,last))
            headings={rules.key(h):h for h in re.findall(r'(?m)^#### (.*)$',record['body'])}
            for h in [*sum([v[2] for v in FEATURES.values()],[]),'Symbiotic Entity','Fungal Infestation','Spreading Spores','Fungal Body',
                      'Star Map','Starry Form','Cosmic Omen','Twinkling Constellations','Full of Stars','Circle Spells','Halo of Spores',
                      'Summon Wildfire Spirit','Enhanced Bond','Cauterizing Flames','Blazing Revival','Whispers of the Dead','Wails from the Grave',
                      'Tokens of the Departed','Ghost Walk','Death’s Friend','Psionic Power','Psychic Blades','Soul Blades','Psychic Veil','Rend Mind',
                      'Master of Intrigue','Master of Tactics','Speech of the Woods','Spirit Totem','Ear for Deceit','Eye for Detail','Insightful Fighting',
                      'Skirmisher','Survivalist','Fancy Footwork','Rakish Audacity']:
                headings[rules.key(h)]=h
            output=[]
            for index,row in enumerate(rows):
                if index in insert:output.append(dict(rendered=insert[index]))
                if index in omit:continue
                row['text']=s.subclasses.normalize(row['text'])
                if name=='Inquisitive' and index==16:row['text']=row['text'].replace('de.','de-')
                if rules.key(row['text']) in headings:
                    output.append(dict(rendered='#### '+headings[rules.key(row['text'])]));continue
                output.append(row)
            body=rules.markdown(output)
            for old,new in {'com mand':'command','flam ing':'flaming','Such as when':'such as when',
                            'l d6':'1d6','ld6':'1d6','Id6':'1d6'}.items():body=body.replace(old,new)
            native=source.span(tuple(entry['start']),tuple(entry['end']))
            missing=[r for r in native[1:] if re.search('[A-Za-z0-9]',r['text']) and not any(
                o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
            assert all(name=='Soulknife' and r['page']==65 and r['text']=='jl' for r in missing),(name,missing)
            provenance=copy.deepcopy(record['provenance'])
            provenance['corrections'].append('Complete subclass wording and every progression/spell/map table cell checked on full source page images; handwritten notes transcribed from images, illustration captions and artist credits excluded.')
            pages=sorted({r['page'] for r in rows})
            ledger['records'][record['id']]=proof(record,dict(name=canonical,body=body,sourcePages=pages,provenance=provenance),
                dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:'+book),
                'Independent complete image readings and full-page comparison of all subclass mechanics, tables, and notes.',
                ['All six Xanathar and five Tasha subclass entries compared with complete source pages; source line coverage checked.',
                 'All fourteen independent OCR discrepancies resolved on source crops; handwritten notes transcribed from the page images.',
                 'Six four-row feature progressions, both five-row circle spell tables, and all six Star Map forms rebuilt from image-checked cells.',
                 'Wildfire Spirit AC, level-scaled HP, ability scores, immunities, senses, proficiency bonus and both complete actions checked individually on p.40.',
                 'Supplied-printing feature levels, quantities, ranges, dice, rest recovery and companion commands retained.'])
            print(book,canonical)
        if book=='TCoE':
            file=ROOT/'private/content/rules-import/wildfire-spirit-rules-tcoe-2014.json'
            record=baseline(json.loads(file.read_text(encoding='utf8')))
            ledger['records'][record['id']]=proof(record,dict(body=PANEL),
                dict(book=book,sha256=source.hash,pages=[40],url='local-source:TCoE'),
                'Every stat-panel field and both complete actions checked directly on the p.40 source image.',
                ['AC13, HP5+five times druid level, both speeds, all six scores/modifiers, immunity lists, senses, languages, CR and PB checked.',
                 'Flame Seed range60, 1d6+PB and Fiery Teleportation fifteen-foot movement, five-foot areas and save/1d6+PB checked.'])
    save(ledger,private=True)


if __name__=='__main__':main()
