"""Prepare independent item readings; approval is a separate source-review step."""
import copy
import importlib.util
import json
import re
from difflib import SequenceMatcher
from source_review import ROOT,baseline
spec=importlib.util.spec_from_file_location('m',ROOT/'scripts/import-magic-items.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


def main():
    candidates=[];discrepancies=[];unread=[]
    for book,first,last in [('XGtE',136,140),('TCoE',119,137)]:
        frames=[];records=m.extract_book(m.source_pdf(book),book,first,last,frames)
        readings={}
        for page in range(first,last+1):
            data=json.loads((ROOT/f'private/reference/source-review/ocr/{book}-english/{page:03}.json').read_text(encoding='utf8'))
            assert data['sourceHash']==records[0]['provenance']['revision']
            readings[page]=data['lines']
        for record,frame in zip(records,frames):
            lines=copy.deepcopy(frame['lines']);missing=[]
            for line in lines:
                if line.get('table'):continue
                x,y,x1,y1=line['box'];matches=[o for o in readings[line['page']] if abs(min(pt[1] for pt in o['box'])-y)<5 and abs(min(pt[0] for pt in o['box'])-x)<18]
                match=min(matches,key=lambda o:abs(min(pt[1] for pt in o['box'])-y)) if matches else None
                if not match:
                    if not(line['text'].isupper() and line['size']<9):missing.append(line)
                    continue
                native=m.clean(line['text']);english=m.clean(match['text'])
                canon=lambda s:re.sub('[^a-z0-9]','',s.lower())
                if canon(native)!=canon(english):
                    if len(discrepancies)==30:english=native  # source image reads “Shuffling Fate”
                    discrepancies.append(dict(index=len(discrepancies),name=record['name'],book=book,page=line['page'],box=line['box'],native=native,english=english))
                if line['text'].startswith('•'):english='• '+english.lstrip('•.: ')
                english=re.sub(r'\b[lI](?= (?:minute|charge))','1',english)
                english=english.replace('O hit points','0 hit points').replace('rating l or','rating 1 or').replace('l0 feet','10 feet')
                line['text']=english
            body=m.paragraphs(lines,book)
            if record['rarity']=='varies':body='*'+frame['metadata']+'*\n\n'+body
            if record['name']=='Mighty Servant of Leuk-o':body+='\n\n#### Construct Statistics\n\n'+record['body'].split('#### Construct Statistics\n\n')[1]
            candidates.append(dict(id=record['id'],book=book,name=record['name'],body=body,missing=missing))
            unread.extend([dict(name=record['name'],book=book,**line) for line in missing])
    folder=ROOT/'private/reference/source-review'
    for name,value in [('private-item-candidates',candidates),('private-item-reading-discrepancies',discrepancies),('private-item-unread-lines',unread)]:
        (folder/(name+'.json')).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Prepared',len(candidates),'items;',len(discrepancies),'different readings;',len(unread),'native lines without image match.')
    for d in discrepancies:print(d['index'],d['book'],d['page'],d['name'],':',d['native'],'=>',d['english'])
    print('Unread:',[(r['book'],r['page'],r['name'],r['text']) for r in unread])


if __name__=='__main__':main()
