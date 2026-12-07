"""Repair reading order across wide class tables without dropping any source text."""
import importlib.util
import json
import re
from collections import Counter
from source_review import ROOT,load,save,proof,baseline,apply

spec=importlib.util.spec_from_file_location('p',ROOT/'scripts/prepare-phb-classes.py')
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)


def canon(text): return ''.join(c.lower() for c in text if c.isalnum())


def remove_phrase(body,phrase,bullet=False):
    indexed=[(c.lower(),i) for i,c in enumerate(body) if c.isalnum()]
    text=''.join(c for c,i in indexed);needle=canon(phrase)
    positions=[m.start() for m in re.finditer(re.escape(needle),text)]
    if bullet:
        positions=[pos for pos in positions if re.fullmatch(r'\s*-\s*[^\w]*',
            body[body.rfind('\n',0,indexed[pos][1])+1:indexed[pos][1]])]
    if len(positions)!=1:raise ValueError(f'Expected one source phrase, got {len(positions)}: {phrase}')
    start=indexed[positions[0]][1];end=indexed[positions[0]+len(needle)-1][1]+1
    # Consume a leading bullet and a closing parenthesis belonging to the item.
    if body[:start].endswith('- '):start-=2
    if phrase.endswith(')') and body[end:end+1]==')':end+=1
    return body[:start]+body[end:]


def main():
    ledger=load()
    for name in p.rules.CLASSES:
        file=ROOT/'library/imported/official-srd/rules'/(name.lower()+'-class-srd51-2014.json')
        record=json.loads(file.read_text(encoding='utf8'));body=record['body']
        original=body
        # Source labels are collected by their own paragraphs even where a wide
        # table has interposed unrelated feature headings between them.
        fields=[]
        for label in ['Hit Dice','Hit Points at 1st Level','Hit Points at Higher Levels','Armor','Weapons','Tools','Saving Throws','Skills']:
            matches=re.findall(r'(?m)^'+re.escape(label)+r': [^\n]+',body)
            if not matches:
                # Idempotent after materializing the reviewed formatting.
                matches=re.findall(r'(?m)^\*\*'+re.escape(label)+r':\*\* [^\n]+',body)
            assert len(matches)==1,(name,label,matches)
            fields.append(matches[0])
        intro='You start with the following equipment, in addition to the equipment granted by your background:'
        items=list(p.STARTS[name][-1])
        if name=='Fighter':items[0]=items[0].replace('leather,','leather armor,')
        if name=='Rogue':items[-1]='(a) '+items[-1]
        for phrase in [*fields,intro]:body=remove_phrase(body,phrase)
        for phrase in items:body=remove_phrase(body,phrase,bullet=True)
        # Empty source blocks may retain punctuation after removing their text.
        body=re.sub(r'(?m)^#### (?:Hit Points|Proficiencies|Equipment)\s*\n','',body)
        body=re.sub(r'(?m)^[ \t.,:;()—*\-]+$','',body)
        body=re.sub(r'\n{3,}','\n\n',body)
        formatted=[]
        for field in fields:
            plain=field.replace('**','');label,value=plain.split(': ',1)
            formatted.append('**'+label+':** '+value)
        block='\n\n'.join(['#### Hit Points',*formatted[:3],'#### Proficiencies',*formatted[3:],
            '#### Equipment',intro,'\n'.join('- '+item for item in items)])
        # The first table retains its complete twenty rows and follows a complete
        # initial feature block, followed by the remaining class features.
        position=body.index('| Level |')
        body=body[:position].rstrip()+'\n\n'+block+'\n\n'+body[position:]
        # Moving text and changing Markdown punctuation cannot change source
        # content. This also catches lost continuations and duplicate rows.
        assert Counter(canon(original))==Counter(canon(body)),name
        patch=dict(body=body)
        old=ledger['records'][record['id']]
        ledger['records'][record['id']]=proof(record,patch,old['source'],
            old['method']+' Class starting-feature reading order reconstructed across wide tables.',
            old['checks']+['Reassembled complete hit point, proficiency, and equipment sections before later features; every moved source phrase matched exactly once and character-content conservation was checked.'])
        result=apply(baseline(record),ledger['records'])
        file.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    save(ledger)
    print('Reordered all twelve class starting-feature blocks without changing source content.')


if __name__=='__main__':main()
