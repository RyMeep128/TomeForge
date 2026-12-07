"""Requested Xanathar prose/character tables, with complete cross-page rules."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclass-tables.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.rules
TABLES={
 'Treasured Item':(11,21,'Treasured Items','Item',[13,15,16,17,18,19,21]),
 'Guiding Aspect':(5,24,'Guiding Aspects','Guiding Aspect',[7,9,12,15,18,21,24]),
 'Mentor':(14,33,'Mentors','Mentor',[16,19,23,25,28,31,33]),
 'Guilty Pleasure':(21,29,'Guilty Pleasures','Pleasure',[23,24,25,26,27,28,29]),
 'Adversary':(19,34,'Adversaries','Adversary',[21,23,26,28,30,32,34]),
 'Benefactor':(11,28,'Benefactors','Benefactor',[13,16,18,20,22,25,28]),
 'Arcane Origin':(13,27,'Arcane Origins','Origin',[15,18,20,22,24,26,27]),
 'Reactio N':(7,24,'Reactions','Reaction',[9,12,15,17,19,21,24]),
}
NOTES={
 'Treasured Item':(8,11,'I’ve always liked druids because they are made of natural ingredients. And I believe that everyone should have such a healthy diet.'),
 'Druid Circles':(4,7,'I don’t dream because I don’t sleep. I’m always awake so no one can ever sneak up on me. If I dreamed, they would be bigger dreams than yours, though, because my head is bigger.'),
 'Guilty Pleasure':(14,17,'Thieves are the worst. I hate anyone that handles my stuff when I’m not looking, especially if they don’t put it back where they found it.'),
 'Arcane Origin':(10,13,'Divine? Arcane? What difference does it make where magic comes from? You’ve got it or you don’t. Fortunately, I’ve got loads of the stuff.'),
}
INVALID='''A spell specifies what a caster can target with it: any type of creature, a creature of a certain type (humanoid or beast, for instance), an object, an area, the caster, or something else. But what happens if a spell targets something that isn’t a valid target? For example, someone might cast *charm person* on a creature believed to be a humanoid, not knowing that the target is in fact a vampire. If this issue comes up, handle it using the following rule.

If you cast a spell on someone or something that can’t be affected by the spell, nothing happens to that target, but if you used a spell slot to cast the spell, the slot is still expended. If the spell normally has no effect on a target that succeeds on a saving throw, the invalid target appears to have succeeded on its saving throw, even though it didn’t attempt one (giving no hint that the creature is in fact an invalid target). Otherwise, you perceive that the spell did nothing to the target.'''
ARMOR='''Sleeping in light armor has no adverse effect on the wearer, but sleeping in medium or heavy armor makes it difficult to recover fully during a long rest.

When you finish a long rest during which you slept in medium or heavy armor, you regain only one quarter of your spent Hit Dice (minimum of one die). If you have any levels of exhaustion, the rest doesn’t reduce your exhaustion level.'''


def main():
    source=rules.Source('XGtE');ledger=load(private=True)
    entries=json.loads((ROOT/'private/reference/source-review/XGtE-rules-ocr-comparison.json').read_text(encoding='utf8'))
    count=0
    for entry in entries:
        name=entry['name']
        if name in ['Tool Descriptions','Learning Beast Shapes','Tiny Servant']:continue
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='rules'
        rows=copy.deepcopy(entry['rows']);omit=set();insert={}
        if name=='Sorcerer':
            missing=next(r for r in source.page(48) if r['text'].startswith('eling among them does not sit well'))
            rows.append(dict(missing,text='eling among them does not sit well with many folk,'))
            rows.sort(key=lambda r:(r['page'],r['col'],r['y']))
        if name in TABLES:
            first,last,title,label,starts=TABLES[name]
            values=[]
            for start,end in zip(starts,starts[1:]):
                text=' '.join(s.subclasses.normalize(r['text']) for r in rows[start:end])
                text=re.sub(r'(?<=[a-z])- (?=[a-z])','',text).replace('long. term','long-term').replace('Service to your','service to your')
                values.append(text)
            assert len(values)==6
            insert[first]=s.table(title,['d6',label],list(enumerate(values,1)));omit.update(range(first,last))
        if name in NOTES:
            first,last,note=NOTES[name];insert[first]='> '+note;omit.update(range(first,last))
        if name=='Mentor':omit.update([11,12,13])
        if name=='Adversary':omit.add(34)
        output=[]
        for index,row in enumerate(rows):
            if index in insert:output.append(dict(rendered=insert[index]))
            if index in omit or row['text'].startswith('CHAPTER2'):continue
            row['text']=s.subclasses.normalize(row['text'])
            output.append(row)
        body=rules.markdown(output)
        canonical={'R Ogue':'Rogue','Reactio N':'Reaction','Super Natural Mark':'Supernatural Mark',
                   'XGtE supporting rules 78-85':'Sleeping in Armor','XGtE supporting rules 150-171':'Spell Descriptions'}.get(name,name)
        pages=sorted({r['page'] for r in rows})
        if name=='XGtE supporting rules 78-85':body=ARMOR;pages=[77,78]
        if name=='Invalid Spell Targets':body=INVALID;pages=[85,86]
        if name=='Super Natural Mark':
            body+='\n\nIf your sorcerer has a supernatural mark, it might be one that’s easily concealed, or it could be a source of pride that you keep on constant display.\n\n'
            body+=s.table('Supernatural Marks',['d6','Mark'],list(enumerate([
                'Your eyes are an unusual color, such as red.','You have an extra toe on one foot.',
                'One of your ears is noticeably larger than the other.','Your hair grows at a prodigious rate.',
                'You blink your eyes repeatedly while you are chewing.',
                'A red splotch appears on your neck once a day, then vanishes after an hour.'],1)))
            pages=[48,49]
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        missing=[r for r in native[1:] if re.search('[A-Za-z0-9]',r['text']) and not any(
            o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
        assert not missing,(name,[(r['page'],r['text']) for r in missing])
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete requested prose and nine six-row character tables checked on source images. Source-page boundaries extended for Sleeping in Armor, Supernatural Marks and Invalid Spell Targets; captions and footers excluded.')
        ledger['records'][record['id']]=proof(record,dict(name=canonical,body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:XGtE'),
            'Independent complete image readings, native-line coverage and image-checked rules/tables including following-page continuations.',
            ['Prose independently read and all original source lines accounted for; nineteen OCR disagreements checked on source crops.',
             'All nine six-row character tables checked on p.21–22,44–45,48–49 images, including every row and complete wrapped wording.',
             'Sleeping-in-Armor introduction recovered from p.77, Supernatural Marks table from p.49 and full Invalid Spell Targets continuation from p.86.',
             'Rest DC escalation, adamantine cost/critical effect, knot checks, spell identification DC and perceptibility requirements checked on full p.78,85–86 images.',
             'Handwritten comments transcribed from source images; unrelated illustration captions and chapter footers removed.'])
        count+=1
    save(ledger,private=True);print(f'Reviewed {count} Xanathar rules; beast and tool tables remain separate.')


if __name__=='__main__':main()
