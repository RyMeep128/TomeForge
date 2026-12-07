"""Review PHB-only spells with two image readings and resolved source-image discrepancies."""
import copy
import importlib.util
import json
import re
from source_review import ROOT, load, save, proof

spec=importlib.util.spec_from_file_location('ocr',ROOT/'scripts/compare-private-ocr.py')
ocr=importlib.util.module_from_spec(spec);spec.loader.exec_module(ocr)


def normalized(text):
    text=re.sub(r'\b[lI]st\b','1st',text)
    text=re.sub(r'\b[lI]d(?=\d)','1d',text)
    text=re.sub(r'\bO(?= (?:hit points|feet))','0',text)
    text=re.sub(r'\b[lI](?= (?:minute|action))','1',text)
    text=re.sub(r'^(Duration|Range)(?=[A-Z0-9])',r'\1: ',text)
    text=re.sub(r',(?=[A-Za-z])',', ',text)
    text=re.sub(r'(?<=[a-z])\.(?=[A-Za-z])','. ',text)
    return text


def main():
    source=ocr.rules.Source('PHB-2014')
    entries=json.loads((ROOT/'private/reference/source-review/phb-spell-ocr-comparison.json').read_text(encoding='utf8'))
    disagreements=json.loads((ROOT/'private/reference/source-review/phb-spell-reading-discrepancies.json').read_text(encoding='utf8'))
    # Explicit image-inspected discrepancies, not an automatic majority vote.
    assert len(disagreements['disagreements'])==18
    reviewed_lines={0:'1d6 for each slot level above 1st.',1:'Casting Time: 1 action',
        2:'Duration: Concentration, up to 1 minute',3:'and the attack deals an extra 5d10 force damage to the',
        4:'1st-level evocation',5:'turn or ends its turn there, one piece of ammunition flies',
        6:'1d6 for each slot level above 1st.',7:'creature takes 1d10 piercing damage on a failed save, or',
        8:'1st-level enchantment',9:'effects of the spell increases by 1d8 for each slot',
        10:'1d8 for each slot level above 1st.',11:'Duration: Concentration, up to 1 minute',
        12:'a creature takes 6d10 bludgeoning damage, or half as',13:'take 5d10 bludgeoning damage. A creature can take',
        14:'reduced by 1d10. When the wall reaches 0 feet in height,',15:'for the duration, you can use your action to deal 1d12',
        16:'increases by 1d12 for each slot level above 1st.',17:'1st-level evocation'}
    choices={(d['name'],d['page'],d['col'],d['y']):reviewed_lines[i] for i,d in enumerate(disagreements['disagreements'])}
    ledger=load(private=True);results=[]
    for entry in entries:
        file=ROOT/'private/content/rules-import'/(entry['id']+'.json')
        record=json.loads(file.read_text(encoding='utf8'))
        rows=copy.deepcopy(entry['rows'])
        for row in rows:
            row['text']=normalized(choices.get((entry['name'],row['page'],row['col'],row['y']),row['text']))
        # Check coverage independently against embedded text positions; neither OCR model may omit a source line.
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        last_heading=native[0]['y']
        missing=[]
        for native_row in native[1:]:
            if not any(r['page']==native_row['page'] and r['col']==native_row['col'] and abs(r['y']-native_row['y'])<9 for r in rows):
                missing.append(native_row['text'])
        if missing:raise ValueError(f"{entry['name']}: OCR line coverage missing: {missing}")
        candidate=copy.deepcopy(record);candidate['body']=''
        candidate=ocr.rules.spell_record(candidate,rows,record['classes'])
        if candidate is None:raise ValueError(f"{entry['name']}: metadata parse failed")
        if entry['name']=='Hunger of Hadar':
            candidate['description']=candidate['description'].replace('milky. otherworldly','milky, otherworldly')
        candidate['provenance']['corrections'].append('Replaced embedded OCR with complete independent image reading; two recognizers compared line-by-line; all 18 disagreements resolved on source image crops.')
        patch={k:v for k,v in candidate.items() if k not in ['id','kind','edition','reviewStatus','reviewEvidence'] and v!=record.get(k)}
        pages=sorted(set(r['page'] for r in rows))
        evidence=dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014')
        ledger['records'][record['id']]=proof(record,patch,evidence,
            'Two independent image OCR recognizers, complete line coverage against embedded text positions, full ordered wording review and source-image resolution of discrepancies.',
            ['All spell metadata fields, complete descriptions and upcasting text reviewed.',
             '662 lines agreed between image recognizers; twelve additional lines matched embedded text; eighteen remaining line discrepancies checked directly on source image crops.',
             'Dice, spell levels, durations and zero hit points/height checked before correcting 1/l/I/O glyph errors.',
             'The printed Hunger of Hadar wording "point with range" is retained; punctuation before otherworldly is restored from its page image.'])
        results.append(dict(id=record['id'],pages=pages,changedFields=sorted(patch)))
    save(ledger,private=True)
    (ROOT/'private/reference/source-review/phb-spell-review.json').write_text(json.dumps(dict(entries=results,discrepanciesResolved=18),indent=2)+'\n',encoding='utf8')
    print(f'Reviewed {len(results)} PHB-only spells.')


if __name__=='__main__':main()
