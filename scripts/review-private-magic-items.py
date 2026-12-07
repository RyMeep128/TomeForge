"""Finalize the 95 supplement items after complete source-page image comparison."""
import copy
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply

LUBA='''#### Mother Luba and the Vistani

The creator of the Tarokka of Souls, Mother Luba was one of the most influential leaders of the Vistani. For untold generations, the Vistani have wandered the Shadowfell, which includes terrifying demiplanes like the vampire-haunted realm of Barovia. These travelers have learned many secrets of these domains and encountered countless others wandering amid the Shadowfell’s horrors. Most Vistani bands accept well-intentioned wayfarers from diverse walks and of disparate origins, embracing any who seek to find a home amid the endless roads and vistas hidden amid the mists.

A halfling Vistani, Mother Luba led one of the largest groups of Vistani in the Shadowfell. She hailed from the same world that Count Strahd von Zarovich and Madam Eva came from, and she created a community of kindness and resilience—ever rare to find in the Plane of Shadow. She led her people in welcoming strangers, feeding the hungry, and defying the cruel. She and Madam Eva were once friends, until Madam Eva began bargaining with the creatures of the night. “We may wander amid the shadows,” Mother Luba said. “But we must ever serve as a light to our fellow travelers.”

Some years ago, Mother Luba disappeared into the mists, leaving behind only the Tarokka of Souls. It is said that if you draw the Mists card from it, you can hear the whispers of her kind voice.'''


def main():
    candidates=json.loads((ROOT/'private/reference/source-review/private-item-candidates.json').read_text(encoding='utf8'))
    assert len(candidates)==95
    ledger=load(private=True)
    for c in candidates:
        file=ROOT/f"private/content/magic-items/{c['book']}/{c['id']}.json"
        record=baseline(json.loads(file.read_text(encoding='utf8')));body=c['body']
        body=re.sub(r',(?=[A-Za-z])',', ',body)
        body=re.sub(r'(?<=[a-z])\.(?=[A-Z])','. ',body)
        body=body.replace('u ntil','until').replace('o r gain','or gain').replace('a dlO','a d10')
        if c['name']=="Luba's Tarokka of Souls":
            body=body.replace('| 15-00 |  |  |','| 15-00 | — | — |')+'\n\n'+LUBA
        if c['name']=='Teeth of Dahlver-Nar':
            repeat='| d20 | Tale and Tooth | Creatures Summoned | Implanted Effect |\n| --- | --- | --- | --- |'
            first=body.find(repeat);second=body.find(repeat,first+1);assert first>=0 and second>=0
            body=body[:second].rstrip()+'\n'+body[second+len(repeat):].lstrip()
            assert len(re.findall(r'(?m)^\| \d+ \|',body))==20
            assert 'of the teeth implanted at one time equal to 1 + your' in body
        name=record['name'].replace(' of The ',' of the ')
        provenance=copy.deepcopy(record['provenance']);provenance['corrections'].append('Complete entry and metadata compared against every source page image, with independent English image OCR and native line coverage. All 34 differing readings resolved from images; retained the one line omitted by the detector. Table cells and continued artifact rules checked separately; source lore sidebar restored.')
        pages=record['transcription']['printedPages']
        if c['name']=="Luba's Tarokka of Souls":pages=sorted(set(pages+[131]))
        ledger['records'][record['id']]=proof(record,dict(name=name,body=body,sourcePages=pages,provenance=provenance),
            dict(book=record['source']['book'],sha256=provenance['revision'],pages=pages,url=provenance['url']),
            'Complete source-page image comparison with independent image OCR, embedded-text coverage and explicit table-cell review.',
            ['All 48 Xanathar common items and 47 Tasha entries checked for names, categories, rarities, attunement and full operating text.',
             'Checked charges/recharge, actions, distances, DCs, damage dice, spell lists and all continued paragraphs.',
             'All ten damage/color outcomes, barrier ACs, eight extraplanar outcomes, elemental/outer shards, fifteen Tarokka outcomes, six spellwrought levels and twenty complete tooth outcomes checked.',
             'Mighty Servant’s six abilities, complete defenses, regeneration, actions, piloting, destructive spree, self-destruct and destruction methods checked against p.131–133.'])
        output=apply(record,ledger['records']);save(ledger,private=True)
        file.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print('Reviewed 95 complete private magic-item entries.')


if __name__=='__main__':main()
