"""Explicit online inventory maintenance; names/access metadata only, no item text.

Checks official source navigation and indexes the official 2014 DMG rarity list.
Network failures remain unresolved; the bibliography is not an exhaustive list
of organized-play or periodical publications.
"""
import concurrent.futures
import hashlib
import importlib.util
import json
import re
import urllib.request
from urllib.parse import urljoin
from datetime import datetime, timezone
from pathlib import Path
import pymupdf as fitz

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('items', ROOT/'scripts/import-magic-items.py')
items = importlib.util.module_from_spec(spec); spec.loader.exec_module(items)
SOURCES = [
 ('DMG-2014','Dungeon Master\'s Guide (2014)','dmg-2014'),
 ('XGtE','Xanathar\'s Guide to Everything','xgte'), ('TCoE','Tasha\'s Cauldron of Everything','tcoe'),
 ('GGtR','Guildmasters\' Guide to Ravnica','ggtr'), ('ERftLW','Eberron: Rising from the Last War','erftlw'),
 ('EGtW','Explorer\'s Guide to Wildemount','egtw'), ('MOoT','Mythic Odysseys of Theros','moot'),
 ('FToD','Fizban\'s Treasury of Dragons','ftod'), ('AAG','Astral Adventurer\'s Guide','sais'),
 ('DSotDQ','Dragonlance: Shadow of the Dragon Queen','dsotdq'),
 ('BGotG','Bigby Presents: Glory of the Giants','bgg'), ('BMT','The Book of Many Things','tbomt'),
 ('AI','Acquisitions Incorporated','ai'), ('SCC','Strixhaven: A Curriculum of Chaos','sacoc'),
 ('SCAG','Sword Coast Adventurer\'s Guide','scag'), ('VRGtR','Van Richten\'s Guide to Ravenloft','vrgtr'),
 ('PSA','Planescape: Adventures in the Multiverse','paitm'),
 ('HotDQ','Hoard of the Dragon Queen','hotdq'), ('RoT','The Rise of Tiamat','trot'),
 ('PotA','Princes of the Apocalypse','pota'), ('OotA','Out of the Abyss','oota'),
 ('CoS','Curse of Strahd','cos'), ('SKT','Storm King\'s Thunder','skt'),
 ('TftYP','Tales from the Yawning Portal','tftyp'), ('ToA','Tomb of Annihilation','toa'),
 ('WDH','Waterdeep: Dragon Heist','wdh'), ('WDotMM','Waterdeep: Dungeon of the Mad Mage','wdotmm'),
 ('GoS','Ghosts of Saltmarsh','gos'), ('BGDiA','Baldur\'s Gate: Descent into Avernus','bgdia'),
 ('IDRotF','Icewind Dale: Rime of the Frostmaiden','idrotf'),
 ('CM','Candlekeep Mysteries','cm'), ('WBtW','The Wild Beyond the Witchlight','twbtw'),
 ('JttRC','Journeys through the Radiant Citadel','jtt rc'.replace(' ','')),
 ('KftGV','Keys from the Golden Vault','kftgv'), ('PaBTSO','Phandelver and Below: The Shattered Obelisk','pabtso'),
 ('LMoP','Lost Mine of Phandelver','lmop'), ('DoIP','Dragon of Icespire Peak','doip'),
 ('DoSI','Dragons of Stormwreck Isle','dosi'), ('SLW','Storm Lord\'s Wrath','slw'),
 ('SDW','Sleeping Dragon\'s Wake','sdw'), ('DC','Divine Contention','dc'),
 ('LLK','Lost Laboratory of Kwalish','llok'), ('IMR','Infernal Machine Rebuild','imr'),
 ('LR','Locathah Rising','lr'), ('OGA','One Grung Above','oga'),
 ('AWM','Adventure with Muk','awm'), ('DIP','The Lost Dungeon of Rickedness: Big Rick Energy','rmbre'),
 ('HAT','Honor Among Thieves: Thieves\' Gallery','hat-tg'),
]


def check(source):
    code, title, route = source; url = f'https://www.dndbeyond.com/sources/dnd/{route}'
    row = dict(code=code, title=title, url=url, audited=False, status='source-missing', checkedAt=datetime.now(timezone.utc).isoformat())
    if code in ('XGtE','TCoE'):
        row.update(status='transcribed-awaiting-review', localSource=True)
    try:
        request = urllib.request.Request(url, headers={'User-Agent':'TomeForge source availability research'})
        with urllib.request.urlopen(request, timeout=12) as response:
            text = response.read().decode('utf8', errors='replace'); final = response.url
        row.update(finalUrl=final, httpStatus=200,
                   access='store-redirect' if 'marketplace.' in final else 'navigation-only-unverified',
                   note='Navigation/access check only; no full-text availability or coverage inferred.')
        chapters=[]
        for href,label in re.findall(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', text, re.S):
            label=re.sub('<[^>]+>','',label)
            if '/sources/dnd/' + route + '/' in href and re.search(r'magic.?items|treasures|magicitems',label+' '+href,re.I):
                chapter=urljoin(url,href).split('#')[0]
                if chapter not in chapters: chapters.append(chapter)
        row['itemChapters']=[]
        for chapter in chapters[:3]:
            entry=dict(url=chapter)
            try:
                with urllib.request.urlopen(chapter,timeout=12) as response:
                    entry.update(finalUrl=response.url, access='store-redirect' if 'marketplace.' in response.url else 'text-unverified')
            except Exception as error: entry.update(access='unavailable',error=str(error))
            row['itemChapters'].append(entry)
    except Exception as error: row.update(access='unavailable', error=str(error))
    return row


def main():
    sources = list(concurrent.futures.ThreadPoolExecutor(max_workers=4).map(check, SOURCES))
    url = 'https://media.wizards.com/2014/downloads/dnd/MagicItemsRarity_printerfriendly.pdf'
    file = ROOT/'tmp/pdfs/MagicItemsRarity_printerfriendly.pdf'
    file.parent.mkdir(parents=True,exist_ok=True)
    if not file.exists(): file.write_bytes(urllib.request.urlopen(url, timeout=25).read())
    doc = fitz.open(file); names = []
    for page in doc:
        lines = []
        for block in page.get_text('dict')['blocks']:
            for line in block.get('lines', []):
                x,y,_,_ = line['bbox']
                text = ''.join(span['text'] for span in line['spans'])
                if 35 < y < 737: lines.append((0 if x < 220 else 1 if x < 380 else 2, y, text))
        for _,_,raw in sorted(lines):
            name = items.clean(raw)
            if not name or name.isdigit() or name.endswith('Items') or name in ['Magic Items by Rarity','(continued)', 'Artifacts', 'Sentient Magic Items']: continue
            if names and (name.startswith('(') or names[-1].endswith(('against','Figurine of wondrous power','Instrument of the bard', 'frost or'))): names[-1] += ' '+name
            else: names.append(name)
    items.save(ROOT/'data/research/magic-item-sources.json',dict(cutoff='2023-12-31', sources=sources,
        limitations=['Bibliography is a research queue, not proof of a complete item universe.',
                     'Organized-play and periodical publication coverage remains unaudited.',
                     'Official source route failures may reflect URL changes or access restrictions.'],
        dmgIndex=dict(url=url, sha256=hashlib.sha256(file.read_bytes()).hexdigest(), names=sorted(set(names)))))
    print(f'Checked {len(sources)} official source routes; indexed {len(set(names))} DMG item/variant names.')


if __name__=='__main__': main()
