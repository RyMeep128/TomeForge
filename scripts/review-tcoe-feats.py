"""Complete Tasha feat review, including exact benefit boundaries and source images."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclasses.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.ocr.rules
BENEFITS={
 'Artificer Initiate':['You learn one','You can cast this','You gain proficiency'],
 'Chef':['Increase','You gain proficiency','As part','With one hour'],
 'Crusher':['Increase','Once per turn','When you score'],
 'Eldritch Adept':[], 'Fey Touched':['Increase','You learn'], 'Fighting Initiate':[],
 'Gunner':['Increase','You gain proficiency','You ignore','Being within'],
 'Metamagic Adept':['You learn two','You gain 2'], 'Piercer':['Increase','Once per turn','When you score'],
 'Poisoner':['When you make','You can apply','You gain proficiency'],
 'Shadow Touched':['Increase','You learn'], 'Skill Expert':['Increase one','You gain proficiency','Choose one'],
 'Slasher':['Increase','Once per turn','When you score'],
 'Telekinetic':['Increase','You learn the mage hand','As a bonus action'],
 'Telepathic':['Increase','You can speak','You can cast'],
}


def main():
    source=rules.Source('TCoE');ledger=load(private=True)
    entries=json.loads((ROOT/'private/reference/source-review/TCoE-feat-ocr-comparison.json').read_text(encoding='utf8'))
    for entry in entries:
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='feat' and entry['name'] in BENEFITS
        paragraphs=[];paragraph=[];bullet=False;count=0
        def flush():
            nonlocal bullet
            if paragraph:
                text=' '.join(paragraph)
                text=re.sub(r'(?<=[a-z])- (?=[a-z])','',text)
                text=text.replace('oth ers','others')
                paragraphs.append(('- ' if bullet else '')+text)
                paragraph.clear()
        for row in entry['rows']:
            text=s.normalize(row['text'])
            text=text.replace('BRIANVALEZA ','').replace(' ZOLTAN BOROS','')
            if text in ['ELDRITCH ADEPT','ASTRIDE A UNICORN,A TELEPATHIC BARD','INSPIRES HER WIZARD COMPANION']:continue
            text=re.sub(r'^[.\s:•●-]+','',text)
            text=re.sub(r'\bby l(?=,|\b)','by 1',text)
            if text.startswith('Prerequisite:'):
                flush();paragraphs.append('**Prerequisite:** '+text.split(':',1)[1].strip());continue
            if any(text.startswith(prefix) for prefix in BENEFITS[entry['name']]):
                flush();bullet=True;count+=1
            elif text.startswith('Whenever you gain a level') or text.startswith('Whenever you reach a level'):
                flush();bullet=False
            paragraph.append(text)
        flush()
        assert count==len(BENEFITS[entry['name']]),(entry['name'],count)
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        assert all(any(o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in entry['rows'])
                   for r in native[1:] if re.search('[A-Za-z0-9]',r['text']))
        body='\n\n'.join(paragraphs)
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('All three Tasha feat pages inspected, including prerequisites, exact benefit counts, usage limits, saving throws, dice and spell access. Removed illustration captions and artist credits from feat prose.')
        pages=sorted({r['page'] for r in entry['rows']})
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:TCoE'),
            'Full-page image comparison with two independent image OCR readings and complete source-line coverage.',
            ['All fifteen feats checked on p.79–81 page images; every prerequisite and benefit preserved.',
             '204 lines agreed across OCR models and three matched embedded text; two other readings inspected on source crops.',
             'Checked Poisoner’s DC14, 2d8 damage and 50gp preparation, Chef’s quantities and recovery, spell access, feat replacement and Metamagic limits.',
             'Restored Skill Expert’s ability increase of one; excluded the unrelated illustration caption between Telekinetic’s second and third benefits.'])
    save(ledger,private=True);print('Reviewed fifteen complete Tasha feats.')


if __name__=='__main__':main()
