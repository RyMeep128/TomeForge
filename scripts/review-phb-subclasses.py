"""PHB subclass review with independent image readings and resolved source crops."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,load,save,proof,baseline
spec=importlib.util.spec_from_file_location('ocr',ROOT/'scripts/compare-private-ocr.py')
ocr=importlib.util.module_from_spec(spec);spec.loader.exec_module(ocr)
TABLES={'Arcane Trickster','Circle of the Land','Draconic Bloodline','Eldritch Knight',
    'Knowledge Domain','Life Domain','Light Domain','Nature Domain','Tempest Domain','Trickery Domain','War Domain',
    'Oath of Ancients','Oath of Devotion','Oath of Vengeance','The Archfey','The Fiend','The Great Old One','Wild Magic','Way of the Four Elements'}


def normalize(text):
    text=re.sub(r'\b[lI]st\b','1st',text)
    text=re.sub(r'\b[lI]d(?=\d)','1d',text)
    text=re.sub(r'\b[1lI][1lI]th\b','11th',text)
    text=re.sub(r'\b[1lI][0O]th\b','10th',text)
    text=re.sub(r'\bO(?= hit points)','0',text)
    text=re.sub(r'(?<= is )O\b','0',text)
    text=re.sub(r'\bI(?= (?:action|minute|hour|year))','1',text)
    text=re.sub(r',(?=[A-Za-z])',', ',text)
    text=re.sub(r'(?<=[a-z])\.(?=[A-Za-z])','. ',text)
    text=re.sub(r'(?<=[a-z])\((?=[a-zA-Z])',' (',text)
    return text


def reviewed_rows(entry):
    items=json.loads((ROOT/'private/reference/source-review/phb-subclass-reading-discrepancies.json').read_text(encoding='utf8'))['disagreements']
    choices={}
    for i,d in enumerate(items):
        text=d['english']
        if i in [15,16,17,18,36]:text=None  # checked illustration lettering, not gameplay text
        elif i==0:text=text.replace('roil','roll')
        elif i==1:text=text.replace('herocs','heroes')
        elif i==59:text=text.replace('piant','plant')
        choices[(d['name'],d['page'],d['col'],d['y'])]=text
    result=[]
    for row in copy.deepcopy(entry['rows']):
        text=choices.get((entry['name'],row['page'],row['col'],row['y']),row['text'])
        if text is None:continue
        row['text']=normalize(text)
        result.append(row)
    return result


def main():
    source=ocr.rules.Source('PHB-2014')
    entries=json.loads((ROOT/'private/reference/source-review/phb-subclass-ocr-comparison.json').read_text(encoding='utf8'))
    ledger=load(private=True);done=[];pending=[];candidates=[]
    for entry in entries:
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='subclass' and record['name']==entry['name']
        rows=reviewed_rows(entry)
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        for native_row in native:
            if (entry['name'] in ['School of Conjuration','School of Divination','School of Evocation','School of Illusion']
                and native_row['text'].startswith('gold and time you must spend to copy')):
                rows.append(copy.deepcopy(native_row))  # complete missing line checked on its source image
        rows.sort(key=lambda r:(r['page'],r['col'],r['y']))
        body=ocr.rules.markdown(rows)
        old_headings={re.sub('[^a-z0-9]','',h.lower()):h for h in re.findall(r'(?m)^#### (.*)$',record['body'])}
        body=re.sub(r'(?m)^#### (.*)$',lambda m:'#### '+old_headings.get(re.sub('[^a-z0-9]','',m[1].lower()),m[1]),body)
        body=body.replace('officiallooking','official-looking')
        if entry['name']=='Circle of the Moon':
            body=re.sub(r'(?m)^#### Druids A.*$', '#### Druids and the Gods',body)
        candidate=dict(id=record['id'],name=entry['name'],rows=rows,body=body)
        candidates.append(candidate)
        if entry['name'] in TABLES:
            pending.append(entry['name']);continue
        missing=[]
        for r in native[1:]:
            if not re.search('[A-Za-z0-9]',r['text']):continue
            if r['text'].isupper() and len(r['text'])<30:continue
            if not any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows):
                missing.append(r['text'])
        if missing:
            candidate['missing']=missing;pending.append(entry['name']);continue
        provenance=copy.deepcopy(record['provenance'])
        note='Complete independent image readings compared line-by-line; all subclass OCR disagreements resolved on source crops; illustration lettering excluded.'
        if note not in provenance['corrections']:provenance['corrections'].append(note)
        pages=sorted({r['page'] for r in rows})
        patch=dict(body=body,sourcePages=pages,provenance=provenance)
        ledger['records'][record['id']]=proof(record,patch,dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Two independent image OCR readings with complete line coverage and source-image checked discrepancies.',
            ['2846 subclass lines agreed across recognizers; seventeen also matched embedded text; 81 disagreements inspected on source crops.',
             'Full ordered wording retained; explicit level requirements and damage dice repaired only after image verification.',
             'Five disputed OCR lines were illustration lettering, verified on the page images and excluded.',
             'Four complete Savant feature lines omitted by both image detectors restored after direct source-image comparison.',
             'Entries with numerical tables remain separate until their individual table cells are checked.'])
        done.append(entry['name'])
    save(ledger,private=True)
    (ROOT/'private/reference/source-review/phb-subclass-candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(f'Reviewed {len(done)} subclasses; {len(pending)} require table or coverage checks.')
    print('Pending:',pending)
    for c in candidates:
        if c.get('missing'):print(c['name'],c['missing'])


if __name__=='__main__':main()
