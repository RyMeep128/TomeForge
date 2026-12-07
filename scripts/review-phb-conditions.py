"""PHB p.290–292 condition comparison, using identical reviewed SRD wording."""
import copy
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply


def reflow(body):
    body=re.sub(r'(?<=[A-Za-z0-9])-{2,}\s*(?=[A-Za-z])','-',body)
    body=body.replace('thunder-wave','thunderwave')
    chunks=re.split(r'\n\s*\n',body.strip());output=[];bullet=False
    for chunk in chunks:
        if bullet and not chunk.startswith(('- ','#','|','>','<')) and output[-1][-1] not in '.!?:;)':
            output[-1]+=' '+chunk
        else:
            output.append(chunk);bullet=chunk.startswith('- ')
    return '\n\n'.join(output)


def main():
    public_file=ROOT/'library/imported/official-srd/rules/conditions-rules-srd51-2014.json'
    public=json.loads(public_file.read_text(encoding='utf8'));original=public['body'];public_body=reflow(original)
    # Reflow changes layout and duplicated PDF hyphen glyphs, not words or numbers.
    canon=lambda t:''.join(c.lower() for c in t if c.isalnum())
    assert canon(original)==canon(public_body)
    ledger=load();old=ledger['records'][public['id']]
    ledger['records'][public['id']]=proof(public,dict(body=public_body),old['source'],old['method'],
        old['checks']+['Rejoined wrapped list items and normalized duplicated PDF hyphen glyphs with exact letter/digit conservation.'])
    result=apply(baseline(public),ledger['records'])
    public_file.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8');save(ledger)
    sections={}
    parts=re.split(r'(?m)^#### (.*)\n\n',public_body)
    sections['Appendix A: Conditions']=parts[0].strip()
    for index in range(1,len(parts),2):sections[parts[index]]=parts[index+1].strip()
    expected={'Blinded':2,'Charmed':2,'Deafened':1,'Frightened':2,'Grappled':3,'Incapacitated':1,
              'Invisible':2,'Paralyzed':4,'Petrified':6,'Poisoned':1,'Prone':3,'Restrained':3,'Stunned':3,'Unconscious':5}
    private=load(private=True);count=0
    for file in (ROOT/'private/content/rules-import').glob('*.json'):
        record=baseline(json.loads(file.read_text(encoding='utf8')))
        if record['source']['book']!='PHB-2014' or record['kind']!='rules' or record['name'] not in sections:continue
        body=sections[record['name']]
        if record['name'] in expected:assert len(re.findall(r'(?m)^- ',body))==expected[record['name']]
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Identical reviewed SRD condition wording reused only after direct comparison with complete PHB p.290–292 images. Restored bullet grouping and separated Exhaustion from Petrified; illustration labels excluded.')
        pages=[record['source']['page']]
        private['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book='PHB-2014',sha256=provenance['revision'],pages=pages,url='local-source:PHB-2014'),
            'Word-for-word comparison of reviewed SRD text with all three PHB condition-page images.',
            ['All fourteen conditions, their exact bullet counts, durations, advantage/disadvantage, automatic failures and critical-hit distance checked.',
             'Complete exhaustion box compared: six levels, cumulative effects, removal below level one, and long-rest food/drink requirement.',
             'Condition introduction’s decorative initial C restored; unrelated illustrated condition labels excluded.',
             'Exhaustion is an independently reusable source-located rules entry, never part of Petrified’s effects.'])
        count+=1
    assert count==16,count
    save(private,private=True);print('Reviewed fourteen conditions, Exhaustion and the condition introduction.')


if __name__=='__main__':main()
