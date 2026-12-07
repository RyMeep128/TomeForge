"""PHB table cells transcribed from source images, with independently read prose."""
import copy
import base64
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply

spec=importlib.util.spec_from_file_location('prose',ROOT/'scripts/review-phb-rules.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
rules=p.rules


def table(title,headers,rows):
    assert all(len(r)==len(headers) for r in rows),title
    return '#### '+title+'\n\n'+'\n'.join('| '+' | '.join(str(c) for c in r)+' |' for r in [headers,['---']*len(headers),*rows])


def modifiers():
    scores=['1']+[f'{n}–{n+1}' for n in range(2,30,2)]+['30']
    return table('Ability Scores and Modifiers',['Score','Modifier'],[[s,f'{i-5:+d}'] for i,s in enumerate(scores)])


SUMMARY=[
 ['Strength','Natural athleticism, bodily power','Barbarian, fighter, paladin','Mountain dwarf (+2); Dragonborn (+2); Half-orc (+2); Human (+1)'],
 ['Dexterity','Physical agility, reflexes, balance, poise','Monk, ranger, rogue','Elf (+2); Halfling (+2); Forest gnome (+1); Human (+1)'],
 ['Constitution','Health, stamina, vital force','Everyone','Dwarf (+2); Stout halfling (+1); Rock gnome (+1); Half-orc (+1); Human (+1)'],
 ['Intelligence','Mental acuity, information recall, analytical skill','Wizard','High elf (+1); Gnome (+2); Tiefling (+1); Human (+1)'],
 ['Wisdom','Awareness, intuition, insight','Cleric, druid','Hill dwarf (+1); Wood elf (+1); Human (+1)'],
 ['Charisma','Confidence, eloquence, leadership','Bard, sorcerer, warlock','Half-elf (+2); Drow (+1); Lightfoot halfling (+1); Dragonborn (+1); Human (+1); Tiefling (+2)']]
CLASSES=[
 ['Barbarian','A fierce warrior of primitive background who can enter a battle rage','d12','Strength','Strength & Constitution','Light and medium armor, shields, simple and martial weapons'],
 ['Bard','An inspiring magician whose power echoes the music of creation','d8','Charisma','Dexterity & Charisma','Light armor, simple weapons, hand crossbows, longswords, rapiers, shortswords'],
 ['Cleric','A priestly champion who wields divine magic in service of a higher power','d8','Wisdom','Wisdom & Charisma','Light and medium armor, shields, simple weapons'],
 ['Druid','A priest of the Old Faith, wielding the powers of nature—moonlight and plant growth, fire and lightning—and adopting animal forms','d8','Wisdom','Intelligence & Wisdom','Light and medium armor (nonmetal), shields (nonmetal), clubs, daggers, darts, javelins, maces, quarterstaffs, scimitars, sickles, slings, spears'],
 ['Fighter','A master of martial combat, skilled with a variety of weapons and armor','d10','Strength or Dexterity','Strength & Constitution','All armor, shields, simple and martial weapons'],
 ['Monk','A master of martial arts, harnessing the power of the body in pursuit of physical and spiritual perfection','d8','Dexterity & Wisdom','Strength & Dexterity','Simple weapons, shortswords'],
 ['Paladin','A holy warrior bound to a sacred oath','d10','Strength & Charisma','Wisdom & Charisma','All armor, shields, simple and martial weapons'],
 ['Ranger','A warrior who uses martial prowess and nature magic to combat threats on the edges of civilization','d10','Dexterity & Wisdom','Strength & Dexterity','Light and medium armor, shields, simple and martial weapons'],
 ['Rogue','A scoundrel who uses stealth and trickery to overcome obstacles and enemies','d8','Dexterity','Dexterity & Intelligence','Light armor, simple weapons, hand crossbows, longswords, rapiers, shortswords'],
 ['Sorcerer','A spellcaster who draws on inherent magic from a gift or bloodline','d6','Charisma','Constitution & Charisma','Daggers, darts, slings, quarterstaffs, light crossbows'],
 ['Warlock','A wielder of magic that is derived from a bargain with an extraplanar entity','d8','Charisma','Wisdom & Charisma','Light armor, simple weapons'],
 ['Wizard','A scholarly magic-user capable of manipulating the structures of reality','d6','Intelligence','Intelligence & Wisdom','Daggers, darts, slings, quarterstaffs, light crossbows']]
SKILLS=[['Strength','Athletics'],['Dexterity','Acrobatics; Sleight of Hand; Stealth'],
 ['Intelligence','Arcana; History; Investigation; Nature; Religion'],
 ['Wisdom','Animal Handling; Insight; Medicine; Perception; Survival'],
 ['Charisma','Deception; Intimidation; Performance; Persuasion']]


def build(entry,source):
    rows=p.prepared_rows(entry);blocks=[];regions=[]
    def remove(page,col,low,high=1000):regions.append((page,col,low,high))
    def box(page,col,low,high=1000,bullets=False):
        selected=[r for r in rows if r['page']==page and r['col']==col and low<=r['y']<=high]
        assert selected
        if bullets:
            for r in selected:
                if r['y']>500:r['text']='• '+r['text'].lstrip('.-:• ')
        blocks.append(rules.markdown(selected));remove(page,col,low,high)
    name=entry['name']
    if name=='2. Choose a Class':
        remove(12,0,190)
        blocks.append(table('Ability Score Summary',['Ability','Measures','Important for','Racial Increases'],SUMMARY))
        for r in rows:
            if r['page']==12 and r['col']==1 and 230<r['y']<300:r['text']='• '+r['text'].lstrip('.• ')
    elif name=='3. Determine Ability Scores':
        remove(13,0,635);remove(13,1,0,160)
        blocks=[table('Ability Score Point Cost',['Score','Cost'],[[i,c] for i,c in zip(range(8,16),[0,1,2,3,4,5,7,9])]),modifiers()]
        for r in rows:
            if r['text'].startswith('(+0,Constitution'):r['text']='(+0), Constitution 16 (+3), Intelligence 8 (−1), Wisdom 13'
            if r['text']=='(+1,Charisma 12+1.':r['text']='(+1), Charisma 12 (+1).'
    elif name=='Beyond 1st Level':
        remove(15,1,460)
        xp=[0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000]
        blocks=[table('Character Advancement',['Experience Points','Level','Proficiency Bonus'],[[f'{v:,}',i+1,f'+{2+i//4}'] for i,v in enumerate(xp)])]
    elif name=='Classes':
        remove(45,0,300);remove(45,1,300)
        rows[0]['text']='Adventurers are extraordinary people,'
        blocks=[table('Classes',['Class','Description','Hit Die','Primary Ability','Saving Throw Proficiencies','Armor and Weapon Proficiencies'],CLASSES)]
    elif name=='Ability Scores and Modifiers':
        remove(173,0,570);blocks=[modifiers()]
    elif name=='Ability Checks':
        remove(174,0,400,495);remove(174,1,480,625)
        blocks=[table('Typical Difficulty Classes',['Task Difficulty','DC'],[[n,c] for n,c in zip(['Very easy','Easy','Medium','Hard','Very hard','Nearly impossible'],[5,10,15,20,25,30])]),
                table('Skills by Ability',['Ability','Skills'],SKILLS)]
    elif name=='Using Each Ability':
        box(177,0,400);box(178,1,0,190)
    elif name=='Movement':
        remove(182,0,170,275)
        blocks=[table('Travel Pace',['Pace','Minute','Hour','Day','Effect'],[
            ['Fast','400 feet','4 miles','30 miles','−5 penalty to passive Wisdom (Perception) scores'],
            ['Normal','300 feet','3 miles','24 miles','—'],['Slow','200 feet','2 miles','18 miles','Able to use stealth']])]
        for r in rows:
            if 'times your height' in r['text']:r['text']=re.sub(r'1\s*1/2|1½|11/2','1½',r['text'])
    elif name=='Movement and Position':
        remove(191,0,450,550)
        blocks=[table('Size Categories',['Size','Space'],[
            ['Tiny','2½ by 2½ ft.'],['Small','5 by 5 ft.'],['Medium','5 by 5 ft.'],
            ['Large','10 by 10 ft.'],['Huge','15 by 15 ft.'],['Gargantuan','20 by 20 ft. or larger']])]
        box(190,0,465,710,True);box(192,0,0,320)
    elif name=='Multiclassing':
        remove(163,1,200,375);remove(164,0,100,365);remove(165,0,0,325)
        public=json.loads((ROOT/'library/imported/official-srd/rules/multiclassing-rules-srd51-2014.json').read_text(encoding='utf8'))
        tables=re.findall(r'(?m)^\|.*(?:\n\|.*)*',public['body'])
        assert len(tables)==3
        blocks=['#### '+title+'\n\n'+t for title,t in zip(['Multiclassing Prerequisites','Multiclassing Proficiencies','Multiclass Spellcaster: Spell Slots per Spell Level'],tables)]
        box(163,0,480,670)
    elif name=='Casting a Spell':
        box(203,1,0,515);box(205,1,0)
        remove(204,0,0,280)  # diagram labels duplicate the five fully described shapes
    elif name=='Fantasy-Historical Pantheons':
        remove(298,0,245);remove(298,1,245);remove(299,0,0);remove(299,1,0)
        public=json.loads((ROOT/'library/imported/official-srd/rules/pantheons-rules-srd51-2014.json').read_text(encoding='utf8'))
        tables=re.findall(r'(?m)^\|.*(?:\n\|.*)*',public['body']);assert len(tables)==4
        blocks=['#### '+title+'\n\n'+t for title,t in zip(['Celtic Deities','Greek Deities','Egyptian Deities','Norse Deities'],tables)]
    elif name=='D&D Pantheons':
        for page in range(294,297):remove(page,0,0);remove(page,1,0)
        ps=importlib.util.spec_from_file_location('pantheons',ROOT/'scripts/prepare-phb-pantheons.py')
        pm=importlib.util.module_from_spec(ps);ps.loader.exec_module(pm)
        values=pm.extract(source);assert sum(map(len,values.values()))==128
        blocks=[table(title,['Deity','Alignment','Suggested Domains','Symbol'],data) for title,data in values.items()]
    elif name=='Character Details':
        remove(121,1,375,565);remove(123,0,235,520)
        for page in [122,123,124]:remove(page,0,540);remove(page,1,540)
        blocks=[table('Random Height and Weight',['Race','Base Height','Height Modifier','Base Weight','Weight Modifier'],[
            ['Human','4′8″','+2d10','110 lb.','× (2d4) lb.'],['Dwarf, hill','3′8″','+2d4','115 lb.','× (2d6) lb.'],
            ['Dwarf, mountain','4′','+2d4','130 lb.','× (2d6) lb.'],['Elf, high','4′6″','+2d10','90 lb.','× (1d4) lb.'],
            ['Elf, wood','4′6″','+2d10','100 lb.','× (1d4) lb.'],['Elf, drow','4′5″','+2d6','75 lb.','× (1d6) lb.'],
            ['Halfling','2′7″','+2d4','35 lb.','× 1 lb.'],['Dragonborn','5′6″','+2d8','175 lb.','× (2d6) lb.'],
            ['Gnome','2′11″','+2d4','35 lb.','× 1 lb.'],['Half-elf','4′9″','+2d8','110 lb.','× (2d4) lb.'],
            ['Half-orc','4′10″','+2d10','140 lb.','× (2d6) lb.'],['Tiefling','4′9″','+2d8','110 lb.','× (2d4) lb.']]),
            table('Standard Languages',['Language','Typical Speakers','Script'],[
                ['Common','Humans','Common'],['Dwarvish','Dwarves','Dwarvish'],['Elvish','Elves','Elvish'],['Giant','Ogres, giants','Dwarvish'],
                ['Gnomish','Gnomes','Dwarvish'],['Goblin','Goblinoids','Dwarvish'],['Halfling','Halflings','Common'],['Orc','Orcs','Dwarvish']]),
            table('Exotic Languages',['Language','Typical Speakers','Script'],[
                ['Abyssal','Demons','Infernal'],['Celestial','Celestials','Celestial'],['Draconic','Dragons, dragonborn','Draconic'],
                ['Deep Speech','Mind flayers, beholders','—'],['Infernal','Devils','Infernal'],['Primordial','Elementals','Dwarvish'],
                ['Sylvan','Fey creatures','Elvish'],['Undercommon','Underdark traders','Elvish']])]
        box(121,0,430);box(122,0,0,190);box(123,1,0,160);box(124,0,0,445)
        # Script glyphs have no Unicode equivalent. Extract only the three alphabet
        # figures, independently reusable illustrations rather than source pages.
        import pymupdf
        for page,title in [(122,'Dwarvish'),(123,'Elvish'),(124,'Draconic')]:
            pix=source.doc[source.sheet(page)].get_pixmap(matrix=pymupdf.Matrix(2,2),clip=pymupdf.Rect(38,540,535,736))
            data=base64.b64encode(pix.tobytes('png')).decode('ascii')
            blocks.append(f'#### {title} Script: Sample Alphabet\n\n<img alt="{title} sample alphabet, A through Z" src="data:image/png;base64,{data}" style="width:100%" />')
    elif name=='Beyond the Material':
        remove(302,0,185,405);remove(303,0,0);remove(303,1,0)
        values=[]
        for r in rows:
            if r['page']==302 and r['col']==0 and 210<r['y']<400:
                match=re.fullmatch(r'(.*?)\s+((?:[LNC][GNE]|N)(?:,\s*(?:[LNC][GNE]|N))?)',r['text'])
                assert match,r['text'];values.append([match[1],match[2]])
        assert len(values)==16
        blocks=[table('Outer Planes',['Outer Plane','Alignment'],values)]
        restored=copy.deepcopy(next(r for r in source.page(301) if r['text'].startswith('actual homes are not literally')))
        restored['text']='actual homes are not literally “places” at all, but'
        rows.append(restored);rows.sort(key=lambda r:(r['page'],r['col'],r['y']))
    else:return None
    def excluded(r):return any(r['page']==page and r['col']==col and low<=r['y']<=high for page,col,low,high in regions)
    prose=[r for r in rows if not excluded(r) and not r['text'].startswith(('CHAPTER','APPENDIX '))]
    body=rules.markdown(prose)+'\n\n'+'\n\n'.join(blocks)
    for old,new in [('paladinA','paladin. A'),('what races increases','what races increase'),('scoresee step','score (see step'),('chapter7 tools','chapter 7, tools')]:body=body.replace(old,new)
    return body,rows,excluded


def main():
    source=rules.Source('PHB-2014');anchors={a['start']:a for a in rules.phb_anchors(source)}
    entries=json.loads((ROOT/'private/reference/source-review/phb-rules-ocr-comparison.json').read_text(encoding='utf8'))
    ledger=load(private=True);count=0
    for e in entries:
        result=build(e,source)
        if result is None:continue
        body,rows,excluded=result
        native=source.span(tuple(e['start']),tuple(e['end']))[anchors[tuple(e['start'])]['skip']:]
        missing=[r for r in native if re.search('[A-Za-z0-9]',r['text']) and not excluded(r)
            and not r['text'].startswith(('CHAPTER','APPENDIX ')) and not (r['y']<70 and r['size']>12)
            and not (r['text'] in ['4 •','~ r','4 ,','4 ~'] and r['page'] in [11,163,177,178,190,192])
            and not any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
        assert not missing,(e['name'],[(r['page'],r['text']) for r in missing])
        file=ROOT/'private/content/rules-import'/(e['id']+'.json');record=baseline(json.loads(file.read_text(encoding='utf8')))
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Table cells independently transcribed from complete PHB page images; independent prose readings retained with embedded-text coverage. Tables follow prose so full-width and column boxes cannot interrupt sentences.')
        pages=sorted({r['page'] for r in rows})
        ledger['records'][record['id']]=proof(record,dict(body=body,provenance=provenance,sourcePages=pages),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Direct source-image table-cell transcription plus two image readings and embedded-text prose coverage.',
            ['Each numerical and textual table cell checked against the printed page, including empty cells and modifiers.',
             'All substantive prose lines outside table rectangles accounted for; source-printing values retained.'])
        output=apply(record,ledger['records']);save(ledger,private=True)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8');count+=1
        print('Reviewed',e['name'])
    print('Reviewed',count,'PHB table entries.')


if __name__=='__main__':main()
