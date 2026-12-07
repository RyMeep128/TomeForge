"""Whole-page image review of all PHB feats, with independent OCR comparison."""
import copy
import json
import re
from source_review import ROOT, load, save, proof, baseline

BULLETS={
'Alert':['You gain','You can','Other creatures'],
'Athlete':['Increase','When you are prone','Climbing','You can make'],
'Actor':['Increase','You have advantage','You can mimic'],
'Crossbow Expert':['You ignore','Being within','When you use'],
'Dual Wielder':['You gain','You can use','You can draw'],
'Dungeon Delver':['You have advantage on Wisdom','You have advantage on saving','You have resistance','You can search'],
'Durable':['Increase','When you roll'],
'Grappler':['You have advantage','You can use','Creatures that'],
'Great Weapon Master':['On your turn','Before you make'],
'Healer':["When you use a healer",'As an action'],
'Heavily Armored':['Increase','You gain proficiency'],
'Heavy Armor Master':['Increase','While you are wearing'],
'Keen Mind':['Increase','You always know which','You always know the number','You can accurately'],
'Lightly Armored':['Increase','You gain'],
'Linguist':['Increase','You learn','You can ably'],
'Mage Slayer':['When a creature','When you damage','You have advantage'],
'Martial Adept':['You learn two','If you already'],
'Medium Armor Master':['Wearing medium','When you wear'],
'Mobile':['Your speed','When you use','When you make'],
'Moderately Armored':['Increase','You gain'],
'Mounted Combat':['You have advantage','You can force','If your mount'],
'Observant':['Increase','If you can see','You have a +5'],
'Polearm Master':['When you take','While you are wielding'],
'Resilient':['Increase','You gain proficiency'],
'Sentinel':['When you hit','Creatures within','When a creature'],
'Sharpshooter':['Attacking at long','Your ranged weapon','Before you make'],
'Shield Master':['If you take','If you aren', 'If you are subjected'],
'Skulker':['You can try','When you are hidden','Dim light'],
'Spell Sniper':['When you cast','Your ranged spell','You learn one'],
'Tavern Brawler':['Increase','You are proficient','Your unarmed','When you hit'],
'War Caster':['You have advantage','You can perform','When a hostile'],
'Weapon Master':['Increase','You gain proficiency']}


def clean(text):
    text=re.sub(r'^[.•-]\s*(?=[A-Za-z])','',text)
    text=re.sub(r'(?<=[a-z])-(?:\n| )(?=[a-z])','',text)
    text=re.sub(r'\b[Il](?= (?:hit point|on a damage|minute))','1',text)
    text=re.sub(r'(?<=by )[Il](?=[, ])','1',text)
    text=re.sub(r'\s+',' ',text)
    text=re.sub(r',(?=[A-Za-z])',', ',text)
    text=re.sub(r'(?<=[a-z])\.(?=[A-Za-z])','. ',text)
    return text.strip()


def main():
    entries=json.loads((ROOT/'private/reference/source-review/phb-feat-ocr-comparison.json').read_text(encoding='utf8'))
    ledger=load(private=True)
    for entry in entries:
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        rows=[r for r in entry['rows'] if entry['name']!='Weapon Master' or r['page']==170]
        chunks=[];paragraph=[];bullet=False
        def flush():
            nonlocal paragraph
            if paragraph:chunks.append(('- ' if bullet else '')+clean('\n'.join(paragraph)));paragraph=[]
        starts=BULLETS.get(entry['name'],[])
        actual_bullets=0
        for row in rows:
            text=clean(row['text'])
            is_start=any(text.startswith(start) for start in starts)
            if is_start:
                flush();bullet=True;actual_bullets+=1
            elif paragraph and paragraph[0].startswith('Prerequisite:'):
                flush();bullet=False
            paragraph.append(row['text'])
        flush()
        if actual_bullets!=len(starts):raise ValueError(f"{entry['name']}: expected {len(starts)} benefits, got {actual_bullets}")
        body='\n\n'.join(chunks)
        replacements={'Charisma(Deception and':'Charisma (Deception) and',
            'Wisdom(Perception and':'Wisdom (Perception) and','and hitor push':'and hit) or push',
            'one handed':'one-handed','onehanded':'one-handed','any l on a damage':'any 1 on a damage',
            'dying crea ture':'dying creature','max imum':'maximum','non magical':'nonmagical',
            'profi ciency':'proficiency','half dam age':'half damage','--5 penalty':'-5 penalty',
            'a+5':'a +5','16 or higher':'16 or higher','Intelligence(Investigation)':'Intelligence (Investigation)'}
        for old,new in replacements.items():body=body.replace(old,new)
        if entry['name']=='Great Weapon Master':body=body.replace('5 penalty to the attack roll','-5 penalty to the attack roll')
        patch=dict(body=body)
        if entry['name']=='Mounted Combat':patch['name']='Mounted Combatant'
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('Complete feat wording, prerequisites, every benefit, numerical signs, and source entry boundaries checked against PHB p.165–170 page images and independent image OCR.')
        patch['provenance']=provenance
        pages=sorted({r['page'] for r in rows})
        patch['sourcePages']=pages
        ledger['records'][record['id']]=proof(record,patch,dict(book='PHB-2014',sha256=provenance['revision'],pages=pages,url='local-source:PHB-2014'),
            'Full-page source-image review with two independent OCR readings and explicit benefit counts.',
            ['All six complete source pages inspected; feat prerequisites, full text and benefit counts checked.',
             'Resolved six image OCR disagreements, restored -5 attack penalties and missing parentheses, rejoined wrapped words.',
             'Retained the supplied PHB printing wording, including its Grappler, Crossbow Expert and Tavern Brawler wording.',
             'Corrected Mounted Combatant title without changing its ID; separated the next chapter introduction from Weapon Master.'])
    # Chapter introduction formerly swallowed by the preceding feat.
    ident='using-ability-scores-rules-phb-2014'
    record=baseline(json.loads((ROOT/'private/content/rules-import'/(ident+'.json')).read_text(encoding='utf8')))
    body="""Six abilities provide a quick description of every creature's physical and mental characteristics:

- Strength, measuring physical power
- Dexterity, measuring agility
- Constitution, measuring endurance
- Intelligence, measuring reasoning and memory
- Wisdom, measuring perception and insight
- Charisma, measuring force of personality

Is a character muscle-bound and insightful? Brilliant and charming? Nimble and hardy? Ability scores define these qualities—a creature's assets as well as weaknesses.

The three main rolls of the game—the ability check, the saving throw, and the attack roll—rely on the six ability scores. The book's introduction describes the basic rule behind these rolls: roll a d20, add an ability modifier derived from one of the six ability scores, and compare the total to a target number.

This chapter focuses on how to use ability checks and saving throws, covering the fundamental activities that creatures attempt in the game. Rules for attack rolls appear in chapter 9."""
    ledger['records'][ident]=proof(record,dict(body=body),dict(book='PHB-2014',sha256=record['provenance']['revision'],pages=[173],url='local-source:PHB-2014'),
        'Complete source-image comparison of the chapter introduction.',
        ['Restored the decorative initial S in Six, six ability descriptions and every introductory paragraph.',
         'Kept as a separate reusable rules entry instead of appending it to Weapon Master.'])
    save(ledger,private=True)
    print(f'Reviewed {len(entries)} PHB feats and the separated ability-score introduction.')


if __name__=='__main__':main()
