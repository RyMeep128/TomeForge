"""Finalize independently compared handbook supplement spells and Tiny Servant panel."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,load,save,proof
spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-srd-spells.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)


def clean(text):
    text=re.sub(r'\bdam[. -]+age\b','damage',text)
    text=re.sub(r'\bmax[ -]+imum\b','maximum',text)
    text=re.sub(r'\bprofi[ -]+ciency\b','proficiency',text)
    text=re.sub(r'\bcrea[ -]+ture\b','creature',text)
    text=re.sub(r'\bDex[ -]+terity\b','Dexterity',text)
    text=text.replace('af ter','after').replace('of ten','often')
    return text


def main():
    entries=json.loads((ROOT/'private/reference/source-review/supplement-spell-candidates.json').read_text(encoding='utf8'))
    assert len(entries)==115 and all(e['candidate'] is not None and not e['missing'] for e in entries)
    ledger=load(private=True);results=[]
    for entry in entries:
        record=json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8'))
        candidate=copy.deepcopy(entry['candidate'])
        names={'C Reate Homunculus':'Create Homunculus','Crown Of Star S':'Crown of Stars','D Anse Macabre':'Danse Macabre','F Ind G Re At Er Steed':'Find Greater Steed','I Nvu Lnerability':'Invulnerability','Maddening D Arkness':'Maddening Darkness'}
        candidate['name']=names.get(candidate['name'],candidate['name'])
        candidate['name']=' '.join(w.lower() if i and w.lower() in ['of','the','and'] else w for i,w in enumerate(candidate['name'].split()))
        candidate['description']=clean(candidate['description']);candidate['higherLevel']=clean(candidate['higherLevel'])
        if entry['name']=='Chaos Bolt':
            t=s.table(['d8','Damage Type'],[[str(i+1),name] for i,name in enumerate(['Acid','Cold','Fire','Force','Lightning','Poison','Psychic','Thunder'])])
            candidate['description'],count=re.subn(r'd8 Damage Type.*?Thunder',lambda _:t,candidate['description'],count=1,flags=re.S);assert count==1
        if entry['name']=='Summon Lesser Demons':
            t=s.table(['d6','Demons Summoned'],[['1–2','Two demons of challenge rating 1 or lower'],['3–4','Four demons of challenge rating 1/2 or lower'],['5–6','Eight demons of challenge rating 1/4 or lower']])
            candidate['description'],count=re.subn(r'd6 Demons Summoned.*?5[-–]6 Eight.*?lower',lambda _:t,candidate['description'],count=1,flags=re.S);assert count==1
        if entry['name']=='Tiny Servant':
            candidate['sourcePages']=[168,169]
            candidate['description']="""You touch one Tiny, nonmagical object that isn't attached to another object or a surface and isn't being carried by another creature. The target animates and sprouts little arms and legs, becoming a creature under your control until the spell ends or the creature drops to 0 hit points. See the stat block for its statistics.

As a bonus action, you can mentally command the creature if it is within 120 feet of you. (If you control multiple creatures with this spell, you can command any or all of them at the same time, issuing the same command to each one.) You decide what action the creature will take and where it will move during its next turn, or you can issue a simple, general command, such as to fetch a key, stand watch, or stack some books. If you issue no commands, the servant does nothing other than defend itself against hostile creatures. Once given an order, the servant continues to follow that order until its task is complete.

When the creature drops to 0 hit points, it reverts to its original form, and any remaining damage carries over to that form."""
            candidate['higherLevel']='When you cast this spell using a spell slot of 4th level or higher, you can animate two additional objects for each slot level above 3rd.'
        if entry['name']=='Toll the Dead':
            candidate['description']=candidate['description'].replace('5th level2d8 or2d12,11th level (3d8 or3d12,','5th level (2d8 or 2d12), 11th level (3d8 or 3d12),')
        pages=sorted(set(r['page'] for r in entry['rows']))
        if entry['name']=='Tiny Servant':pages=[168,169]
        candidate['sourcePages']=pages
        note='Complete independent image readings compared line-by-line, source-row coverage checked, disputed metadata/dice and missing lines resolved against source page images.'
        if note not in candidate['provenance']['corrections']:candidate['provenance']['corrections'].append(note)
        patch={k:v for k,v in candidate.items() if k not in ['id','kind','edition','reviewStatus','reviewEvidence'] and v!=record.get(k)}
        ledger['records'][record['id']]=proof(record,patch,dict(book=entry['book'],sha256=record['provenance']['revision'],pages=pages,url='local-source:'+entry['book']),
            'Two independent image OCR readings, full source-row coverage, and source-image resolution of disputed text and table cells.',
            ['2019 XGtE and 453 TCoE lines agreed between recognizers; fifteen additional lines matched embedded text; all ten remaining reading disagreements inspected on source image crops.',
             'Compared every metadata field; material delimiters, costs and Infestation’s verbal component checked on source images.',
             'Chaos Bolt’s eight damage types and Summon Lesser Demons’ three quantity/CR rows individually checked and reconstructed.',
             'Control Winds’ omitted vertical-jump line restored from p.152; Summon Beast’s upcasting text retained despite an earlier illustration caption.',
             'Tiny Servant’s p.169 commands and upcasting continuation restored to the spell; its complete stat block retained separately.',
             'Removed illustration captions and artist credit text; retained full source wording and corrected malformed spell titles without changing IDs.'])
        results.append(dict(id=record['id'],book=entry['book'],pages=pages,changedFields=sorted(patch)))
    ident='tiny-servant-rules-xgte-2014';record=json.loads((ROOT/'private/content/rules-import'/(ident+'.json')).read_text(encoding='utf8'))
    body="""*Tiny construct, unaligned*

**Armor Class** 15 (natural armor)  
**Hit Points** 10 (4d4)  
**Speed** 30 ft., climb 30 ft.

| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 4 (−3) | 16 (+3) | 10 (+0) | 2 (−4) | 10 (+0) | 1 (−5) |

**Damage Immunities** poison, psychic  
**Condition Immunities** blinded, charmed, deafened, exhaustion, frightened, paralyzed, petrified, poisoned  
**Senses** blindsight 60 ft. (blind beyond this radius), passive Perception 10  
**Languages** —

#### Actions

**Slam.** *Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 5 (1d4 + 3) bludgeoning damage."""
    ledger['records'][ident]=proof(record,dict(body=body),dict(book='XGtE',sha256=record['provenance']['revision'],pages=[169],url='local-source:XGtE'),
        'Complete source-image comparison of the Tiny Servant stat panel.',
        ['All six ability scores/modifiers, AC, HP/dice, speeds, immunities, senses, languages and full Slam attack checked on p.169.',
         'Command/upcasting continuation relocated into the enclosing spell instead of leaving it inside the stat panel.'])
    save(ledger,private=True)
    (ROOT/'private/reference/source-review/supplement-spell-review.json').write_text(json.dumps(dict(reviewed=115,entries=results),indent=2)+'\n',encoding='utf8')
    print('Reviewed 115 supplement spells and the complete Tiny Servant stat panel.')


if __name__=='__main__':main()
