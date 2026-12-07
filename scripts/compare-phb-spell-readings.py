"""Compare two independent OCR models and the embedded PHB reading by line."""
import importlib.util
import json
import re
from difflib import SequenceMatcher
from source_review import ROOT
spec=importlib.util.spec_from_file_location('ocr', ROOT/'scripts/compare-private-ocr.py')
ocr=importlib.util.module_from_spec(spec);spec.loader.exec_module(ocr)


def norm(text):
    text=text.lower().replace('’', "'")
    text=re.sub(r'\b[lіi]st\b','1st',text)
    text=re.sub(r'\b[lіi]d(?=\d)','1d',text)
    text=re.sub(r'\bo(?= (?:hit points|feet))','0',text)
    text=re.sub(r'\bl(?= minute)','1',text)
    return re.sub('[^a-z0-9+]', '', text)


def main(kind="spell",book='PHB-2014'):
    source=ocr.rules.Source(book)
    prefix='phb' if book=='PHB-2014' else book
    entries=json.loads((ROOT/f'private/reference/source-review/{prefix}-{kind}-ocr-comparison.json').read_text(encoding='utf8'))
    disagreements=[];agreed=0;native_tiebreak=0
    for entry in entries:
        for row in entry['rows']:
            alternatives=ocr.ocr_rows(source,row['page'],False)
            near=min((r for r in alternatives if r['col']==row['col']),key=lambda r:abs(r['y']-row['y']))
            if norm(near['text'])==norm(row['text']):agreed+=1;continue
            native=min((r for r in source.page(row['page']) if r['col']==row['col']),key=lambda r:abs(r['y']-row['y']),default={'text':''})
            if norm(native['text'])==norm(row['text']):native_tiebreak+=1;continue
            ratio=SequenceMatcher(None,norm(near['text']),norm(row['text'])).ratio()
            disagreements.append(dict(name=entry['name'],page=row['page'],col=row['col'],y=row['y'],english=row['text'],second=near['text'],native=native['text'],similarity=ratio))
    out=dict(agree=agreed,nativeTiebreak=native_tiebreak,disagreements=disagreements)
    (ROOT/f'private/reference/source-review/{prefix}-{kind}-reading-discrepancies.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(f'{agreed} lines agree between OCR models; {native_tiebreak} agree with native text; {len(disagreements)} require comparison.')
    for i,d in enumerate(disagreements):print(i,d['name'],d['page'],d['english'],' / ',d['second'],' / ',d['native'])


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser();parser.add_argument('--kind',default='spell');parser.add_argument('--book',default='PHB-2014');args=parser.parse_args();main(args.kind,args.book)
