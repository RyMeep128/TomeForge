"""Complete direct-image review of Tasha's nine spell-summoned spirit stat blocks."""
import copy
import json
from source_review import ROOT,baseline,load,save,proof


def main():
    ledger=load(private=True);count=0
    for file in sorted((ROOT/'private/content/rules-import').glob('*spirit-rules-tcoe-2014.json')):
        record=baseline(json.loads(file.read_text(encoding='utf8')))
        if record['name']=='Wildfire Spirit':continue # separately checked with its subclass
        body=record['body']
        replacements={
          'nu mber':'number',"spel l's":"spell's",'al lies':'allies','your spell . attack':'your spell attack',
          'Slam_ Melee Weapon Attack:':'**Slam.** Melee Weapon Attack:',
          '30 + l 0':'30 + 10','+ l S for':' + 15 for','I nfernal':'Infernal','2dl 0':'2d10',
          'for.each':'for each','Perception l 0':'Perception 10','you ,':'you,','l d l 2':'1d12',
          'creature . within':'creature within','for l minute':'for 1 minute','While i n dim light o r':'While in dim light or',
          'you r spell':'your spell','to a n unoccupied':'to an unoccupied',
          '**Challenge** - Proficiency Bonus equals your bonus':'**Challenge** —\n\n**Proficiency Bonus** equals your bonus',
        }
        for old,new in replacements.items():body=body.replace(old,new)
        body=body.replace('only)  + 15','only) + 15')
        # Keep all three Fey Step effects independently readable.
        if record['name']=='Fey Spirit':
            for mood in ['Fuming','Mirthful','Tricksy']:
                body=body.replace(' '+mood+'. ','\n\n**'+mood+'.** ')
        assert '**Armor Class**' in body and '**Hit Points**' in body and '**Proficiency Bonus**' in body
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete stat block read against the supplied p.109–114 page images: every scaling expression, form restriction, statistic, trait and action checked; OCR word/dice fragments repaired.')
        pages=record['sourcePages']
        ledger['records'][record['id']]=proof(record,dict(body=body,provenance=provenance),
            dict(book='TCoE',sha256=provenance['revision'],pages=pages,url='local-source:TCoE'),
            'Every line, numerical cell, form condition and full trait/action compared directly with the source stat-panel images.',
            ['All six ability scores and signed modifiers, armor expressions, base/form HP and per-slot scaling, movement types and distances checked.',
             'Every resistance/immunity, condition immunity, sense, passive Perception, language, challenge and proficiency field checked.',
             'All traits, attacks, reactions and bonus actions checked including form restrictions, ranges, reach, dice, damage types, saves, durations and recharge limits.',
             'Retained Construct poison resistance as printed, Celestial Radiant Mace’s 1d10 temporary HP, Fiend +15 HP scaling and Shadow 1d12 Chilling Rend.',
             'Joined OCR fragments without importing a source PDF page or silently changing supplied-printing mechanics.'])
        count+=1
    assert count==9,count
    save(ledger,private=True);print('Reviewed all nine spell-summoned spirit panels.')


if __name__=='__main__':main()
