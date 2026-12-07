"""Review requested Tasha rules and reconstruct the complete optional spell lists."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof,apply

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclasses.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.ocr.rules
LISTS={
 'Druid':{
  '1st Level':['Protection from evil and good'],
  '2nd Level':['Augury (ritual)','Continual flame','Enlarge/reduce','Summon beast*'],
  '3rd Level':['Aura of vitality','Elemental weapon','Revivify','Summon fey*'],
  '4th Level':['Divination (ritual)','Fire shield','Summon elemental*'],
  '5th Level':['Cone of cold'],'6th Level':['Flesh to stone'],'7th Level':['Symbol'],'8th Level':['Incendiary cloud']},
 'Sorcerer':{
  'Cantrip (0 Level)':['Booming blade*','Green-flame blade*','Lightning lure*','Mind sliver*','Sword burst*'],
  '1st Level':['Grease','Tasha’s caustic brew*'],
  '2nd Level':['Flame blade','Flaming sphere','Magic weapon','Tasha’s mind whip*'],
  '3rd Level':['Intellect fortress*','Vampiric touch'],'4th Level':['Fire shield'],'5th Level':['Bigby’s hand'],
  '6th Level':['Flesh to stone','Otiluke’s freezing sphere','Tasha’s otherworldly guise*'],
  '7th Level':['Dream of the blue veil*'],'8th Level':['Demiplane'],'9th Level':['Blade of disaster*']},
 'Wizard':{
  'Cantrip (0 Level)':['Booming blade* (evoc.)','Green-flame blade* (evoc.)','Lightning lure* (evoc.)','Mind sliver* (ench.)','Sword burst* (conj.)'],
  '1st Level':['Tasha’s caustic brew* (evoc.)'],
  '2nd Level':['Augury (divin., ritual)','Enhance ability (trans.)','Tasha’s mind whip* (ench.)'],
  '3rd Level':['Intellect fortress* (abjur.)','Speak with dead (necro.)','Spirit shroud* (necro.)','Summon fey* (conj.)','Summon shadowspawn* (conj.)','Summon undead* (conj.)'],
  '4th Level':['Divination (divin., ritual)','Summon aberration* (conj.)','Summon construct* (conj.)','Summon elemental* (conj.)'],
  '6th Level':['Summon fiend* (conj.)','Tasha’s otherworldly guise* (trans.)'],
  '7th Level':['Dream of the blue veil* (conj.)'],'9th Level':['Blade of disaster* (conj.)']},
}
CONTINUATIONS={
65: (66, '''#### Metamagic Options

*3rd-level sorcerer feature*

When you choose Metamagic options, you have access to the following additional options.

**Seeking Spell.** If you make an attack roll for a spell and miss, you can spend 2 sorcery points to reroll the d20, and you must use the new roll.

You can use Seeking Spell even if you have already used a different Metamagic option during the casting of the spell.

**Transmuted Spell.** When you cast a spell that deals a type of damage from the following list, you can spend 1 sorcery point to change that damage type to one of the other listed types: acid, cold, fire, lightning, poison, thunder.

#### Sorcerous Versatility

*4th-level sorcerer feature*

Whenever you reach a level in this class that grants the Ability Score Improvement feature, you can do one of the following, representing the magic within you flowing in new ways:

- Replace one of the options you chose for the Metamagic feature with a different Metamagic option available to you.
- Replace one cantrip you learned from this class’s Spellcasting feature with another cantrip from the sorcerer spell list.

#### Magical Guidance

*5th-level sorcerer feature*

You can tap into your inner wellspring of magic to try to conjure success from failure. When you make an ability check that fails, you can spend 1 sorcery point to reroll the d20, and you must use the new roll, potentially turning the failure into a success.'''),
75: (76, '''#### Cantrip Formulas

*3rd-level wizard feature*

You have scribed a set of arcane formulas in your spellbook that you can use to formulate a cantrip in your mind. Whenever you finish a long rest and consult those formulas in your spellbook, you can replace one wizard cantrip you know with another cantrip from the wizard spell list.'''),
}


def spell_list(name):
    return '\n\n'.join('#### '+level+'\n\n'+'\n'.join('- '+spell for spell in spells) for level,spells in LISTS[name].items())


def main():
    source=rules.Source('TCoE');ledger=load(private=True)
    entries=json.loads((ROOT/'private/reference/source-review/TCoE-rules-ocr-comparison.json').read_text(encoding='utf8'))
    count=0
    for entry in entries:
        if entry['name'] in ['TCoE supporting rules 35-40','TCoE supporting rules 75-75']:continue
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='rules'
        rows=copy.deepcopy(entry['rows']);omit=set();insert={}
        if entry['name'].startswith('Optional'):
            page=entry['start'][0]
            if page==35:
                first,last,who=18,37,'Druid';omit.add(43)
                rows[13]['text']=rows[13]['text'].replace('orga-','organized by spell level, not character level. If a spell can')
            elif page==65:first,last,who=19,len(rows),'Sorcerer'
            elif page==75:first,last,who=20,len(rows),'Wizard'
            else:first=last=0;who=None
            if who:insert[first]=spell_list(who);omit.update(range(first,last))
            if page==62:omit.update([15,16])
        output=[]
        for index,row in enumerate(rows):
            if index in insert:output.append(dict(rendered=insert[index]))
            if index in omit:continue
            row['text']=s.normalize(row['text']).replace('speed is O','speed is 0').replace('af ter','after')
            output.append(row)
        body=rules.markdown(output).replace('subclasses.in','subclasses in').replace('separatelyfrom','separately from')
        body=body.replace("Player's Hand book","Player’s Handbook")
        # Escape source asterisks so the list marker survives Markdown rendering.
        body=re.sub(r'(?<=\w)\*(?= |\n|$)',r'\\*',body)
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        missing=[r for r in native[1:] if re.search('[A-Za-z0-9]',r['text']) and not any(
            o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
        assert all((r['page']==35 and r['text']=='nized by spell level, not character level. If a spell can') or
                   (r['page']==75 and r['text']=='C HAPTER 1 I C HARACTER O PTIONS') for r in missing),(entry['name'],missing)
        name=entry['name'].replace('Feature S','Features')
        if name=='TCoE supporting rules 106-115':name='Spell Descriptions'
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete requested rules and optional spell lists checked on source page images. Reconstructed all three lists by spell level, retained schools/ritual markers, restored a full missing Druid list-introduction line, excluded illustration captions.')
        pages=sorted({r['page'] for r in rows})
        if entry['name'].startswith('Optional') and entry['start'][0] in CONTINUATIONS:
            continuation_page,continuation=CONTINUATIONS[entry['start'][0]]
            body+='\n\n'+continuation
            pages=sorted(set(pages+[continuation_page]))
            provenance['corrections'].append('Completed the optional-feature section across the original requested page boundary: all continuation wording manually transcribed and checked on the following page image.')
        ledger['records'][record['id']]=proof(record,dict(name=name,body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:TCoE'),
            'Independent complete image readings, native-line coverage and source-page checked class lists and features.',
            ['Requested p.35–36,62,65,75,79,106 source text checked; unrelated partial Twilight/Genie continuations excluded from the extraction inventory.',
             'All sixteen Druid, twenty-one Sorcerer and twenty-three Wizard list entries checked by level, including school/ritual/new-spell markers.',
             'Druid introduction line missing from both OCR readings restored after image comparison; Wild Companion and Cantrip Versatility retained.',
             'Steady Aim’s bonus action, movement restriction and speed zero checked on the p.62 image.',
             'Illustration captions, artist credit/footer debris and spurious duplicate asterisks excluded.'])
        result=apply(record,ledger['records'])
        (ROOT/'private/content/rules-import'/(record['id']+'.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
        count+=1
    save(ledger,private=True);print(f'Reviewed {count} requested Tasha rules entries.')


if __name__=='__main__':main()
