"""Verify uncovered SRD templates, variant boxes and NPC guidance."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,load,save,proof
spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-srd-spells.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)


def main():
    source=s.rules.Source('SRD 5.1');ledger=load();folder=ROOT/'library/imported/official-srd/rules'
    creatures={s.rules.key(json.loads(p.read_text(encoding='utf8'))['name']) for p in (ROOT/'library/imported/open5e/creatures').glob('*.json')}
    for heading,end,rows in s.rules.srd_monster_sections(source,creatures):
        ident=s.rules.slug(heading['name'])+'-rules-srd51-2014'
        record=json.loads((folder/(ident+'.json')).read_text(encoding='utf8'))
        if heading['name']=='Half-Dragon Template':
            T=re.compile(r'(?m)^\|.*(?:\n\|.*)*');blocks=T.findall(record['body']);assert len(blocks)==3
            values=[s.table(['Color','Damage Resistance'],[['Black or copper','Acid'],['Blue or bronze','Lightning'],['Brass, gold, or red','Fire'],['Green','Poison'],['Silver or white','Cold']]),'',s.table(['Size','Breath Weapon','Optional Prerequisite'],[['Large or smaller','As a wyrmling','Challenge 2 or higher'],['Huge','As a young dragon','Challenge 7 or higher'],['Gargantuan','As an adult dragon','Challenge 8 or higher']])]
            it=iter(values);body=T.sub(lambda _:next(it),record['body']);body=re.sub(r'half-- ?dragon','half-dragon',body)
        else:
            rendering=copy.deepcopy(rows)
            for row in rendering:
                if 'GillSans' not in row['fonts']:row['fonts']='Cambria'
            body=s.rules.markdown(rendering,True)
            ordered=re.sub(r'(?<=[a-z])- (?=[a-z])','',' '.join(r['text'] for r in rows))
            assert s.canon(body)==s.canon(ordered),heading['name']
        ledger['records'][ident]=proof(record,dict(body=body),dict(book=source.book,sha256=source.hash,pages=record['sourcePages'],url=s.rules.SRD_URL),
            'Independent monster-chapter coverage audit plus complete ordered wording and source-image checked template/variant tables.',
            ['Source rows outside all 317 base stat blocks audited; five omitted reusable sections identified and retained.',
             'Half-Dragon resistance colors, breath forms, challenge thresholds, senses and complete template prose checked on p.320–321 images.',
             'Complete Diseased Giant Rat and Insect Swarm variant boxes checked on p.378 and p.391 images.',
             'Complete miscellaneous-creature introduction and NPC customization guidance checked on p.366 and p.395 images.'])
    save(ledger);print('Reviewed all five additional monster reference sections.')


if __name__=='__main__':main()
