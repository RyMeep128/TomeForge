"""Prepare class prose and expose coverage gaps separately from progression tables."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclasses.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.ocr.rules

STARTS = {
 'Barbarian': (12, 'Light armor, medium armor, shields','Simple weapons, martial weapons','None','Strength, Constitution','Choose two from Animal Handling, Athletics, Intimidation, Nature, Perception, and Survival',
   ['(a) a greataxe or (b) any martial melee weapon','(a) two handaxes or (b) any simple weapon','An explorer’s pack and four javelins']),
 'Bard': (8,'Light armor','Simple weapons, hand crossbows, longswords, rapiers, shortswords','Three musical instruments of your choice','Dexterity, Charisma','Choose any three',
   ['(a) a rapier, (b) a longsword, or (c) any simple weapon','(a) a diplomat’s pack or (b) an entertainer’s pack','(a) a lute or (b) any other musical instrument','Leather armor and a dagger']),
 'Cleric': (8,'Light armor, medium armor, shields','All simple weapons','None','Wisdom, Charisma','Choose two from History, Insight, Medicine, Persuasion, and Religion',
   ['(a) a mace or (b) a warhammer (if proficient)','(a) scale mail, (b) leather armor, or (c) chain mail (if proficient)','(a) a light crossbow and 20 bolts or (b) any simple weapon','(a) a priest’s pack or (b) an explorer’s pack','A shield and a holy symbol']),
 'Druid': (8,'Light armor, medium armor, shields (druids will not wear armor or use shields made of metal)','Clubs, daggers, darts, javelins, maces, quarterstaffs, scimitars, sickles, slings, spears','Herbalism kit','Intelligence, Wisdom','Choose two from Arcana, Animal Handling, Insight, Medicine, Nature, Perception, Religion, and Survival',
   ['(a) a wooden shield or (b) any simple weapon','(a) a scimitar or (b) any simple melee weapon','Leather armor, an explorer’s pack, and a druidic focus']),
 'Fighter': (10,'All armor, shields','Simple weapons, martial weapons','None','Strength, Constitution','Choose two skills from Acrobatics, Animal Handling, Athletics, History, Insight, Intimidation, Perception, and Survival',
   ['(a) chain mail or (b) leather, longbow, and 20 arrows','(a) a martial weapon and a shield or (b) two martial weapons','(a) a light crossbow and 20 bolts or (b) two handaxes','(a) a dungeoneer’s pack or (b) an explorer’s pack']),
 'Monk': (8,'None','Simple weapons, shortswords','Choose one type of artisan’s tools or one musical instrument','Strength, Dexterity','Choose two from Acrobatics, Athletics, History, Insight, Religion, and Stealth',
   ['(a) a shortsword or (b) any simple weapon','(a) a dungeoneer’s pack or (b) an explorer’s pack','10 darts']),
 'Paladin': (10,'All armor, shields','Simple weapons, martial weapons','None','Wisdom, Charisma','Choose two from Athletics, Insight, Intimidation, Medicine, Persuasion, and Religion',
   ['(a) a martial weapon and a shield or (b) two martial weapons','(a) five javelins or (b) any simple melee weapon','(a) a priest’s pack or (b) an explorer’s pack','Chain mail and a holy symbol']),
 'Ranger': (10,'Light armor, medium armor, shields','Simple weapons, martial weapons','None','Strength, Dexterity','Choose three from Animal Handling, Athletics, Insight, Investigation, Nature, Perception, Stealth, and Survival',
   ['(a) scale mail or (b) leather armor','(a) two shortswords or (b) two simple melee weapons','(a) a dungeoneer’s pack or (b) an explorer’s pack','A longbow and a quiver of 20 arrows']),
 'Rogue': (8,'Light armor','Simple weapons, hand crossbows, longswords, rapiers, shortswords','Thieves’ tools','Dexterity, Intelligence','Choose four from Acrobatics, Athletics, Deception, Insight, Intimidation, Investigation, Perception, Performance, Persuasion, Sleight of Hand, and Stealth',
   ['(a) a rapier or (b) a shortsword','(a) a shortbow and quiver of 20 arrows or (b) a shortsword','(a) a burglar’s pack, (b) a dungeoneer’s pack, or (c) an explorer’s pack','Leather armor, two daggers, and thieves’ tools']),
 'Sorcerer': (6,'None','Daggers, darts, slings, quarterstaffs, light crossbows','None','Constitution, Charisma','Choose two from Arcana, Deception, Insight, Intimidation, Persuasion, and Religion',
   ['(a) a light crossbow and 20 bolts or (b) any simple weapon','(a) a component pouch or (b) an arcane focus','(a) a dungeoneer’s pack or (b) an explorer’s pack','Two daggers']),
 'Warlock': (8,'Light armor','Simple weapons','None','Wisdom, Charisma','Choose two skills from Arcana, Deception, History, Intimidation, Investigation, Nature, and Religion',
   ['(a) a light crossbow and 20 bolts or (b) any simple weapon','(a) a component pouch or (b) an arcane focus','(a) a scholar’s pack or (b) a dungeoneer’s pack','Leather armor, any simple weapon, and two daggers']),
 'Wizard': (6,'None','Daggers, darts, slings, quarterstaffs, light crossbows','None','Intelligence, Wisdom','Choose two from Arcana, History, Insight, Investigation, Medicine, and Religion',
   ['(a) a quarterstaff or (b) a dagger','(a) a component pouch or (b) an arcane focus','(a) a scholar’s pack or (b) an explorer’s pack','A spellbook']),
}


def starting_features(name):
    die,armor,weapons,tools,saves,skills,equipment=STARTS[name]
    return '\n\n'.join(['#### Hit Points',f'**Hit Dice:** 1d{die} per {name.lower()} level',
        f'**Hit Points at 1st Level:** {die} + your Constitution modifier',
        f'**Hit Points at Higher Levels:** 1d{die} (or {die//2+1}) + your Constitution modifier per {name.lower()} level after 1st',
        '#### Proficiencies',f'**Armor:** {armor}',f'**Weapons:** {weapons}',f'**Tools:** {tools}',
        f'**Saving Throws:** {saves}',f'**Skills:** {skills}','#### Equipment',
        'You start with the following equipment, in addition to the equipment granted by your background:',
        '\n'.join('- '+line for line in equipment)])


def main():
    source=rules.Source('PHB-2014')
    entries=json.loads((ROOT/'private/reference/source-review/phb-class-ocr-comparison.json').read_text(encoding='utf8'))
    bounds=json.loads((ROOT/'private/reference/source-review/phb-class-table-bounds.json').read_text())
    candidates=[]
    for entry in entries:
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        rows=copy.deepcopy(entry['rows']);bound=bounds[entry['name']]
        def inside(r): return r['page']==bound['page'] and r['y']<bound['bottom'] and (bound['wide'] or r['col']==0)
        output=[];inserted=False
        public=json.loads((ROOT/'library/imported/official-srd/rules'/(entry['name'].lower()+'-class-srd51-2014.json')).read_text(encoding='utf8'))
        table=re.search(r'(?m)^\|.*(?:\n\|.*)*',public['body'])[0].replace('Ki---Empowered','Ki-Empowered')
        if entry['name']=='Wizard':table=table.replace('Signature Spells','Signature Spell')
        small_tables = {'Cleric':(236,243), 'Druid':(214,221), 'Sorcerer':(241,249)}
        sidebars = {'Druid':(156,174), 'Wizard':(141,184), 'Warlock':(310,334)}
        sidebar=[]
        hit_start=next(i for i,r in enumerate(rows) if r['text']=='HIT POINTS')
        equipment_start=next(i for i,r in enumerate(rows) if r['text']=='EQUIPMENT')
        equipment_end=next(i for i in range(equipment_start+1,len(rows)) if rows[i]['text'].isupper())
        for index,r in enumerate(rows):
            if inside(r):
                if not inserted:output.append(dict(rendered='#### The '+entry['name']+'\n\n'+table));inserted=True
                continue
            if hit_start<=index<equipment_end:
                if index==hit_start:output.append(dict(rendered=starting_features(entry['name']),**{k:r[k] for k in ['page','col','y']}))
                continue
            if entry['name'] in small_tables:
                first,last=small_tables[entry['name']]
                if first<=index<last:
                    if index==first:
                        match=list(re.finditer(r'(?m)^\|.*(?:\n\|.*)*',public['body']))[1]
                        title={'Cleric':'Destroy Undead','Druid':'Beast Shapes','Sorcerer':'Creating Spell Slots'}[entry['name']]
                        output.append(dict(rendered='#### '+title+'\n\n'+match[0]))
                    continue
            r['text']=s.normalize(r['text']).replace('chapter l1','chapter 11').replace('IST LEVEL','1ST LEVEL').replace('ISTLEVEL','1ST LEVEL')
            r['text']=r['text'].replace('chariatan','charlatan').replace('Thc monks','The monks').replace('threc','three')
            if entry['name']=='Fighter' and index==132:r['text']='• (a) a dungeoneer’s pack or (b) an explorer’s pack'
            if entry['name'] in sidebars and sidebars[entry['name']][0]<=index<sidebars[entry['name']][1]:
                sidebar.append(r);continue
            output.append(r)
        # These two complete sentences were absent from both image OCR models.
        additions={'Bard':(53,0,587.8818359375,'reach 3rd level in this class, you can learn one new spell'),
                   'Druid':(66,1,160.2808074951172,'spells requires time spent in prayer and meditation: at')}
        if entry['name'] in additions:
            page,col,y,text=additions[entry['name']]
            native=next(r for r in source.page(page) if r['col']==col and abs(r['y']-y)<1)
            output.append(dict(native,text=text))
        # Re-establish page/column order after restoring omitted lines; rendered
        # tables retain the position of the first source row they replace.
        for r in output:
            if 'rendered' in r:
                if r['rendered'].startswith('#### The '):r.update(page=bound['page'],col=0,y=0)
                elif 'page' not in r:
                    original=rows[small_tables[entry['name']][0]]
                    r.update({k:original[k] for k in ['page','col','y']})
        output.sort(key=lambda r:(r['page'],r['col'],r['y']))
        if sidebar:output.append(dict(rendered=rules.markdown(sidebar)))
        missing=[]
        for r in source.span(tuple(entry['start']),tuple(entry['end']))[1:]:
            if inside(r) or not re.search('[A-Za-z0-9]',r['text']):continue
            if any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows[hit_start:equipment_end]):continue
            if any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in sidebar):continue
            if entry['name'] in small_tables:
                first,last=small_tables[entry['name']]
                if any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows[first:last]):continue
            if not any(o.get('page')==r['page'] and o.get('col')==r['col'] and abs(o['y']-r['y'])<9 for o in output):
                missing.append(r)
        candidate=dict(id=entry['id'],name=entry['name'],rows=output,missing=missing,body=rules.markdown(output))
        candidates.append(candidate)
        print(entry['name'],len(output),'lines;',len(missing),'uncovered')
        for r in missing:print(r['page'],r['col'],r['y'],r['text'])
    (ROOT/'private/reference/source-review/phb-class-candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


if __name__=='__main__':main()
