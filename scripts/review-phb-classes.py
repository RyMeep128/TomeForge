"""Approve complete PHB classes after image comparison of all source disagreements."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('p',ROOT/'scripts/prepare-phb-classes.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
rules=p.rules


def main():
    source=rules.Source('PHB-2014');ledger=load(private=True)
    candidates=json.loads((ROOT/'private/reference/source-review/phb-class-candidates.json').read_text(encoding='utf8'))
    relocations=json.loads((ROOT/'private/reference/source-review/phb-class-relocations.json').read_text(encoding='utf8'))
    for entry in candidates:
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='class' and record['name']==entry['name']
        # These two uncovered embedded-text rows are illustration glyphs, checked
        # on the actual pages; all other missing source lines must be resolved.
        assert all((entry['name']=='Ranger' and r['text']=='I') or
                   (entry['name']=='Wizard' and r['text']=='4 •') for r in entry['missing']),entry['name']
        rows=copy.deepcopy(entry['rows'])
        rows=[r for r in rows if not (entry['name']=='Bard' and r.get('text')=='OVERSE')
              and not (entry['name']=='Monk' and r.get('text')=='MONK')]
        body=rules.markdown(rows)
        public=json.loads((ROOT/'library/imported/official-srd/rules'/(entry['name'].lower()+'-class-srd51-2014.json')).read_text(encoding='utf8'))
        headings={rules.key(h):h for h in re.findall(r'(?m)^#### (.*)$',record['body']+'\n'+public['body'])}
        extra=['Primal Instinct','A Life of Danger','Music and Magic','Learning from Experience',
               'Healers and Warriors','Divine Agents','Power of Nature','Preserve the Balance',
               'Well-Rounded Specialists','Trained for Danger','The Magic of Ki','Training and Asceticism',
               'The Cause of Righteousness','Beyond the Mundane Life','Deadly Hunters','Independent Adventurers',
               'Skill and Precision','A Shady Living','Raw Magic','Unexplained Powers','Sworn and Beholden',
               'Delvers into Secrets','Scholars of the Arcane','The Lure of Knowledge','Your Pact Boon',
               'Channel Divinity: Turn Undead','Spells Known of 1st Level and Higher','Learning Spells of 1st Level and Higher']
        extra += ['Creating a '+name for name in rules.CLASSES]
        headings.update({rules.key(h):h for h in extra})
        body=re.sub(r'(?m)^#### (.*)$',lambda m:'#### '+headings.get(rules.key(m[1]),m[1]),body)
        for relocation in relocations:
            if relocation['parent']==entry['name']:
                assert relocation['sourceHash']==source.hash
                body+='\n\n'+relocation['body']
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete class wording independently read from source images; all progression and secondary table cells, hit points, proficiencies, and equipment choices image-checked. Two omitted sentences restored; sidebars separated from interrupted feature prose.')
        pages=sorted(set(record['sourcePages']+[r['page'] for r in entry['rows'] if 'page' in r]))
        patch=dict(body=body,sourcePages=pages,provenance=provenance)
        ledger['records'][record['id']]=proof(record,patch,
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Independent complete image readings with source-crop resolution, line coverage, and image-checked structured tables.',
            ['3364 class lines agreed across image recognizers and 33 matched embedded text; all 107 remaining disagreements checked on numbered source crops.',
             'All twelve complete progression tables compared cell-by-cell with the PHB page images; supplied-printing Wizard Signature Spell label retained.',
             'All twelve hit point, armor, weapon, tool, saving throw, skill and starting equipment blocks individually checked on source crops.',
             'Destroy Undead, Beast Shapes and Creating Spell Slots rebuilt from image-checked cells.',
             'Missing Bard spell-learning and Druid preparation sentences restored from full-page image inspection.',
             'Sacred Plants, Your Spellbook and Your Pact Boon boxes moved after uninterrupted features; generic subclass sections preserved with their base classes.',
             'Bard instrument lettering and two embedded-text illustration glyphs excluded after source image inspection.'])
    save(ledger,private=True)
    print(f'Reviewed {len(candidates)} complete PHB base classes.')


if __name__=='__main__':main()
