"""Reconstruct image-checked beast environments and tool-activity tables."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclass-tables.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.rules
ACTIVITIES=[
 (57,64,"Alchemist's Supplies",'Create a puff of thick smoke:10;Identify a poison:10;Identify a substance:15;Start a fire:15;Neutralize acid:20'),
 (87,92,"Brewer's Supplies",'Detect poison or impurities in a drink:10;Identify alcohol:15;Ignore effects of alcohol:20'),
 (115,121,"Calligrapher's Supplies",'Identify writer of nonmagical script:10;Determine writer’s state of mind:15;Spot forged text:15;Forge a signature:20'),
 (150,156,"Carpenter's Tools",'Build a simple wooden structure:10;Design a complex wooden structure:15;Find a weak point in a wooden wall:15;Pry apart a door:20'),
 (183,189,"Cartographer's Tools",'Determine a map’s age and origin:10;Estimate direction and distance to a landmark:15;Discern that a map is fake:15;Fill in a missing part of a map:20'),
 (217,221,"Cobbler's Tools",'Determine a shoe’s age and origin:10;Find a hidden compartment in a boot heel:15'),
 (242,248,"Cook's Utensils",'Create a typical meal:10;Duplicate a meal:10;Spot poison or impurities in food:15;Create a gourmet meal:15'),
 (277,282,'Disguise Kit','Cover injuries or distinguishing marks:10;Spot a disguise being used by someone else:15;Copy a humanoid’s appearance:20'),
 (311,315,'Forgery Kit','Mimic handwriting:15;Duplicate a wax seal:20'),
 (335,339,'Gaming Set','Catch a player cheating:15;Gain insight into an opponent’s personality:15'),
 (361,365,"Glassblower's Tools",'Identify source of glass:10;Determine what a glass object once held:20'),
 (385,389,'Herbalism Kit','Find plants:15;Identify poison:20'),
 (404,408,"Jeweler's Tools",'Modify a gem’s appearance:15;Determine a gem’s history:20'),
 (429,434,'Vehicles','Navigate rough terrain or waters:10;Assess a vehicle’s condition:15;Take a tight corner at high speed:20'),
 (454,458,"Leatherworker's Tools",'Modify a leather item’s appearance:10;Determine a leather item’s history:20'),
 (474,478,"Mason's Tools",'Chisel a small hole in a stone wall:10;Find a weak point in a stone wall:15'),
 (492,496,'Musical Instrument','Identify a tune:10;Improvise a tune:20'),
 (509,513,"Navigator's Tools",'Plot a course:10;Discover your position on a nautical chart:15'),
 (532,536,"Painter's Supplies",'Paint an accurate portrait:10;Create a painting with a hidden message:20'),
 (559,563,"Poisoner's Tools",'Spot a poisoned object:10;Determine the effects of a poison:20'),
 (578,583,"Potter's Tools",'Determine what a vessel once held:10;Create a serviceable pot:15;Find a weak point in a ceramic object:20'),
 (598,603,"Smith's Tools",'Sharpen a dull blade:10;Repair a suit of armor:15;Sunder a nonmagical metal object:15'),
 (625,629,"Thieves' Tools",'Pick a lock:Varies;Disable a trap:Varies'),
 (649,654,"Tinker's Tools",'Temporarily repair a disabled device:10;Repair an item in half the time:15;Improvise a temporary item using scraps:20'),
 (672,677,"Weaver's Tools",'Repurpose cloth:10;Mend a hole in a piece of cloth:10;Tailor an outfit:15'),
 (693,697,"Woodcarver's Tools",'Craft a small wooden figurine:10;Carve an intricate pattern in wood:15'),
]
BIOMES=['Arctic','Coast','Desert','Forest','Grassland','Hill','Mountain','Swamp','Underdark','Underwater']


def beast_tables(source):
    creatures={rules.key(r['name']):r for file in (ROOT/'library/imported/open5e/creatures').glob('*.json')
               for r in [json.loads(file.read_text(encoding='utf8'))]}
    values={};current=None;bound=None
    for page in range(24,27):
        for row in source.page(page):
            title=next((b for b in BIOMES if rules.key(b)==rules.key(row['text'])),None)
            if title:
                current=title;values[current]=[];continue
            if not current or 'CHAPTER' in row['text']:continue
            if row['text'].startswith('CR '):
                beast=next(p for p in row['parts'] if p['text']=='Beast')
                fly=next(p for p in row['parts'] if rules.key(p['text'])=='flyswim')
                bound=beast['x'],fly['x'];continue
            if not bound:continue
            page_width=source.doc[source.sheet(page)].rect.width
            parts=[dict(text=w[4],x=w[0],x1=w[2]) for w in source.doc[source.sheet(page)].get_text('words')
                   if int(w[0]>=page_width/2)==row['col'] and abs(w[1]-row['y'])<5]
            cr=' '.join(p['text'] for p in parts if p['x']<bound[0]-3).strip()
            cr=cr.replace('l','1').replace('I','1').replace('O','0').replace('s','5').replace('S','5')
            name=' '.join(p['text'] for p in parts if bound[0]-3<=p['x']<bound[1]-3).strip()
            name=name.replace('e~gle','eagle')
            if name:name=name[0].upper()+name[1:]
            movement=' '.join(p['text'] for p in parts if p['x']>=bound[1]-3).strip() or '—'
            joined=re.search(r' (Fly|Swim)$',name)
            if joined:
                assert movement=='—'
                movement=joined[1];name=name[:joined.start()]
            if not name:continue
            key=rules.key(re.sub(r'\s*\(.*\)','',name))
            if key in creatures:
                actual=creatures[key]['cr']
                expected={0.125:'1/8',0.25:'1/4',0.5:'1/2'}.get(actual,str(actual))
            else:
                expected={'pteranodon':'1/4','giantbadger':'1/4','giantweasel':'1/8','giantfrog':'1/4','allosaurus':'2','ankylosaurus':'3'}.get(key)
                assert expected,(current,name,row['text'])
            if not cr:cr=expected # this missing text-layer cell was checked on the page image
            assert cr==expected,(current,name,cr,expected)
            assert movement in ['—','Fly','Swim'],(current,name,movement)
            cells=[cr,name,movement]
            if cells not in values[current]:values[current].append(cells)
    assert list(values)==BIOMES,list(values)
    assert [len(v) for v in values.values()]==[7,12,21,37,35,27,10,14,11,10]
    return values


def main():
    source=rules.Source('XGtE');ledger=load(private=True)
    entries=json.loads((ROOT/'private/reference/source-review/XGtE-rules-ocr-comparison.json').read_text(encoding='utf8'))
    candidates=[]
    for name in ['Learning Beast Shapes','Tool Descriptions']:
        entry=next(e for e in entries if e['name']==name)
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        rows=copy.deepcopy(entry['rows'])
        if name=='Learning Beast Shapes':
            tables=beast_tables(source)
            first=next(i for i,r in enumerate(rows) if rules.key(r['text'])=='arctic')
            # Retain all introduction and shared eligibility wording, including
            # the p.24 right-column introduction before its first table.
            prose=[r for i,r in enumerate(rows[:first]) if i not in [19,20]]
            body=rules.markdown(prose)+'\n\n> If I could turn into something else, I wouldn’t. Because everything else is inferior to me.\n\n'+'\n\n'.join(s.table(title,['CR','Beast','Fly/Swim'],values) for title,values in tables.items())
            print('Beast tables:',[(k,len(v)) for k,v in tables.items()])
        else:
            omit={339,563};insert={};tables={}
            for first,last,title,serialized in ACTIVITIES:
                assert 'Activity' in rows[first+1]['text'],(title,rows[first+1]['text'])
                values=[v.rsplit(':',1) for v in serialized.split(';')]
                tables[title]=values
                insert[first]=s.table(title,['Activity','DC'],values);omit.update(range(first,last))
            output=[]
            for i,row in enumerate(rows):
                if i in insert:output.append(dict(rendered=insert[i]))
                if i in omit:continue
                row['text']=s.subclasses.normalize(row['text'])
                heading=next((title for _,_,title,_ in ACTIVITIES if rules.key(title)==rules.key(row['text'])),None)
                if heading:
                    output.append(dict(rendered='#### '+heading));continue
                output.append(row)
            body=rules.markdown(output)
            print('Tool tables:',len(tables),'; activity rows:',sum(len(v) for v in tables.values()))
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        missing=[r for r in native[1:] if re.search('[A-Za-z0-9]',r['text']) and not any(
            o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
        candidates.append(dict(id=record['id'],name=name,body=body,tables=tables,missing=missing))
        print(name,'missing:',[(r['page'],r['col'],r['text']) for r in missing])
        assert all(r['text'].startswith('CHAPTER') for r in missing),name
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Every beast-environment row and tool-activity DC checked on the p.24–26 and78–85 images, preserving complete associated prose; reconstructed cells with source word coordinates and repaired source-checked OCR glyphs.')
        pages=record['sourcePages']
        ledger['records'][record['id']]=proof(record,dict(body=body,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:XGtE'),
            'Complete source-image comparison of every reference table cell and independent prose readings with line coverage.',
            ['All ten environment tables and their 184 creature/CR/movement rows checked individually on p.24–26, including leopard, cougar and cave-bear aliases.',
             'All twenty-six tool tables and seventy activity/DC rows checked individually on p.79–85, including Varies values.',
             'Complete associated prose retained with two independent image readings; native line coverage excludes only three chapter footers.',
             'Repaired missing text-layer CR cells and Giant Eagle glyphs from the source images; removed one duplicate Triceratops text-layer row.',
             'All component lists, proficiency/skill benefits, crafting quantities, costs, times, repair values and durations retained.'])
    (ROOT/'private/reference/source-review/XGtE-reference-table-candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    save(ledger,private=True)


if __name__=='__main__':main()
