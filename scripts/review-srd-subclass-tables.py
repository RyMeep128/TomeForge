"""Image-checked SRD ancestry and subclass spell table reconstruction."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,load,save,proof
spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-srd-spells.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
T=re.compile(r'(?m)^\|.*(?:\n\|.*)*')


def main():
    source=s.rules.Source('SRD 5.1');ledger=load()
    folder=ROOT/'library/imported/official-srd/rules'
    records={r['name']:r for p in folder.glob('*.json') for r in [json.loads(p.read_text(encoding='utf8'))]}
    def table(title,headers,values):return '#### '+title+'\n\n'+s.table(headers,values)
    colors=['Black','Blue','Brass','Bronze','Copper','Gold','Green','Red','Silver','White']
    damage=['Acid','Lightning','Fire','Lightning','Acid','Fire','Poison','Fire','Cold','Cold']
    ancestry=list(zip(colors,damage))
    breaths=['5 by 30 ft. line (Dex. save)']*5+['15 ft. cone (Dex. save)','15 ft. cone (Con. save)','15 ft. cone (Dex. save)','15 ft. cone (Con. save)','15 ft. cone (Con. save)']
    values={
      'Dragonborn':table('Draconic Ancestry',['Dragon','Damage Type','Breath Weapon'],[[c,d,b] for (c,d),b in zip(ancestry,breaths)]),
      'Draconic Bloodline':table('Draconic Ancestry',['Dragon','Damage Type'],ancestry),
      'Life Domain':table('Life Domain Spells',['Cleric Level','Spells'],list(zip(['1st','3rd','5th','7th','9th'],['bless, cure wounds','lesser restoration, spiritual weapon','beacon of hope, revivify','death ward, guardian of faith','mass cure wounds, raise dead']))),
      'Oath of Devotion':table('Oath of Devotion Spells',['Paladin Level','Spells'],list(zip(['3rd','5th','9th','13th','17th'],['protection from evil and good, sanctuary','lesser restoration, zone of truth','beacon of hope, dispel magic','freedom of movement, guardian of faith','commune, flame strike']))),
      'The Fiend':table('Fiend Expanded Spells',['Spell Level','Spells'],list(zip(['1st','2nd','3rd','4th','5th'],['burning hands, command','blindness/deafness, scorching ray','fireball, stinking cloud','fire shield, wall of fire','flame strike, hallow'])))}
    environments={
      'Arctic':['hold person, spike growth','sleet storm, slow','freedom of movement, ice storm','commune with nature, cone of cold'],
      'Coast':['mirror image, misty step','water breathing, water walk','control water, freedom of movement','conjure elemental, scrying'],
      'Desert':['blur, silence','create food and water, protection from energy','blight, hallucinatory terrain','insect plague, wall of stone'],
      'Forest':['barkskin, spider climb','call lightning, plant growth','divination, freedom of movement','commune with nature, tree stride'],
      'Grassland':['invisibility, pass without trace','daylight, haste','divination, freedom of movement','dream, insect plague'],
      'Mountain':['spider climb, spike growth','lightning bolt, meld into stone','stone shape, stoneskin','passwall, wall of stone'],
      'Swamp':['acid arrow, darkness','water walk, stinking cloud','freedom of movement, locate creature','insect plague, scrying']}
    values['Circle of the Land']='\n\n'.join(table(n,['Druid Level','Circle Spells'],list(zip(['3rd','5th','7th','9th'],spells))) for n,spells in environments.items())
    for name,rendered in values.items():
        record=records[name];matches=list(T.finditer(record['body']));assert matches
        # Full table blocks contain all rows, including column/page continuations.
        body=record['body'][:matches[0].start()]+rendered+T.sub('',record['body'][matches[0].end():])
        if name=='Oath of Devotion':
            before,sidebar=body.split('#### Breaking Your Oath',1);body=before.rstrip()
            paladin=records['Paladin'];pages=sorted(set(paladin['sourcePages']+[33,34]))
            ledger['records'][paladin['id']]=proof(paladin,dict(body=paladin['body']+'\n\n#### Breaking Your Oath'+sidebar,sourcePages=pages),
                dict(book=source.book,sha256=source.hash,pages=pages,url=s.rules.SRD_URL),
                'Class progression and ordered prose review, plus image-checked generic oath sidebar.',
                ['Previously checked class progression and complete ordered prose retained.',
                 'Complete Breaking Your Oath sidebar checked on p.33–34 and retained with Paladin instead of a single oath.'])
        pages=record['sourcePages']
        ledger['records'][record['id']]=proof(record,dict(body=body),dict(book=source.book,sha256=source.hash,pages=pages,url=s.rules.SRD_URL),
            'Complete source wording plus individually image-checked ancestry and subclass spell table cells.',
            ['All table headers, every row/cell, saving throw abilities, breath dimensions, spell names and level thresholds checked on source page images.',
             'Joined split tables and wrapped spell names; promoted table titles to headings without discarding cells.',
             'Circle spells retain all seven SRD environments and their four rows; no PHB-only environment is invented.',
             'Generic druid and paladin sidebars retained with their base class records.'])
    save(ledger);print(f'Reviewed {len(values)} ancestry/subclass records and the relocated oath sidebar.')


if __name__=='__main__':main()
