"""Finalize source-image checked SRD equipment, rolling and deity tables."""
import importlib.util
import json
import re
from source_review import ROOT,load,save,proof
spec=importlib.util.spec_from_file_location('reference',ROOT/'scripts/review-srd-reference-tables.py')
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
s=r.s;T=r.T;cells=r.cells;after=r.after;table=r.table


def normalize(value):return re.sub(r'[-\u00ad\u2010\u2011]{2,}','-',value)


def merge(rows):
    result=[]
    for row in rows:
        row=[normalize(c) for c in row]
        if row[0] and not all(not c for c in row[1:]):result.append(row[:])
        else:
            if not result:result.append(row[:]);continue
            text=' '.join(c for c in row if c)
            result[-1][-1]+=' '+text
    return result


def roll_tables(rows,background=False):
    groups=[];title=None;data=[];header=None
    def flush():
        nonlocal data
        if data:groups.append(table(title,header,data));data=[]
    for row in rows:
        first=row[0]
        if background and re.match(r'^d[68]',first):
            flush();parts=' '.join(row).split();header=[parts[0],' '.join(parts[1:])];title=header[1];continue
        if not background and first in ['Short---Term Madness','Long---Term Madness','Indefinite Madness']:
            flush();title=normalize(first);continue
        if not background and first=='d100':header=row;continue
        is_roll=bool(re.fullmatch(r'\d+',first) if background else re.fullmatch(r'\d+[–-]\d+',first))
        if is_roll:data.append([first,normalize(' '.join(c for c in row[1:] if c))])
        elif data:
            text=normalize(' '.join(c for c in row if c))
            if data[-1][1].endswith('-'):data[-1][1]+=text
            else:data[-1][1]+=' '+text
    flush();return '\n\n'.join(groups)


def main():
    source=s.rules.Source('SRD 5.1');ledger=load();folder=ROOT/'library/imported/official-srd/rules'
    records={x['name']:x for p in folder.glob('*.json') for x in [json.loads(p.read_text(encoding='utf8'))]}
    names=['Acolyte','Armor','Weapons','Adventuring Gear','Tools','Mounts and Vehicles','Expenses','Multiclassing','Madness','Fantasy-Historical Pantheons']
    # Independently rebuilt deity cells retain physical row associations.
    ps=importlib.util.spec_from_file_location('pantheons',ROOT/'scripts/reconstruct-srd-pantheons.py');pm=importlib.util.module_from_spec(ps);ps.loader.exec_module(pm);pm.main()
    pantheons=json.loads((ROOT/'private/reference/source-review/srd-pantheon-cells.json').read_text(encoding='utf8'))
    for name in names:
        record=records[name];blocks=T.findall(record['body']);v=[cells(b) for b in blocks];replacement=[]
        if name=='Acolyte':
            rendered=roll_tables(sum(v,[]),True);assert sum(1 for l in rendered.splitlines() if re.match(r'^\| [1-8] \|',l))==26
            replacement=[rendered,'']
        elif name=='Armor':
            armor=[
                ['**Light Armor**','','','','',''],['Padded','5 gp','11 + Dex modifier','—','Disadvantage','8 lb.'],['Leather','10 gp','11 + Dex modifier','—','—','10 lb.'],['Studded leather','45 gp','12 + Dex modifier','—','—','13 lb.'],
                ['**Medium Armor**','','','','',''],['Hide','10 gp','12 + Dex modifier (max 2)','—','—','12 lb.'],['Chain shirt','50 gp','13 + Dex modifier (max 2)','—','—','20 lb.'],['Scale mail','50 gp','14 + Dex modifier (max 2)','—','Disadvantage','45 lb.'],['Breastplate','400 gp','14 + Dex modifier (max 2)','—','—','20 lb.'],['Half plate','750 gp','15 + Dex modifier (max 2)','—','Disadvantage','40 lb.'],
                ['**Heavy Armor**','','','','',''],['Ring mail','30 gp','14','—','Disadvantage','40 lb.'],['Chain mail','75 gp','16','Str 13','Disadvantage','55 lb.'],['Splint','200 gp','17','Str 15','Disadvantage','60 lb.'],['Plate','1,500 gp','18','Str 15','Disadvantage','65 lb.'],['**Shield**','','','','',''],['Shield','10 gp','+2','—','—','6 lb.']]
            replacement=[table('Armor',['Armor','Cost','Armor Class (AC)','Strength','Stealth','Weight'],armor),'','',table('Donning and Doffing Armor',['Category','Don','Doff'],after(v[3],'Category'))]
        elif name=='Weapons':
            values=after(v[1],'Name')+v[2];assert len([x for x in values if x[1]])==37
            replacement=['',table('Weapons',['Name','Cost','Damage','Weight','Properties'],[[normalize(c) for c in row] for row in values]),'']
        elif name=='Adventuring Gear':
            split=next(i for i,row in enumerate(v[1]) if row[0]=='Container Capacity')
            gear=after(v[0],'Item')+v[1][:split]
            containers=after(v[1][split:],'Container')+[row for row in v[2] if row[0] and row[0] not in ['to the outside of a backpack.']]
            containers=[row[:2] for row in containers]
            assert len(containers)==13
            rendered=table('Adventuring Gear',['Item','Cost','Weight'],[[normalize(c) for c in row] for row in gear])+'\n\n'+table('Container Capacity',['Container','Capacity'],containers)+'\n\n*You can also strap items, such as a bedroll or a coil of rope, to the outside of a backpack.*'
            replacement=[rendered,'','']
        elif name=='Tools':
            values=after(v[0],'Item');footnote=values.pop();assert 'Mounts and Vehicles' in ' '.join(footnote)
            replacement=[table('Tools',['Item','Cost','Weight'],values)+'\n\n*See the “Mounts and Vehicles” section.*']
        elif name=='Mounts and Vehicles':
            rows=after(sum(v,[]),'Item');tack=next(i for i,x in enumerate(rows) if 'Tack, Harness, and Drawn Vehicles' in x);water=next(i for i,x in enumerate(rows) if 'Waterborne Vehicles' in x)
            mounts=rows[:tack];tack_rows=[x[:3] for x in after(rows[tack:water],'Item')];boats=[x[:3] for x in after(rows[water:],'Item')]
            assert len(mounts)==8 and len(boats)==6
            replacement=[table('Mounts and Other Animals',['Item','Cost','Speed','Carrying Capacity'],mounts)+'\n\n'+table('Tack, Harness, and Drawn Vehicles',['Item','Cost','Weight'],tack_rows)+'\n\n'+table('Waterborne Vehicles',['Item','Cost','Speed'],boats),'']
        elif name=='Expenses':replacement=[table('Lifestyle Expenses',['Lifestyle','Price/Day'],after(v[0],'Lifestyle')+v[1]),'',table('Food, Drink, and Lodging',['Item','Cost'],after(v[2],'Item')+v[3]),'',table('Services',['Service','Pay'],after(v[4],'Service'))]
        elif name=='Multiclassing':
            profs=[]
            for row in after(v[1],'Class')+v[2]:
                if row[0].startswith(('Sorcerer','Wizard')) and not row[1]:row=[row[0].split()[0],'—']
                if row[0] and row[0] in s.rules.CLASSES:profs.append(row[:])
                else:profs[-1][1]+=' '+row[1]
            assert len(profs)==12
            slots=[x for x in v[3] if re.fullmatch(r'\d+(?:st|nd|rd|th)',x[0])];assert len(slots)==20 and all(len(x)==10 for x in slots)
            replacement=[table('Multiclassing Prerequisites',['Class','Ability Score Minimum'],after(v[0],'Class')),table('Multiclassing Proficiencies',['Class','Proficiencies Gained'],profs),'',table('Multiclass Spellcaster: Spell Slots per Spell Level',['Level','1st','2nd','3rd','4th','5th','6th','7th','8th','9th'],slots)]
        elif name=='Madness':
            rendered=roll_tables(sum(v,[]));assert sum(1 for line in rendered.splitlines() if re.match(r'^\| \d+[–-]\d+ \|',line))==34
            replacement=[rendered,'','']
        elif name=='Fantasy-Historical Pantheons':
            heading,end,rows=next(a for a in s.rules.srd_sections(source) if a[0]['name']==name)
            prose=[x for x in rows if not ('Calibri' in x['fonts'] and 'Cambria' not in x['fonts'] and 'GillSans' not in x['fonts'])]
            body=s.rules.markdown(prose,True)+'\n\n'+'\n\n'.join(table(title,['Deity','Alignment','Suggested Domains','Symbol'],rows) for title,rows in pantheons.items())
        if name!='Fantasy-Historical Pantheons':
            assert len(replacement)==len(blocks),(name,len(replacement),len(blocks))
            it=iter(replacement);body=T.sub(lambda _:next(it),record['body'])
        evidence=dict(book=source.book,sha256=source.hash,pages=record['sourcePages'],url=s.rules.SRD_URL)
        ledger['records'][record['id']]=proof(record,dict(body=body),evidence,
            'Full source-derived wording, source-image checked table rows/cells, and physical-coordinate reconstruction of full-width table associations.',
            ['All source table pages inspected, including cross-column/page continuations and wrapped descriptions.',
             'Restored all six armor fields; removed armor’s orphan Stealth/Weight cells from Weapons.',
             'Checked all 37 weapons, gear prices/weights/capacities, tool and vehicle data, expenses, proficiencies and caster progression.',
             'Rejoined complete Acolyte and madness roll descriptions without shifting effects between roll ranges.',
             'Reconstructed all 67 deity/alignment/domain/symbol associations from physical word coordinates; retained all four pantheon introductions.'])
    save(ledger);print(f'Reviewed final {len(names)} SRD table entries.')


if __name__=='__main__':main()
