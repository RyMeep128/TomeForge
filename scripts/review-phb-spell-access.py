"""Reconcile private spell selector access with the independently reviewed class lists."""
import copy
import json
import re
from collections import defaultdict
from source_review import ROOT,baseline,load,save,proof,apply


def main():
    memberships=defaultdict(set);list_pages=defaultdict(set)
    for file in (ROOT/'private/content/rules-import').glob('*spell-list-rules-phb-2014.json'):
        record=json.loads(file.read_text(encoding='utf8'));assert record['reviewStatus']=='reviewed'
        for name in re.findall(r'(?m)^- (.+)$',record['body']):
            name=name.replace('Destructive Smite','Destructive Wave')
            memberships[name].add(record['name'].split()[0]);list_pages[name].update(record['sourcePages'])
    ledger=load(private=True);changed=[]
    for file in (ROOT/'private/content/rules-import').glob('*spell-phb-2014.json'):
        record=json.loads(file.read_text(encoding='utf8'));name=record['name'];expected=sorted(memberships[name])
        assert expected,name
        if set(record['classes'])==set(expected):continue
        availability=[r for r in record.get('availability',[]) if r['kind']!='base']
        availability=[{'class':c,'kind':'base'} for c in expected]+availability
        old=ledger['records'][record['id']];source=copy.deepcopy(old['source']);source['pages']=sorted(set(source['pages'])|list_pages[name])
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Base spell access reconciled against all eight image-checked printed PHB class lists, including ritual entries and the Destructive Smite/Wave printing alias.')
        ledger['records'][record['id']]=proof(record,dict(classes=expected,availability=availability,provenance=provenance),source,
            old['method']+' Base-class access additionally checked against complete printed class lists.',
            old['checks']+['Every listed class membership retained, including Bard/Cleric/Druid Feign Death and Druid Beast Sense; Aura of Purity and Destructive Wave remain Paladin spells.'])
        output=apply(baseline(record),ledger['records']);save(ledger,private=True)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8');changed.append(name)
    print('Corrected source-backed spell access:',changed)


if __name__=='__main__':main()
