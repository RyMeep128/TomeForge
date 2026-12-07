"""Complete SRD item activation across p.206–207 and sentience p.251–252."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply
spec=importlib.util.spec_from_file_location('c',ROOT/'scripts/review-phb-conditions.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)


def main():
    ledger=load();using=None
    for stem,pages in [('using-magic-items',[206,207]),('sentient-magic-items',[251,252])]:
        file=ROOT/'library/custom/magic-item-rules'/(stem+'-srd51-2014.json')
        record=baseline(json.loads(file.read_text(encoding='utf8')))
        body=c.reflow(record['body'])
        if stem=='sentient-magic-items':body=re.sub(r'\n\n#### Artifacts\s*$','',body)
        else:using=body
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Complete source images compared on SRD p.206–207 or p.251–252, including every table cell and paragraph continuation. Wrapped bullets rejoined and duplicate hyphen glyphs normalized; unrelated Artifacts heading excluded.')
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book='SRD 5.1',sha256=provenance['revision'],pages=pages,url=provenance['url']),
            'Complete direct official-SRD page-image comparison with explicit table and continuation verification.',
            ['Using items: attunement prerequisites/limits/end conditions, worn/paired items, activation, command words, consumables, spellcasting and charges checked.',
             'Sentient items: 4d6 drop-lowest abilities, three communication outcomes, four senses, all nine alignment ranges and ten purposes checked.',
             'Conflict: four demands, three retaliation options, DC 12 + Charisma modifier, 1d12-hour charm, damage saves and next-dawn reuse checked.'])
        output=apply(record,ledger['records']);save(ledger)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    file=ROOT/'library/imported/official-srd/rules/activating-an-item-rules-srd51-2014.json'
    record=json.loads(file.read_text(encoding='utf8'));old=ledger['records'][record['id']]
    body=using.split('#### Activating An Item\n\n',1)[1]
    assert body.endswith('charges it regained.')
    source=copy.deepcopy(old['source']);source['pages']=[206,207]
    provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Restored complete p.207 continuation, including action restriction, command words, consumables, spellcasting and charge rules, after checking both full source images.')
    ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=[206,207],provenance=provenance),source,
        old['method']+' Full following-page continuation additionally checked directly against p.207.',old['checks']+['Entry no longer ends mid-sentence at the p.206 page break; complete activation section retained through Charges.'])
    output=apply(baseline(record),ledger['records']);save(ledger)
    file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Reviewed two legacy SRD item-rule entries and completed item-activation continuation.')


if __name__=='__main__':main()
