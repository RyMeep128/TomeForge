"""Independent PHB prose review; numerical tables have a separate review stage."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclasses.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.ocr.rules
TABLES={'2. Choose a Class','3. Determine Ability Scores','Beyond 1st Level','Classes','Character Details',
        'Multiclassing','Ability Scores and Modifiers','Ability Checks','Using Each Ability','Movement',
        'Movement and Position','Casting a Spell','Spells','D&D Pantheons','Fantasy-Historical Pantheons','Beyond the Material'}
INITIALS={
 'Step-by-Step Characters':'Your first step in playing an adventurer in the',
 'Races':'A visit to one of the great cities in the',
 'Personality and Backgrounds':'Characters are defined by much more than',
 'Equipment':'The marketplace of a large city teems',
 'Customization Options':'The combination of ability scores, race,',
 'Adventuring':'Delving into the ancient Tomb of Horrors,',
 'Combat':'The clatter of a sword striking against',
 'Spellcasting':'Magic permeates the worlds of D&D and',
 'Appendix B: Gods of the Multiverse':'Religion is an important part of life in',
 'Appendix C: The Planes of Existence':'Incredibly vast is the cosmos of the',
 'Appendix D: Creature Statistics':'Spells and class features allow characters',
}
BOXES={'Backgrounds':['Tika and Artemis: Backgrounds'],
       'The Environment':['Splitting Up the Party'],
       'The Order of Combat':['Combat Step by Step'],
       'Actions in Combat':['Improvising an Action'],
       'Making an Attack':['Contests in Combat'],
       'Damage and Healing':['Describing the Effects of Damage'],
       'What Is a Spell?':['Casting in Armor']}


def prepared_rows(entry):
    rows=copy.deepcopy(entry['rows'])
    for row in rows:
        text=s.normalize(row['text'])
        for old,new in [('fo one of these','to one of these'),('foward evil','toward evil'),('thaf a','that a'),
                        ('thc save','the save'),('thc DM','the DM'),('OBIECT','OBJECT'),('attack rolis','attack rolls')]:
            text=text.replace(old,new)
        text=re.sub(r'\bI(?= (?:square|action|minute|hour|day|round))','1',text)
        text=re.sub(r'\bO(?= HIT POINTS| hit points)','0',text)
        row['text']=text
    return rows


def main():
    source=rules.Source('PHB-2014');ledger=load(private=True)
    anchors={a['start']:a for a in rules.phb_anchors(source)}
    entries=json.loads((ROOT/'private/reference/source-review/phb-rules-ocr-comparison.json').read_text(encoding='utf8'))
    candidates=[];count=0
    for entry in entries:
        file=ROOT/'private/content/rules-import'/(entry['id']+'.json')
        current=json.loads(file.read_text(encoding='utf8'))
        if current.get('reviewStatus')=='reviewed' or entry['name'] in TABLES:continue
        record=baseline(current);assert record['kind']=='rules'
        rows=prepared_rows(entry)
        rows=[r for r in rows if not r['text'].startswith(('CHAPTER','APPENDIX ')) and r['text']!='The Rules of Magic']
        if entry['name'] in INITIALS:rows[0]['text']=INITIALS[entry['name']]
        if entry['name']=='The Material Plane':
            rows=[r for r in rows if not (r['page']==300 and r['col']==0 and rules.key(r['text']) in ['positiveplane','outerplanes','negativeplane'])]
        boxes=[];omit=set()
        for index,row in enumerate(rows):
            title=next((h for h in BOXES.get(entry['name'],[]) if rules.key(h)==rules.key(row['text'])),None)
            if not title:continue
            end=index+1
            while end<len(rows) and (rows[end]['page'],rows[end]['col'])==(row['page'],row['col']) and (title=='Combat Step by Step' or rows[end]['size']<8.8):
                if rows[end]['text'].isupper() and rows[end]['size']>=7.3:break
                end+=1
            assert end>index+1,(entry['name'],title)
            box=rules.markdown(rows[index:end])
            if title=='Combat Step by Step':
                box='#### Combat Step by Step\n\n'+'\n\n'.join([
                    '1. **Determine surprise.** The DM determines whether anyone involved in the combat encounter is surprised.',
                    '2. **Establish positions.** The DM decides where all the characters and monsters are located. Given the adventurers’ marching order or their stated positions in the room or other location, the DM figures out where the adversaries are—how far away and in what direction.',
                    '3. **Roll initiative.** Everyone involved in the combat encounter rolls initiative, determining the order of combatants’ turns.',
                    '4. **Take turns.** Each participant in the battle takes a turn in initiative order.',
                    '5. **Begin the next round.** When everyone involved in the combat has had a turn, the round ends. Repeat step 4 until the fighting stops.'])
            boxes.append(box);omit.update(range(index,end))
            print('Box:',entry['name'],title,'last:',rows[end-1]['text'],'next:',rows[end]['text'] if end<len(rows) else 'END')
        output=[r for i,r in enumerate(rows) if i not in omit]
        body=rules.markdown(output)
        if boxes:body+='\n\n'+'\n\n'.join(boxes)
        headings={rules.key(h):h for h in re.findall(r'(?m)^#### (.*)$',record['body'])}
        for titles in BOXES.values():headings.update({rules.key(h):h for h in titles})
        body=re.sub(r'(?m)^#### (.*)$',lambda m:'#### '+headings.get(rules.key(m[1]),m[1]),body)
        for old,new in [('roteare level O','rote—are level 0'),('effectivelyfilling','effectively filling'),
                        ('minimum 1.At','minimum 1). At'),('for example. Objects always','for example.) Objects always'),
                        ('such a moving','such as moving'),('curseyou','curse—you'),('life in THE','life in the')]:
            body=body.replace(old,new)
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        missing=[]
        anchor=anchors[tuple(entry['start'])]
        for r in native[anchor['skip']:]:
            if not re.search('[A-Za-z0-9]',r['text']) or r['text'].startswith(('CHAPTER','APPENDIX ')) or r['text'] in ['The Rules of Magic','The Rules af Magic']:continue
            if r['y']<70 and r['size']>12:continue  # split chapter running header
            if (r['page'],r['text']) in [(125,'4 ,'),(183,'4 •'),(193,'4 ,'),(195,'4 ,'),(201,'4 •'),(201,'~ r')]:continue  # checked sidebar border ornament
            if entry['name']=='The Material Plane' and r['page']==300 and r['col']==0 and rules.key(r['text']) in ['positiveplane','outerplanes','negativeplane']:continue
            if not any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows):missing.append(r)
        candidates.append(dict(id=entry['id'],name=entry['name'],body=body,missing=missing))
        print(entry['name'],'uncovered:',[(r['page'],r['col'],r['text']) for r in missing])
        assert not missing,(entry['name'],missing)
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Independent image readings compared with embedded-text line coverage; discrepancies checked against source crops. Decorative initials restored and sidebars moved after uninterrupted main prose; divider headings and border ornaments excluded.')
        pages=sorted({r['page'] for r in rows})
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Two independent image readings, embedded-text coverage, and direct source-image resolution of discrepancies and sidebar boundaries.',
            ['All substantive native lines accounted for after the exact source heading boundary.',
             'PHB printing preserved, including original suffocation and heavy-obscurement wording.',
             'Numerical tables and class spell lists excluded from this prose stage and reviewed separately.'])
        result=apply(record,ledger['records'])
        save(ledger,private=True)
        file.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
        count+=1
    (ROOT/'private/reference/source-review/phb-rules-candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    save(ledger,private=True)
    print('Reviewed',count,'PHB prose entries.')


if __name__=='__main__':main()
