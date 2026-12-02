"""Compare every SRD item to the official PDF and apply documented source fixes.

This is a reproducible source comparison, not a claim of completed editorial QA.
Run after import-magic-items.py. Requires the local official SRD PDF.
"""
import collections
import importlib.util
import json
import re
from pathlib import Path
import pymupdf as fitz

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('items',ROOT/'scripts/import-magic-items.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

AVATAR='''#### Avatar of Death

*Medium undead, neutral evil*

**Armor Class** 20  
**Hit Points** half the hit point maximum of its summoner  
**Speed** 60 ft., fly 60 ft. (hover)

| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 16 (+3) | 16 (+3) | 16 (+3) | 16 (+3) | 16 (+3) | 16 (+3) |

**Damage Immunities** necrotic, poison  
**Condition Immunities** charmed, frightened, paralyzed, petrified, poisoned, unconscious  
**Senses** darkvision 60 ft., truesight 60 ft., passive Perception 13  
**Languages** all languages known to its summoner  
**Challenge** - (0 XP)

**Incorporeal Movement.** The avatar can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object.

**Turning Immunity.** The avatar is immune to features that turn undead.

##### Actions

**Reaping Scythe.** The avatar sweeps its spectral scythe through a creature within 5 feet of it, dealing 7 (1d8 + 3) slashing damage plus 4 (1d8) necrotic damage.'''


def main():
    doc=fitz.open(ROOT/'tmp/pdfs/SRD_CC_v5.1.pdf');lines=[]
    for page in range(207,254): lines+=m.source_lines(doc[page-1],'SRD',page)
    records={}
    for folder in ['library/imported/open5e/magic-items','library/imported/official-srd/magic-items']:
        for file in (ROOT/folder).glob('*.json'):
            record=json.loads(file.read_text(encoding='utf8'));records[record['name']]=(file,record)
    starts=[]
    for name,(file,record) in records.items():
        for i,l in enumerate(lines):
            if not(11.8<l['size']<12.2):continue
            candidate=m.clean(l['text'])
            if candidate==name or i+1<len(lines) and candidate+' '+m.clean(lines[i+1]['text'])==name:
                starts.append((i,name));break
        else:raise ValueError('Missing official heading: '+name)
    for i,l in enumerate(lines):
        if m.clean(l['text'])=='Sentient Magic Items':starts.append((i,None))
    starts.sort();checks=[]
    for (a,name),(b,_) in zip(starts,starts[1:]+[(len(lines),None)]):
        if name is None:continue
        file,r=records[name];i=a+1
        while i<b and 11.8<lines[i]['size']<12.2:i+=1
        metadata=[]
        while i<b and all('Italic' in font for font in lines[i]['fonts']):metadata.append(m.clean(lines[i]['text']));i+=1
        meta=' '.join(metadata)
        if not meta:raise ValueError('No source metadata: '+name)
        parts=re.split(r',\s*(?=(?:uncommon|common|rare|very rare|legendary|artifact|rarity varies|rarity by|varies))',meta,maxsplit=1)
        if len(parts)!=2:raise ValueError(name+': '+meta)
        category,remainder=parts
        att=re.search(r'\(requires attunement(.*?)\)',remainder)
        rarity=remainder[:att.start()].strip() if att else remainder.strip()
        new_metadata=dict(category=category,rarity=rarity,attunement=dict(required=bool(att),requirement=att.group(1).strip() if att else ''))
        if any(r[k]!=v for k,v in new_metadata.items()):r['provenance']['corrections'].append('Category, rarity and attunement compared with official SRD metadata; corrected provider differences.')
        r.update(new_metadata)
        source_aliases={'Apparatus of the Crab':'Apparatus of Kwalish','Instant Fortress':"Daern's Instant Fortress",'Handy Haversack':"Heward's Handy Haversack",'Restorative Ointment':"Keoghtom's Ointment",'Efficient Quiver':'Quiver of Ehlonna','Marvelous Pigments':"Nolzur's Marvelous Pigments",'Iron Bands of Binding':'Iron Bands of Bilarro','Feather Token':"Quaal's Feather Token"}
        if name in source_aliases:
            r['aliases']=list(dict.fromkeys(r['aliases']+[source_aliases[name]]))
            r['reprints']=[dict(book='DMG-2014',note='Named counterpart in the official DMG rarity index; printed page not established.')]
        r['rarityOptions']=list(dict.fromkeys(re.findall(r'(?<![a-z])(?:uncommon|common|very rare|rare|legendary|artifact)(?![a-z])',rarity)))
        official=m.paragraphs(lines[i:b],'SRD')
        corrections=[]
        if name=='Spell Scroll':
            first=official.split('Spell Scroll Spell Level')[0].strip()
            table='\n'.join(line for line in r['body'].splitlines() if line.startswith('|'))
            tail=official[official.index('A wizard spell on a spell scroll'):]
            r['body']=first+'\n\n'+table+'\n\n'+tail
            corrections.append('Replaced outdated casting/action/component wording and malformed copying sentence with official SRD text; retained verified rarity/DC table.')
        if name=='Bag of Tricks' and 'The creature vanishes at the next dawn' not in r['body']:
            r['body']=r['body'].replace('The creature is friendly', 'The creature vanishes at the next dawn or when it is reduced to 0 hit points.\n\nThe creature is friendly',1)
            corrections.append('Restored official creature disappearance rule omitted by the provider.')
        if name=='Deck of Many Things' and '#### Avatar of Death' not in r['body']:
            r['body']+='\n\n'+AVATAR
            corrections.append('Restored complete Avatar of Death statistics and actions omitted by the provider.')
        if name=='Figurine of Wondrous Power' and 'Large beast, unaligned' not in r['body']:
            r['body']=r['body'].replace('Giant Fly\n','Giant Fly\n> *Large beast, unaligned*\n',1)
            corrections.append('Restored Giant Fly size/type/alignment omitted by the provider.')
        if name=='Wand of Wonder':
            fixed=[]
            for line in r['body'].splitlines():
                if line.startswith('|'):
                    line=re.sub(' +',' ',line)
                    line=re.sub(r'(?<!\| )\b(\d{2}-\d{2,3}) (?=[A-Z])',r'|\n| \1 | ',line)
                fixed.append(line)
            r['body']='\n'.join(fixed)
            corrections.append('Separated provider-merged d100 outcome rows without changing their text.')
        if not r['rarityOptions']:
            # Read actual rarity labels, not incidental prose such as the Common
            # language spoken by an onyx dog.
            qualifiers=re.findall(r'\((uncommon|common|very rare|rare|legendary|artifact)\)',r['body'].lower())
            cells=re.findall(r'\|\s*(uncommon|common|very rare|rare|legendary|artifact)\s*\|',r['body'].lower())
            r['rarityOptions']=list(dict.fromkeys(qualifiers+cells))
        r['provenance']['corrections']=list(dict.fromkeys(r['provenance']['corrections']+corrections))
        r['sourceComparison']=dict(url=m.OFFICIAL_SRD,page=lines[a]['page'],method='Official metadata and normalized full-entry token comparison; documented corrections applied.')
        tokens=lambda s:collections.Counter(re.findall('[a-z0-9]+',s.lower()))
        missing=tokens(official)-tokens(r['body'])
        checks.append(dict(id=r['id'],name=name,source=r['source'],unmatchedSourceTokens=sum(missing.values()),unmatchedWords=' '.join(missing.elements()),corrections=corrections))
        m.save(file,r)
    assert len(checks)==240
    m.save(ROOT/'data/research/magic-item-srd-review.json',dict(official=m.OFFICIAL_SRD,entries=checks,
        note='Unmatched tokens include table-reading order and formatting differences; this is not completed editorial verification.'))
    print('Compared all 240 SRD entries; repaired metadata, Spell Scroll, Bag of Tricks, Avatar of Death, Giant Fly, and Wand of Wonder.')


if __name__=='__main__':main()
