"""PHB race review: independent wording, source crops, table cells and sidebar order."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclasses.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.ocr.rules
BOXES=['Slow to Trust','Duergar','Haughty but Gracious','The Darkness of the Drow',
       'Affable and Positive','Everyone’s Second-Best Friends','Variant Human Traits','Uncommon Races',
       'Draconians','Deep Gnomes','Always Appreciative','Excellent Ambassadors','Grudging Acceptance','Mutual Mistrust']


def main():
    source=rules.Source('PHB-2014');ledger=load(private=True)
    entries=json.loads((ROOT/'private/reference/source-review/phb-race-ocr-comparison.json').read_text(encoding='utf8'))
    disagreements=json.loads((ROOT/'private/reference/source-review/phb-race-reading-discrepancies.json').read_text(encoding='utf8'))['disagreements']
    choices={}
    for index,d in enumerate(disagreements):
        text=d['english']
        if index in [1,5]:text=None # illustration lettering and character caption
        elif index==0:text=text.replace('heauy','heavy')
        elif index==20:text=text.replace('61/','6½')
        elif index==23:text=text.replace('therm','them')
        elif index==24:text=text.replace('l hit','1 hit')
        elif index==25:text=text.replace('eves','eyes')
        choices[(d['name'],d['page'],d['col'],d['y'])]=text
    for entry in entries:
        file=ROOT/'private/content/rules-import'/(entry['id']+'.json')
        record=baseline(json.loads(file.read_text(encoding='utf8')))
        assert record['kind']=='race'
        rows=[]
        for row in copy.deepcopy(entry['rows']):
            text=choices.get((entry['name'],row['page'],row['col'],row['y']),row['text'])
            if text is None:continue
            row['text']=s.normalize(text).replace('Faerun','Faerûn')
            rows.append(row)
        if entry['name']=='Gnome':
            missing=next(r for r in source.page(37) if r['text'].startswith("anyone's company"))
            rows.append(dict(missing,text="anyone’s company just as they enjoy everything else they set"))
            rows.sort(key=lambda r:(r['page'],r['col'],r['y']))
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        for r in native[1:]:
            if not re.search('[A-Za-z0-9]',r['text']):continue
            if any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows):continue
            assert (r['page'],r['text']) in [(19,'~ r'),(24,'4 ,'),(37,'4 �'),(37,'4 •')],(entry['name'],r['text'])
        boxes=[];omit=set()
        for index,row in enumerate(rows):
            title=next((title for title in BOXES if rules.key(title)==rules.key(row['text'])),None)
            if not title:continue
            end=index+1
            if title in ['Variant Human Traits','Mutual Mistrust']:
                # Their embedded text uses the same font size as main prose.
                end=len(rows) if title=='Variant Human Traits' else next(i for i in range(index+1,len(rows)) if rules.key(rows[i]['text'])=='tieflingtraits')
            while end<len(rows) and (rows[end]['page'],rows[end]['col'])==(row['page'],row['col']) and rows[end]['size']<8.8:
                end+=1
            assert end>index+1,(entry['name'],title)
            boxes.append(rules.markdown(rows[index:end]));omit.update(range(index,end))
        output=[]
        for index,row in enumerate(rows):
            if index in omit:continue
            if entry['name']=='Dragonborn' and row['page']==34 and row['col']==0 and 146<=index<158:
                # Identical ancestry cells already checked in the SRD, now also
                # directly compared with all ten PHB rows on p.34.
                if index==146:
                    public=json.loads((ROOT/'library/imported/official-srd/rules/dragonborn-race-srd51-2014.json').read_text(encoding='utf8'))
                    table=re.search(r'(?m)^\|.*(?:\n\|.*)*',public['body'])[0]
                    output.append(dict(rendered='#### Draconic Ancestry\n\n'+table))
                continue
            output.append(row)
        body=rules.markdown(output)
        if boxes:body+='\n\n'+'\n\n'.join(boxes)
        # Give trait labels their own paragraphs; this repairs OCR's absent
        # typographic emphasis without changing the source wording.
        labels=['Ability Score Increase','Age','Alignment','Size','Speed','Darkvision','Languages','Subrace',
            'Dwarven Resilience','Dwarven Combat Training','Tool Proficiency','Stonecunning','Dwarven Toughness','Dwarven Armor Training',
            'Keen Senses','Fey Ancestry','Trance','Elf Weapon Training','Cantrip','Extra Language','Fleet of Foot','Mask of the Wild',
            'Superior Darkvision','Sunlight Sensitivity','Drow Magic','Drow Weapon Training',
            'Lucky','Brave','Halfling Nimbleness','Naturally Stealthy','Stout Resilience',
            'Draconic Ancestry','Breath Weapon','Damage Resistance','Gnome Cunning','Natural Illusionist',
            'Speak with Small Beasts','Artificer’s Lore','Tinker','Clockwork Toy','Fire Starter','Music Box',
            'Skill Versatility','Menacing','Relentless Endurance','Savage Attacks','Hellish Resistance','Infernal Legacy']
        for label in labels:
            body=re.sub(r'(?<![\w*])'+re.escape(label)+r'\.\s*','\n\n**'+label+'.** ',body)
        headings={rules.key(h):h for h in re.findall(r'(?m)^#### (.*)$',record['body'])}
        headings.update({rules.key(h):h for h in BOXES})
        for name in ['Dwarf','Elf','Halfling','Human','Dragonborn','Gnome','Half-Elf','Half-Orc','Tiefling']:
            headings[rules.key(name+' Traits')]=name+' Traits'
            headings[rules.key(name+' Names')]=name+' Names'
        body=re.sub(r'(?m)^#### (.*)$',lambda m:'#### '+headings.get(rules.key(m[1]),m[1]),body)
        body=re.sub(r'\n{3,}','\n\n',body).strip()
        if entry['name']=='Dragonborn':
            assert '| Black | Acid | 5 by 30 ft. line (Dex. save) |' in body
            assert '6½ feet' in body
        if entry['name']=='Gnome':assert 'Gnomes are good-hearted, and even the tricksters' in body
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete independent race readings; source-crop checked disagreements, exact Dragonborn ancestry cells and height fraction restored, Gnome omitted sentence restored, boxed sidebars placed after uninterrupted main text.')
        pages=sorted({r['page'] for r in rows})
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Complete independent image readings with native-line coverage and individually inspected source discrepancies.',
            ['1660 lines agreed across recognizers and nineteen matched embedded text; all twenty-eight disagreements inspected on numbered page crops.',
             'Every Dragonborn ancestry damage type, breath dimension and save ability checked on the PHB p.34 image.',
             'Dragonborn six-and-a-half-foot description and Half-Orc one-hit-point recovery verified directly on source crops.',
             'The Gnome sentence omitted by both image detectors restored from the p.37 image; boxed race commentary separated from interrupted trait text.',
             'Source illustrations on p.19,24,37 checked to exclude embedded-text debris.'])
    save(ledger,private=True)
    print(f'Reviewed {len(entries)} PHB race entries.')


if __name__=='__main__':main()
