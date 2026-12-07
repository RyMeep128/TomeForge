"""Prepare source-reviewed spell corrections; unresolved coverage stays explicit."""
import copy
import importlib.util
import json
import re
from source_review import ROOT
spec=importlib.util.spec_from_file_location('ocr',ROOT/'scripts/compare-private-ocr.py')
ocr=importlib.util.module_from_spec(spec);spec.loader.exec_module(ocr)


def normalize(text):
    text=re.sub(r'\b[lI]st\b','1st',text)
    text=re.sub(r'\b[lI]d(?=\d)','1d',text)
    text=re.sub(r'\b(\d+)d[lI](?=0\b)',r'\1d1',text)
    text=re.sub(r'\b[lI]0(?=-foot)','10',text)
    text=re.sub(r'\bO(?= hit points)','0',text)
    text=re.sub(r'\b[lI](?= (?:hour|minute|round|mile|for each))','1',text)
    text=re.sub(r'^(Casting\s*Time|Range|Components|Duration)(?!\s*:)',r'\1: ',text)
    if text.startswith('Components:'):
        text=re.sub(r'\bM\s*(?!\()(?=[a-z])','M (',text)
    text=re.sub(r'(?<=\d)(?=feet\b)',' ',text)
    text=re.sub(r',(?=[A-Za-z])',', ',text)
    text=re.sub(r'(?<=[a-z])\.(?=[A-Za-z])','. ',text)
    return text.replace('IRINA NORDSOL','').strip()


def main():
    output=[]
    for book in ['XGtE','TCoE']:
        source=ocr.rules.Source(book);entries=ocr.supplemental_excerpts(book)
        (ROOT/f'private/reference/source-review/{book}-spell-ocr-comparison.json').write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
        differences=json.loads((ROOT/f'private/reference/source-review/{book}-spell-reading-discrepancies.json').read_text(encoding='utf8'))['disagreements']
        choices={}
        for i,d in enumerate(differences):
            text=d['english']
            if book=='XGtE' and i==8:text='1–2 Two demons of challenge rating 1 or lower'
            if book=='TCoE' and i==0:text=text.replace('l1 mile','1 mile')
            choices[(d['name'],d['page'],d['col'],d['y'])]=text
        panels=ocr.rules.spirit_blocks(source) if book=='TCoE' else {}
        for entry in entries:
            record=json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8'))
            rows=[]
            for row in copy.deepcopy(entry['rows']):
                if ocr.rules.key(row['text']) in {ocr.rules.key(entry['name']),ocr.rules.key(entry.get('endName') or '')}:continue
                row['text']=normalize(choices.get((entry['name'],row['page'],row['col'],row['y']),row['text']))
                rows.append(row)
            component_start=next(i for i,r in enumerate(rows) if r['text'].startswith('Components:'))
            duration_start=next(i for i,r in enumerate(rows) if r['text'].startswith('Duration:'))
            component_text=' '.join(r['text'] for r in rows[component_start:duration_start])
            if component_text.count('(')>component_text.count(')'):
                rows[duration_start-1]['text']+=')'
            if entry['name']=='Tiny Servant':
                rows += [r for r in ocr.ocr_rows(source,169) if r['col']==0 and r['y']>=560]
                for r in rows:r['text']=normalize(r['text'])
            native=source.span(tuple(entry['start']),tuple(entry['end']))[1:]
            if entry['name']=='Control Winds':
                restored=next(r for r in native if r['text'].startswith('vertical jump, the creature'))
                rows.append(copy.deepcopy(restored))  # checked on p.152 source image
                rows.sort(key=lambda r:(r['page'],r['col'],r['y']))
            missing=[]
            for r in native:
                pos=r['page'],r['col'],r['y']
                if any((b[0]['page'],b[0]['col'],b[0]['y']-5)<=pos<=(b[-1]['page'],b[-1]['col'],b[-1]['y']+4) for b in panels.values()):continue
                if not re.search('[A-Za-z0-9]',r['text']):continue
                if r['text'] in ['OllNSE MACllBRE','F1NO GREATER STEED','MI GHTY F O RTRESS','S T ORM S P H ER E']:
                    continue  # duplicated spell captions, already represented by the entry title
                if any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows):continue
                canon=lambda text:re.sub('[^a-z0-9]','',normalize(text).lower())
                if any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<30 and canon(o['text'])==canon(r['text']) for o in rows):continue
                missing.append(dict(page=r['page'],col=r['col'],y=r['y'],text=r['text'],fonts=r['fonts']))
            candidate=copy.deepcopy(record);candidate['body']=''
            try:candidate=ocr.rules.spell_record(candidate,rows,record['classes'])
            except (KeyError,ValueError):candidate=None
            metadata={k:[record.get(k),candidate.get(k)] for k in ['level','school','castingTime','range','components','duration','concentration','ritual'] if candidate and candidate.get(k)!=record.get(k)}
            output.append(dict(book=book,id=record['id'],name=record['name'],candidate=candidate,rows=rows,missing=missing,metadataChanges=metadata))
    (ROOT/'private/reference/source-review/supplement-spell-candidates.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Prepared',len(output),'spells;',sum(e['candidate'] is None for e in output),'metadata parse failures;',sum(bool(e['missing']) for e in output),'entries with uncovered source rows.')
    for e in output:
        if e['missing'] or e['candidate'] is None:print(e['name'],'MISSING',[(r['page'],r['text']) for r in e['missing']])
        if e['metadataChanges']:print(e['name'],e['metadataChanges'])


if __name__=='__main__':main()
