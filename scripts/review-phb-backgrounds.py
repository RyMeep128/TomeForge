"""PHB background wording and every roll-table cell checked on p.127–141 images."""
import copy
import importlib.util
import json
import re
from source_review import ROOT,baseline,load,save,proof

spec=importlib.util.spec_from_file_location('s',ROOT/'scripts/review-phb-subclasses.py')
s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
rules=s.ocr.rules
MAIN={
 'Acolyte':[51,69,83,94,105], 'Charlatan':[51,66,78,93,105], 'Criminal':[38,54,66,77,88],
 'Entertainer':[41,54,67,79,89], 'Folk Hero':[47,60,73,85,97], 'Guild Artisan':[75,92,105,118,130],
 'Hermit':[50,65,78,91,102], 'Noble':[59,76,90,101,111], 'Outlander':[42,60,72,84,95],
 'Sage':[35,52,65,77,88], 'Sailor':[40,53,66,78,87], 'Soldier':[46,60,72,82,92], 'Urchin':[34,45,59,71,80],
}
AUX={
 'Charlatan':(27,36,'Scam',6,None),
 'Criminal':(20,25,'Specialty',8,'Blackmailer;Burglar;Enforcer;Fence;Highway robber;Hired killer;Pickpocket;Smuggler'),
 'Entertainer':(18,24,'Entertainer Routine',10,'Actor;Dancer;Fire-eater;Jester;Juggler;Instrumentalist;Poet;Singer;Storyteller;Tumbler'),
 'Folk Hero':(18,34,'Defining Event',10,None),
 'Guild Artisan':(22,43,'Guild Business',20,'Alchemists and apothecaries;Armorers, locksmiths, and finesmiths;Brewers, distillers, and vintners;Calligraphers, scribes, and scriveners;Carpenters, roofers, and plasterers;Cartographers, surveyors, and chart-makers;Cobblers and shoemakers;Cooks and bakers;Glassblowers and glaziers;Jewelers and gemcutters;Leatherworkers, skinners, and tanners;Masons and stonecutters;Painters, limners, and sign-makers;Potters and tile-makers;Shipwrights and sailmakers;Smiths and metal-forgers;Tinkers, pewterers, and casters;Wagon-makers and wheelwrights;Weavers and dyers;Woodcarvers, coopers, and bowyers'),
 'Hermit':(17,30,'Life of Seclusion',8,None),
 'Outlander':(23,29,'Origin',10,'Forester;Trapper;Homesteader;Guide;Exile or outcast;Bounty hunter;Pilgrim;Tribal nomad;Hunter-gatherer;Tribal marauder'),
 'Sage':(13,19,'Specialty',8,'Alchemist;Astronomer;Discredited academic;Librarian;Professor;Researcher;Wizard’s apprentice;Scribe'),
 'Soldier':(25,31,'Specialty',8,'Officer;Scout;Infantry;Cavalry;Healer;Quartermaster;Standard bearer;Support staff (cook, blacksmith, or the like)'),
}


def table(title,count,values):
    assert len(values)==count,(title,len(values),count)
    return '#### '+title+'\n\n| d'+str(count)+' | '+title+' |\n| --- | --- |\n'+'\n'.join('| '+str(i)+' | '+text+' |' for i,text in enumerate(values,1))


def correct_values(name,title,values):
    fixes={
        ('Criminal','Ideal',5):lambda v:v.rstrip()+' (Good)',
        ('Criminal','Bond',5):lambda v:v.replace('because of I mistake','because of a mistake'),
        ('Entertainer','Bond',3):lambda v:re.sub('^T idolize','I idolize',v),
        ('Folk Hero','Defining Event',7):lambda v:v.replace('Symbolic act of protect','symbolic act of protest'),
        ('Noble','Ideal',2):lambda v:v.replace('Independence,','Independence.'),
        ('Soldier','Ideal',5):lambda v:v.replace('Nation,','Nation.'),
        ('Hermit','Bond',2):lambda v:v.replace('Seclusion','seclusion'),
        ('Hermit','Life of Seclusion',2):lambda v:v.rstrip('.')+'.',
        ('Guild Artisan','Bond',1):lambda v:v.replace('Someone worthy','someone worthy'),
        ('Sailor','Personality Trait',7):lambda v:v.replace('Someone else','someone else'),
    }
    return [fixes.get((name,title,i),lambda v:v)(v) for i,v in enumerate(values)]


def values_from_rows(source,rows,count,title):
    values=[]
    for row in rows:
        native=min((r for r in source.page(row['page']) if r['col']==row['col']),key=lambda r:abs(r['y']-row['y']))
        native_text=re.sub(r'^S\s','5 ',native['text'])
        match=re.match(r'^(\d{1,2})\s',native_text)
        text=row['text']
        if title=='Noble Personality Trait' and text.startswith('If you do me an injury'):
            values.append(text);continue
        if title=='Sailor Personality Trait' and text.startswith('I enjoy sailing into new ports'):
            values.append(text);continue
        if title=='Soldier Personality Trait' and text.startswith("I've lost too many friends"):
            values.append(text);continue
        if title.endswith(' Ideal') and re.match(r'^(?:Tradition|Charity|Change|Power|Faith|Aspiration|Independence|Fairness|Creativity|Friendship|Honor|Freedom|Greed|People|Redemption|Beauty|Honesty|Respect|Might|Sincerity|Destiny|Community|Generosity|Greater Good|Logic|Free Thinking|Live and Let Live|Self-Knowledge|Responsibility|Family|Noble Obligation|Glory|Knowledge|No Limits|Self-Improvement|Mastery|Nation|Retribution)\.\s',text):
            values.append(text)
            continue
        if match and int(match[1])==len(values)+1:
            text=re.sub(r'^'+match[1]+r'\s*','',text)
            values.append(text)
        elif re.search(r'(?:Personality\s*Trait|^.*?Ideal$|^.*?Bond$|^.*?Flaw$|Life\s*of\s*Seclusion)',text,re.I) and not re.match(r'^\d',text):
            continue
        else:
            assert values,(title,row['page'],text,native['text'])
            values[-1]+=' '+text
    assert len(values)==count,(title,len(values),count,values)
    return values


def main():
    source=rules.Source('PHB-2014');ledger=load(private=True)
    entries=json.loads((ROOT/'private/reference/source-review/phb-background-ocr-comparison.json').read_text(encoding='utf8'))
    ds=json.loads((ROOT/'private/reference/source-review/phb-background-reading-discrepancies.json').read_text(encoding='utf8'))['disagreements']
    choices={}
    for index,d in enumerate(ds):
        text=d['english']
        if index==0:text='1 I idolize a particular hero of my faith, and constantly'
        if index==1:text='3 I owe my life to the priest who took me in when my'
        if index==15:text='3 I owe my guild a great debt for forging me into the'
        if index==17:text='8 I was a pilgrim in search of a person, place, or relic of'
        if index==20:text='2 I hide a truly scandalous secret that could ruin my'
        if index==31:text=text.replace('Live.ldeals','Live. Ideals')
        choices[(d['name'],d['page'],d['col'],d['y'])]=text
    candidates=[]
    for entry in entries:
        record=baseline(json.loads((ROOT/'private/content/rules-import'/(entry['id']+'.json')).read_text(encoding='utf8')))
        assert record['kind']=='background'
        rows=copy.deepcopy(entry['rows'])
        for row in rows:
            row['text']=s.normalize(choices.get((entry['name'],row['page'],row['col'],row['y']),row['text']))
        replacements={};omit=set();tables={}
        bounds=MAIN[entry['name']]
        for title,count,first,last in zip(['Personality Trait','Ideal','Bond','Flaw'],[8,6,6,6],bounds,bounds[1:]):
            values=values_from_rows(source,rows[first+1:last],count,entry['name']+' '+title)
            values=correct_values(entry['name'],title,values)
            replacements[first]=table(title,count,values);omit.update(range(first,last));tables[title]=values
        if entry['name'] in AUX:
            first,last,title,count,manual=AUX[entry['name']]
            values=manual.split(';') if manual else values_from_rows(source,rows[first+1:last],count,entry['name']+' '+title)
            values=correct_values(entry['name'],title,values)
            replacements[first]=table(title,count,values);omit.update(range(first,last));tables[title]=values
        if entry['name']=='Noble':omit.update(range(118,128))
        output=[]
        for index,row in enumerate(rows):
            if index in replacements:output.append(dict(rendered=replacements[index]))
            if index not in omit:output.append(row)
        if entry['name']=='Noble':output.append(dict(rendered=rules.markdown(rows[118:128])))
        body=rules.markdown(output)
        skills={
            'Acolyte':'Insight, Religion','Charlatan':'Deception, Sleight of Hand','Criminal':'Deception, Stealth',
            'Entertainer':'Acrobatics, Performance','Folk Hero':'Animal Handling, Survival',
            'Guild Artisan':'Insight, Persuasion','Hermit':'Medicine, Religion','Noble':'History, Persuasion',
            'Outlander':'Athletics, Survival','Sage':'Arcana, History','Sailor':'Athletics, Perception',
            'Soldier':'Athletics, Intimidation','Urchin':'Sleight of Hand, Stealth'}
        body,n=re.subn(r'Skill Proficiencies\s*:?\s*.*?(?=Tool Proficiencies|Languages|Equipment)',
            '\n\n**Skill Proficiencies:** '+skills[entry['name']]+'\n\n',body,count=1)
        assert n==1,entry['name']
        for label in ['Tool Proficiencies','Languages','Equipment']:
            body=re.sub(re.escape(label)+r'\s*:?\s*','\n\n**'+label+':** ',body,count=1)
        body=body.replace('musicalinstrument','musical instrument').replace("thieves'tools","thieves’ tools")
        body=body.replace('piece of a banner, a set','piece of a banner), a set')
        body=body.replace('this ointmentnothing','this ointment—nothing')
        body=body.replace('small knife a letter','small knife, a letter').replace('ten days How','ten days. How')
        headings={rules.key(h):h for h in re.findall(r'(?m)^#### (.*)$',record['body'])}
        for h in ['Feature: Shelter of the Faithful','Feature: False Identity','Feature: Criminal Contact',
                  'Feature: By Popular Demand','Feature: Rustic Hospitality','Feature: Guild Membership',
                  'Feature: Discovery','Feature: Position of Privilege','Feature: Wanderer','Feature: Researcher',
                  'Feature: Ship’s Passage','Feature: Military Rank','Feature: City Secrets',
                  'Variant Criminal: Spy','Variant Entertainer: Gladiator','Variant Guild Artisan: Guild Merchant',
                  'Variant Noble: Knight','Variant Feature: Retainers','Variant Sailor: Pirate','Variant Feature: Bad Reputation']:
            headings[rules.key(h)]=h
        body=re.sub(r'(?m)^#### (.*)$',lambda m:'#### '+headings.get(rules.key(m[1]),m[1]),body)
        body=re.sub(r'\n{3,}','\n\n',body).strip()
        native=source.span(tuple(entry['start']),tuple(entry['end']))
        missing=[r for r in native[1:] if re.search('[A-Za-z0-9]',r['text']) and not any(
            o['page']==r['page'] and o['col']==r['col'] and abs(o['y']-r['y'])<9 for o in rows)]
        candidates.append(dict(id=entry['id'],name=entry['name'],body=body,tables=tables,missing=missing))
        print(entry['name'],'tables:',[(t,len(v)) for t,v in tables.items()],'uncovered:',[(r['page'],r['text']) for r in missing])
        assert all(entry['name']=='Criminal' and r['text']=='(Good)' for r in missing),entry['name']
        if entry['name']=='Criminal':assert 'Redemption. There' in body and ' (Good) |' in body
        if entry['name']=='Noble':assert 'in exchange for training on his or her own path' in body
        provenance=copy.deepcopy(record['provenance'])
        provenance['corrections'].append('All background wording and roll-table cells checked against full PHB p.127–141 page images, with independent image OCR and complete embedded-line coverage. Repaired lost roll ordinals, skill separators, omitted Good alignment and Knight/Retainers reading order.')
        pages=sorted({r['page'] for r in rows})
        ledger['records'][record['id']]=proof(record,dict(body=body,sourcePages=pages,provenance=provenance),
            dict(book=source.book,sha256=source.hash,pages=pages,url='local-source:PHB-2014'),
            'Full-page source-image comparison of every background and table cell, supported by two independent OCR readings.',
            ['1320 lines agreed across recognizers, four matched embedded text, and all thirty-seven other readings checked on source crops.',
             'All fifteen source pages inspected; every personality, ideal, bond, flaw, specialty, scam, event, guild, seclusion and origin row checked individually.',
             'Restored Criminal Redemption’s omitted Good alignment and source-confirmed prose/skill delimiters and starting-equipment parentheses.',
             'Retainers sidebar retained after the complete Knight description, joining its interrupted squire-training sentence.',
             'All thirteen backgrounds retain their features, complete equipment lists, suggested characteristics and printed variants.'])
    (ROOT/'private/reference/source-review/phb-background-candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    save(ledger,private=True)


if __name__=='__main__':main()
