"""Reconstruct four physical deity-table columns for direct source comparison."""
import importlib.util
import json
import re
from source_review import ROOT
spec=importlib.util.spec_from_file_location('t',ROOT/'scripts/review-phb-rule-tables.py')
t=importlib.util.module_from_spec(spec);spec.loader.exec_module(t)


def extract(source):
    result={};current=None;bounds=None
    for page in range(294,297):
        image_reading=json.loads((ROOT/f'private/reference/source-review/ocr/PHB-2014-english/{page:03}.json').read_text(encoding='utf8'))
        assert image_reading['sourceHash']==source.hash
        english=image_reading['lines']
        groups=[]
        for w in sorted(source.doc[source.sheet(page)].get_text('words'),key=lambda w:(round(w[1]/3),w[0])):
            if not 30<w[1]<735:continue
            g=next((g for g in groups[-3:] if abs(g[0]-w[1])<3),None)
            if g is None:g=[w[1],[]];groups.append(g)
            g[1].append(w)
        for y,parts in sorted(groups):
            parts=[(*w[:4],w[4].replace('Alignmenl','Alignment').replace('Suggesled','Suggested'),*w[5:]) for w in parts]
            parts.sort(key=lambda w:w[0]);text=' '.join(w[4] for w in parts)
            if re.search(r'DEITIES|DElllES',text) and 'Alignment' not in text:
                current=text.replace('DElllES','DEITIES').title();result[current]=[];continue
            if 'Alignment' in text:
                bounds=[next(w[0] for w in parts if w[4]==n)-2 for n in ['Alignment','Suggested','Symbol']]
                label=' '.join(w[4] for w in parts if w[0]<bounds[0])
                if label not in ['Deity','Deily']:
                    current=label;result[current]=[]
                continue
            if bounds is None or current is None:continue
            cells=[' '.join(w[4] for w in parts if sum(w[0]>=b for b in bounds)==i) for i in range(4)]
            if re.fullmatch('LG|NG|CG|LN|N|CN|LE|NE|CE',cells[1]):
                cells=[cells[i] if i in [1,2] else ' '.join(l['text'] for l in english if abs(min(p[1] for p in l['box'])-y)<5 and
                    (min(p[0] for p in l['box'])<bounds[0]-10 if i==0 else min(p[0] for p in l['box'])>=bounds[2]-8)) or cells[i] for i in range(4)]
                result[current].append(cells)
            elif result[current]:
                for i,c in enumerate(cells):
                    if c:result[current][-1][i]+=' '+c
            else:raise ValueError((page,text,cells))
    result={k:v for k,v in result.items() if v}
    assert [len(v) for v in result.values()]==[37,25,7,7,7,9,6,6,24]
    result={k.replace('lhe Gods','The Gods').replace('Sovereign Hosl','Sovereign Host').replace('Dark Si.','Dark Six').replace('Olher Failhs','Other Faiths'):v for k,v in result.items()}
    for group in result.values():
        for row in group:
            row[0]=re.sub(r',(?=\S)',', ',row[0]).replace('Leiragoddess','Leira, goddess').replace('Selane,','Selûne,').replace('tuz,','Iuz,').replace('self-improvemenl','self-improvement')
            row[2]=row[2].replace('[','l').replace('Knowiedge','Knowledge').replace('Nalure','Nature').replace('Lighl','Light').replace('Tempesl','Tempest').replace('lrickery','Trickery').replace('c1erics','clerics').replace('derics','clerics').replace('\\','').strip()
            row[2]=row[2].replace('lempest','Tempest')
            assert row[2]=='no clerics' or all(c.strip() in ['Knowledge','Life','Light','Nature','Tempest','Trickery','War','Death'] for c in row[2].split(',')),row
            row[3]=re.sub(r',(?=\S)',', ',row[3]).replace('profle','profile').replace('Five.stringed','Five-stringed').replace('red.haired','red-haired').replace('Face.up','Face-up')
            if row[3]=='Sun.':row[3]='Sun'
    return result


def main():
    result=extract(t.rules.Source('PHB-2014'))
    (ROOT/'private/reference/source-review/phb-pantheon-cells.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    for name,rows in result.items():
        print(name,len(rows))
        for row in rows:print(' | '.join(row))


if __name__=='__main__':main()
