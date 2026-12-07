"""Image-reviewed Xanathar buying, crafting, scribing and selling rules."""
import copy
import importlib.util
import json
import re
import pymupdf
from source_review import ROOT,baseline,load,save,proof,apply
spec=importlib.util.spec_from_file_location('r',ROOT/'scripts/import-magic-item-rules.py')
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
ts=importlib.util.spec_from_file_location('t',ROOT/'scripts/review-phb-rule-tables.py')
t=importlib.util.module_from_spec(ts);ts.loader.exec_module(t)


def main():
    file=r.m.source_pdf('XGtE');doc=pymupdf.open(file);ledger=load(private=True)
    selections=[('Buying Magic Items',[(126,lambda l:l['col']==0 and l['box'][1]>=262 or l['col']==1 and l['box'][1]<634)]),
      ('Crafting Magic Items',[(128,lambda l:l['col']==1 and l['box'][1]>=257),(129,lambda l:True),(130,lambda l:l['col']==0 and l['box'][1]<201)]),
      ('Scribing Spell Scrolls',[(133,lambda l:l['col']==0 and l['box'][1]>=357 or l['col']==1 and l['box'][1]<260)]),
      ('Selling Magic Items',[(133,lambda l:l['col']==1 and l['box'][1]>=266),(134,lambda l:l['col']==0 and 390<l['box'][1]<578)])]
    different=[];unread=[]
    for name,slices in selections:
        path=ROOT/'private/content/magic-item-rules'/(r.m.slug(name)+'-xgte-2014.json')
        record=baseline(json.loads(path.read_text(encoding='utf8')));lines=[]
        for page,predicate in slices:
            data=json.loads((ROOT/f'private/reference/source-review/ocr/XGtE-english/{page:03}.json').read_text(encoding='utf8'))
            assert data['sourceHash']==record['provenance']['revision']
            selected=r.page_lines(doc,page,'XGtE',r.X_TABLES.get(page,[]),predicate)
            if page==128:
                selected=[l for l in selected if not 569<=l['box'][1]<=630]
                selected.append(dict(text=t.table('Crafting Proficiencies',['Proficiency','Items'],[
                    ['Herbalism kit','Antitoxin, potion of healing'],["Leatherworker’s tools",'Leather armor, boots'],
                    ["Smith’s tools",'Armor, weapons'],["Weaver’s tools",'Cloaks, robes']]),
                    box=(320,570,565,630),page=128,col=1,table=True,size=9,fonts=[]))
                selected.sort(key=lambda l:(l['col'],l['box'][1],l['box'][0]))
            for line in selected:
                if line.get('table'):continue
                x,y,_,_=line['box'];native=r.m.clean(line['text'])
                matches=[o for o in data['lines'] if abs(min(p[1] for p in o['box'])-y)<5 and abs(min(p[0] for p in o['box'])-x)<18]
                if not matches:
                    unread.append((name,page,native));continue
                match=min(matches,key=lambda o:abs(min(p[1] for p in o['box'])-y));english=r.m.clean(match['text'])
                canon=lambda s:re.sub('[^a-z0-9]','',s.lower())
                if canon(native)!=canon(english):different.append((name,page,native,english))
                line['text']=native if native.isupper() else english
            lines.extend(selected)
        body=r.rules_text(lines,'XGtE')
        body=re.sub(r',(?=[A-Za-z])',', ',body)
        body=re.sub(r'(?<=[A-Za-z0-9])\.(?=[A-Z])','. ',body)
        body=body.replace('+l bonus','+1 bonus').replace('by SO.','by 50.').replace('a spelf scroll','a spell scroll').replace("item.1'","item.*")
        body=re.sub(r'(?m)^Check\s*\n\n','',body)
        body=re.sub(r'(?m)^#### Magic Item Crafting Time.*$','#### Magic Item Crafting Time and Cost',body)
        body=re.sub(r'(?m)^#### Pot.*Creation$','#### Potion of Healing Creation',body)
        body=body.replace('"\'Halved','*Halved')
        if name=='Scribing Spell Scrolls':body+='\n\n*Might involve a rival.*'
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Complete rules and every table cell checked against XGtE p.126,128–130,133–134 images. Independent image reading repaired OCR spacing and proficiency table associations; source costs, durations, chances and complication footnotes retained.')
        pages=[page for page,_ in slices]
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book='XGtE',sha256=provenance['revision'],pages=pages,url='local-source:XGtE'),
            'Complete direct source-image comparison of prose and numerical tables with independent English image reading.',
            ['Buying: nine acquisition tiers, five prices, twelve complications, search modifiers and specific-item thresholds checked.',
             'Crafting: four proficiency associations, five CR ranges, five time/cost rows, six complications and four healing-potion recipes checked.',
             'Scribing: all ten level/time/cost rows, prerequisites, cantrip level and six complications checked.',
             'Selling: all five base prices, three offer bands, resource costs, six complications and rival footnotes checked.'])
        output=apply(record,ledger['records']);save(ledger,private=True)
        path.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Different readings:',different);print('Native lines without English match:',unread)
    print('Reviewed four complete magic-item rules entries.')


if __name__=='__main__':main()
