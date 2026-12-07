"""Independent row coverage check of SRD monster chapters, including templates."""
import importlib.util
import json
from source_review import ROOT
spec=importlib.util.spec_from_file_location('c',ROOT/'scripts/compare-srd-creatures.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)


def main():
    source=c.rules.Source('SRD 5.1')
    records=[json.loads(p.read_text(encoding='utf8')) for p in (ROOT/'library/imported/open5e/creatures').glob('*.json')]
    names={c.rules.key(r['name']) for r in records}
    rows=[r for p in list(range(261,358))+list(range(366,404)) for r in source.page(p)]
    starts=[];boundaries=[(358,0,0)]
    pos=lambda r:(r['page'],r['col'],r['y'])
    for row in rows:
        alias=c.rules.ALIASES.get(row['text'],row['text'])
        if 'Calibri-Bold' in row['fonts'] and 11.8<row['size']<12.2 and c.rules.key(alias) in names:
            starts.append(pos(row));boundaries.append(pos(row))
        elif ('GillSans' in row['fonts'] and row['size']>=13 or row['text'].startswith('Variant:') or row['fonts']=='Calibri-Bold' and 11.8<row['size']<12.2):boundaries.append(pos(row))
    boundaries.sort();covered=[(a,next((b for b in boundaries if b>a),(403,2,0))) for a in starts]
    groups=[];current=[]
    for row in rows:
        if any(a<=pos(row)<b for a,b in covered):
            if current:groups.append(current);current=[]
        else:current.append(row)
    if current:groups.append(current)
    meaningful=[g for g in groups if any('Cambria' in r['fonts'] or 'Calibri' in r['fonts'] and r['size']<11.8 for r in g)]
    (ROOT/'private/reference/source-review/srd-monster-coverage-gaps.json').write_text(json.dumps(meaningful,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    for group in meaningful:print(group[0]['page'],group[-1]['page'],group[0]['text'],'|',' '.join(r['text'] for r in group)[:350],len(group))


if __name__=='__main__':main()
