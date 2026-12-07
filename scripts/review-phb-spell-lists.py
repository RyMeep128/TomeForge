"""Read PHB's four-column printed spell lists independently of bookmark metadata."""
import copy
import importlib.util
import json
import re
from collections import defaultdict
from source_review import ROOT,baseline,load,save,proof,apply

spec=importlib.util.spec_from_file_location('prose',ROOT/'scripts/review-phb-rules.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
rules=p.rules


def extract(source):
    result={};current=None;level=None;pending='';pages=defaultdict(set)
    # The embedded scan text confuses lower-case l and capital I consistently.
    key=lambda t:re.sub('[^a-z0-9]','',t.lower().replace('i','l'))
    inventory=json.loads((ROOT/'private/reference/core-content-inventory.json').read_text(encoding='utf8'))
    entries=inventory.get('entries',inventory) if isinstance(inventory,dict) else inventory
    names={key(e['name']):e['name'] for e in entries if e['kind']=='spell' and e['source']['book']=='PHB-2014'}
    names[key('Destructive Smite')]='Destructive Smite'  # printed list name; description is Destructive Wave
    names[key('Trap the Soul')]='Trap the Soul'  # printed list has no separate spell description
    for page in range(207,212):
        words=source.doc[source.sheet(page)].get_text('words')
        for col,(left,right) in enumerate([(0,160),(160,285),(285,410),(410,600)]):
            if page==211 and col>=2:continue
            lines=[]
            for w in sorted([w for w in words if left<=w[0]<right and 30<w[1]<735],key=lambda w:(round(w[1]/3),w[0])):
                group=next((g for g in lines[-3:] if abs(g[0]-w[1])<3),None)
                if group is None:group=[w[1],[]];lines.append(group)
                group[1].append(w)
            for y,parts in sorted(lines):
                if page==207 and col==1 and y<150:continue  # chapter introduction spans two columns
                text=' '.join(w[4] for w in sorted(parts,key=lambda w:w[0]))
                text=text.replace(')ump','Jump')
                text=text.replace('BlindnessjDeafness','Blindness/Deafness').replace('EnlargejReduce','Enlarge/Reduce')
                if text=='ereation':text='Creation'
                for old,new in [('Tentades','Tentacles'),('Privale','Private'),('Sanelum','Sanctum'),('Oliluke','Otiluke'),('Resilienl','Resilient'),('Phanlasmal','Phantasmal'),('Slone','Stone'),('Sloneskin','Stoneskin')]:text=text.replace(old,new)
                for old,new in [('Loeale Crealure','Locate Creature'),('Failhful','Faithful')]:text=text.replace(old,new)
                if page==211:
                    for old,new in [('Animale','Animate'),('Objeels','Objects'),('Elemenlal','Elemental'),('Conlael','Contact'),('Olher','Other'),('Crealion','Creation'),('Dominale','Dominate'),('Monsler','Monster'),('Telepalhie','Telepathic'),('Serying','Scrying'),('Teleporlalion','Teleportation')]:text=text.replace(old,new)
                    for old,new in [('Areane Gale','Arcane Gate'),('Lighlning','Lightning'),('Dealh','Death'),('Conlingeney','Contingency'),('Creale','Create'),('Disinlegrale','Disintegrate'),('Inslanl','Instant'),('Eyebile','Eyebite'),('Flesh lo','Flesh to'),('Invulnerabilily','Invulnerability'),('Magie','Magic'),('Suggeslion','Suggestion'),('Earlh','Earth'),("0110'5 Irresislible","Otto's Irresistible"),('Wall oflee','Wall of Ice')]:text=text.replace(old,new)
                    for old,new in [('BiasI','Blast'),('Elherealness','Etherealness'),('Foreeeage','Forcecage'),('Areane','Arcane'),('Magnifieenl','Magnificent'),('Shifl','Shift'),('Prismalie','Prismatic'),('Projeel','Project'),('Gravily','Gravity'),('Sequesler','Sequester'),('Simulaerum','Simulacrum'),('Teleporl','Teleport')]:text=text.replace(old,new)
                    for old,new in [('Anlimagie','Antimagic'),('Anlipalhy/Sympalhy','Antipathy/Sympathy'),('Conlrol','Control'),('Wealher','Weather'),('Ineendiary','Incendiary'),('Slun','Stun'),('Sunbursl','Sunburst'),('Telepalhy','Telepathy'),('lhe Soul','the Soul')]:text=text.replace(old,new)
                    for old,new in [('Aslral','Astral'),('Foresighl','Foresight'),('Gale','Gate'),('Imprisonmenl','Imprisonment'),('Meleor','Meteor'),('Shapeehange','Shapechange'),('Slop','Stop')]:text=text.replace(old,new)
                for old,new in [('Shalter','Shatter'),('Pattem','Pattern'),('ODor','Door'),('Olto','Otto'),('Cirele','Circle'),('AntipathyjSympathy','Antipathy/Sympathy')]:text=text.replace(old,new)
                title=re.fullmatch(r'(BARD|CLERIC|DRUID|PALADIN|RANGER|SORCERER|WARLOCK|WIZARD) SPELLS',text)
                if title:
                    assert not pending,(current,pending)
                    current=title[1].title();result[current]=defaultdict(list);level=None;continue
                if current is None:continue
                level_match=re.fullmatch(r'([1-9IlO0][A-Za-z]{0,2}) LEVEL',text,re.I)
                if 'CANTRIPS' in text or level_match:
                    assert not pending,(current,pending)
                    level=0 if 'CANTRIPS' in text else int(level_match[1][0].replace('I','1').replace('l','1'))
                    continue
                if level is None:continue
                candidate=(pending+' '+text).strip();canonical=names.get(key(candidate))
                if canonical:
                    result[current][level].append(canonical);pending='';pages[current].add(page)
                else:pending=candidate
    assert not pending,pending
    return result,pages


def main():
    source=rules.Source('PHB-2014');lists,pages=extract(source)
    ledger=load(private=True)
    expected={'Bard':[11,21,22,16,8,16,7,10,5,4],'Cleric':[7,15,17,20,8,13,10,8,4,4],
        'Druid':[8,16,18,13,16,14,9,5,7,4],'Paladin':[15,8,10,6,6],'Ranger':[13,13,11,5,4],
        'Sorcerer':[16,20,24,20,10,11,10,8,5,5],'Warlock':[9,11,12,12,4,4,8,4,5,5],
        'Wizard':[16,30,34,29,23,23,20,15,14,12]}
    inventory=json.loads((ROOT/'private/reference/core-content-inventory.json').read_text(encoding='utf8'))['entries']
    records={r['id']:r for folder in ['library/imported/open5e/spells','private/content/rules-import']
             for file in (ROOT/folder).glob('*.json') for r in [json.loads(file.read_text(encoding='utf8'))] if r['kind']=='spell'}
    levels={rules.key(e['name']):records[e['recordId']]['level'] for e in inventory if e['kind']=='spell' and e.get('recordId') in records}
    levels.update({rules.key('Destructive Smite'):5,rules.key('Trap the Soul'):8})
    for name,groups in lists.items():
        assert [len(ns) for ns in groups.values()]==expected[name]
        assert len(set(sum(groups.values(),[])))==sum(map(len,groups.values()))
        for level,names in groups.items():
            for n in names:assert levels[rules.key(n)]==level,(name,n,level,levels[rules.key(n)])
        file=ROOT/'private/content/rules-import'/(name.lower()+'-spell-list-rules-phb-2014.json')
        record=baseline(json.loads(file.read_text(encoding='utf8')))
        body='\n\n'.join('#### '+('Cantrips' if level==0 else f'Level {level}')+'\n\n'+'\n'.join('- '+n for n in names) for level,names in groups.items())
        if name=='Paladin':body+='\n\n*This printing lists “Destructive Smite”; its spell description is titled “Destructive Wave.”*'
        if name=='Wizard':body+='\n\n*This printing lists “Trap the Soul” at 8th level but contains no separate spell description under that name.*'
        print(name,{level:len(names) for level,names in groups.items()})
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Rebuilt from complete printed four-column class lists rather than incomplete PDF bookmark memberships. Preserved PHB proper names and ritual spells; every name checked against the source images.')
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=sorted(pages[name]),provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=sorted(pages[name]),url='local-source:PHB-2014'),
            'Independent four-column text-geometry reconstruction checked against all five printed class-list page images.',
            ['All spell names and level boundaries checked, including ritual spells omitted by bookmark-based membership.',
             'Wrapped proper names and multi-line Protection from Evil and Good entries rejoined before library resolution.'])
        output=apply(record,ledger['records']);save(ledger,private=True)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    file=ROOT/'private/content/rules-import/spells-rules-phb-2014.json'
    record=baseline(json.loads(file.read_text(encoding='utf8')))
    body='This chapter describes the most common spells in the worlds of Dungeons & Dragons. The chapter begins with the spell lists of the spellcasting classes. The remainder contains spell descriptions, presented in alphabetical order by the name of the spell.'
    provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Chapter introduction separated from the eight independently reusable class spell lists; decorative initial T restored from the complete source image.')
    ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=[207],provenance=provenance),
        dict(book=source.book,sha256=source.hash,pages=[207],url='local-source:PHB-2014'),
        'Complete chapter-introduction source-image comparison with class lists retained as separate reviewed entries.',
        ['All three introductory sentences checked directly against the printed page.',
         'All eight class lists retained separately without duplicating the entire list chapter in this introduction.'])
    output=apply(record,ledger['records']);save(ledger,private=True)
    file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


if __name__=='__main__':main()
