"""Image-checked PHB equipment tables and independently compared item descriptions."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply
spec=importlib.util.spec_from_file_location('t',ROOT/'scripts/review-phb-rule-tables.py')
t=importlib.util.module_from_spec(spec);spec.loader.exec_module(t)
rules=t.rules


def public_tables(name):
    record=next(r for file in (ROOT/'library/imported/official-srd/rules').glob('*.json') for r in [json.loads(file.read_text(encoding='utf8'))] if r['name']==name)
    return re.findall(r'(?m)^\|.*(?:\n\|.*)*',record['body'])


def build(entry,source):
    rows=t.p.prepared_rows(entry);regions=[];blocks=[];name=entry['name'];extra_pages=[]
    def remove(page,col,low=0,high=1000):regions.append((page,col,low,high))
    def box(page,col,low,high=1000):
        selected=[r for r in rows if r['page']==page and r['col']==col and low<=r['y']<=high]
        assert selected;blocks.append(rules.markdown(selected));remove(page,col,low,high)
    if name=='Starting Equipment':
        remove(143,0,460)
        blocks=[t.table('Starting Wealth by Class',['Class','Funds'],[[n,v] for n,v in zip(
            ['Barbarian','Bard','Cleric','Druid','Fighter','Monk','Paladin','Ranger','Rogue','Sorcerer','Warlock','Wizard'],
            ['2d4 × 10 gp','5d4 × 10 gp','5d4 × 10 gp','2d4 × 10 gp','5d4 × 10 gp','5d4 gp','5d4 × 10 gp','5d4 × 10 gp','4d4 × 10 gp','3d4 × 10 gp','4d4 × 10 gp','4d4 × 10 gp'])])]
    elif name=='Wealth':
        remove(143,1,505)
        blocks=[t.table('Standard Exchange Rates',['Coin','cp','sp','ep','gp','pp'],[
            ['Copper (cp)','1','1/10','1/50','1/100','1/1,000'],['Silver (sp)','10','1','1/5','1/10','1/100'],
            ['Electrum (ep)','50','5','1','1/2','1/20'],['Gold (gp)','100','10','2','1','1/10'],['Platinum (pp)','1,000','100','20','10','1']])]
    elif name=='Armor and Shields':
        remove(145,0,480);remove(145,1,480);remove(146,1,140)
        tables=public_tables('Armor');assert len(tables)==2
        blocks=['#### Armor\n\n'+tables[0],'#### Donning and Doffing Armor\n\n'+tables[1]]
        box(144,0,525)
        for r in rows:r['text']=r['text'].replace('by l0 feet','by 10 feet').replace('1d4x 10','1d4 × 10')
    elif name=='Weapons':
        tables=public_tables('Weapons');assert len(tables)==1
        lines=tables[0].splitlines();index=next(i for i,line in enumerate(lines) if 'Simple Ranged' in line)
        lines.insert(index,'| Unarmed strike | — | 1 bludgeoning | — | — |')
        blocks=['#### Weapons\n\n'+'\n'.join(lines)];extra_pages=[149]
    elif name=='Adventuring Gear':
        for page in [149,150]:remove(page,0);remove(page,1)
        remove(153,1,505)
        tables=public_tables('Adventuring Gear');assert len(tables)==2
        blocks=['#### Adventuring Gear\n\n'+tables[0],'#### Container Capacity\n\n'+tables[1],
                '*You can also strap items, such as a bedroll or a coil of rope, to the outside of a backpack.*']
        box(151,1,385)
        for title in ['Burglar','Diplomat','Dungeoneer','Entertainer','Explorer','Priest','Scholar']:
            blocks[-1]=re.sub(r'\s+('+title+r"[’']s Pack \([^)]*\)\.)",r'\n\n**\1**',blocks[-1])
    elif name=='Tools':
        remove(154,0,190)
        tables=public_tables('Tools');assert len(tables)==1
        lines=tables[0].splitlines();i=next(i for i,l in enumerate(lines) if 'Playing card set' in l)
        lines.insert(i,'| Dragonchess set | 1 gp | 1/2 lb. |')
        i=next(i for i,l in enumerate(lines) if 'Herbalism kit' in l);lines.insert(i,'| Three-Dragon Ante set | 1 gp | — |')
        lines=[l.replace('| Shawm | 2 gp | 1 lb. |','| Shawm | 2 gp | 2 lb. |') for l in lines]
        blocks=['#### Tools\n\n'+'\n'.join(lines),'*See the “Mounts and Vehicles” section.*']
        restored=copy.deepcopy(next(r for r in source.page(154) if r['col']==0 and r['text'].startswith('allows you to add your proficiency bonus')))
        rows.append(restored);rows.sort(key=lambda r:(r['page'],r['col'],r['y']))
    elif name=='Mounts and Vehicles':
        remove(156,0);remove(156,1);remove(157,0,90)
        tables=public_tables(name);assert len(tables)==3
        blocks=['#### '+title+'\n\n'+table for title,table in zip(['Mounts and Other Animals','Tack, Harness, and Drawn Vehicles','Waterborne Vehicles'],tables)]
    elif name=='Trade Goods':
        remove(157,1)
        blocks=[t.table('Trade Goods',['Cost','Goods'],[
            ['1 cp','1 lb. of wheat'],['2 cp','1 lb. of flour or one chicken'],['5 cp','1 lb. of salt'],
            ['1 sp','1 lb. of iron or 1 sq. yd. of canvas'],['5 sp','1 lb. of copper or 1 sq. yd. of cotton cloth'],
            ['1 gp','1 lb. of ginger or one goat'],['2 gp','1 lb. of cinnamon or pepper, or one sheep'],
            ['3 gp','1 lb. of cloves or one pig'],['5 gp','1 lb. of silver or 1 sq. yd. of linen'],
            ['10 gp','1 sq. yd. of silk or one cow'],['15 gp','1 lb. of saffron or one ox'],['50 gp','1 lb. of gold'],['500 gp','1 lb. of platinum']])]
    elif name=='Expenses':
        remove(157,1,610);remove(158,1,420);remove(159,0,535)
        tables=public_tables(name);assert len(tables)==3
        blocks=['#### '+title+'\n\n'+table for title,table in zip(['Lifestyle Expenses','Food, Drink, and Lodging','Services'],tables)]
        box(159,0,0,200)
    elif name=='Trinkets':
        for page in [160,161,162]:remove(page,0);remove(page,1)
        values=[]
        for r in rows:
            if r['page'] not in [160,161] or 'Trinket' in r['text'] or r['text']=='TRINKETS':continue
            text=r['text'];native=next((n for n in source.page(r['page']) if n['col']==r['col'] and abs(n['y']-r['y'])<3),None)
            number=re.match(r'^(\d{1,3})\s+',native['text']) if native else None
            if number:
                ordinal=int(number[1]);text=re.sub(r'^\d{1,3}\s+','',text)
                assert ordinal==len(values)+1,(ordinal,len(values),text)
                values.append([f'{ordinal:02d}' if ordinal<100 else '100',text])
            else:
                assert values,(r['page'],text)
                values[-1][1]+=' '+text
        assert len(values)==100,len(values)
        for row in values:
            for old,new in [('l-ounce','1-ounce'),('l-pound','1-pound'),('flled','filled')]:row[1]=row[1].replace(old,new)
            if row[0]=='93':row[1]+='"'
        blocks=[t.table('Trinkets',['d100','Trinket'],values)]
    else:return None
    excluded=lambda r:any(r['page']==page and r['col']==col and low<=r['y']<=high for page,col,low,high in regions)
    prose=[r for r in rows if not excluded(r)]
    body=rules.markdown(prose)+'\n\n'+'\n\n'.join(blocks)
    return body,rows,excluded,extra_pages


def main():
    source=rules.Source('PHB-2014');anchors={a['start']:a for a in rules.phb_anchors(source)}
    entries=json.loads((ROOT/'private/reference/source-review/phb-equipment-ocr-comparison.json').read_text(encoding='utf8'))
    ledger=load(private=True);count=0
    for e in entries:
        result=build(e,source)
        if result is None:continue
        body,rows,excluded,extra=result
        native=source.span(tuple(e['start']),tuple(e['end']))[anchors[tuple(e['start'])]['skip']:]
        missing=[r for r in native if re.search('[A-Za-z0-9]',r['text']) and not excluded(r)
            and not (r['text'] in ['4 •','~ r','4 ,','4 ~'])
            and not any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
        assert not missing,(e['name'],[(r['page'],r['col'],r['text']) for r in missing])
        file=ROOT/'private/content/rules-import'/(e['id']+'.json');record=baseline(json.loads(file.read_text(encoding='utf8')))
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Equipment table cells checked directly against PHB images. Identical reviewed SRD cells reused only after PHB comparison; PHB printing differences retained. Independent description readings checked with embedded-text coverage; tables and sidebars follow uninterrupted prose.')
        pages=sorted({r['page'] for r in rows}|set(extra))
        ledger['records'][record['id']]=proof(record,dict(body=body,provenance=provenance,sourcePages=pages),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Direct PHB table-cell image comparison plus independent description readings and native line coverage.',
            ['All costs, dice, weights, ranges, categories and modifiers checked on the printed tables.',
             'PHB-only material retained, including original-printing unarmed strike and weapon-property wording.',
             'Weapons table belongs to Weapons, rather than interrupting the Alchemist’s Fire item description.'])
        output=apply(record,ledger['records']);save(ledger,private=True)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8');count+=1
        print('Reviewed',e['name'])
    print('Reviewed',count,'PHB equipment entries.')


if __name__=='__main__':main()
