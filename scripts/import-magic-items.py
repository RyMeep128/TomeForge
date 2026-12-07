"""Acquire pinned CC SRD items explicitly; transcribe supplied PDFs into private JSON.

python scripts/import-magic-items.py --acquire
Subsequent runs are offline. Requires pymupdf. Extraction is source-located and
does not claim human review; ambiguous OCR remains visible in the review report.
"""
import argparse
import hashlib
import json
import re
import unicodedata
import urllib.request
from pathlib import Path
import pymupdf as fitz

ROOT = Path(__file__).resolve().parents[1]
REV = '7d21c969d9290259a04ab678addc6c758f4ffa03'
SRD_URL = f'https://raw.githubusercontent.com/open5e/open5e-api/{REV}/data/v1/wotc-srd/MagicItem.json'
OFFICIAL_SRD = 'https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf'


def source_config(book):
    registry=ROOT/'sourcebooks/registry.local.json'
    config=json.loads(registry.read_text(encoding='utf8'))[book]
    if config['edition']!='2014':raise ValueError('Expected a 2014 source: '+book)
    return registry,config


def source_pdf(book):
    registry,config=source_config(book)
    return registry.parent/config['file']


def source_sheet(book,number):
    _,config=source_config(book)
    matches=[r['pdfStart']+number-r['printedStart']-1 for r in config['pageMap'] if r['printedStart']<=number<=r['printedEnd']]
    if len(matches)!=1:raise ValueError(f'{book} p.{number}: missing or ambiguous printed-page mapping')
    return matches[0]


def save(path, value):
    if path.is_relative_to(ROOT/'private/content') and isinstance(value,dict) and value.get('id'):
        from source_review import apply,load
        value=apply(value,load(private=True)['records'])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def apply_saved_reviews(folders):
    """Apply proofs after all extraction stages, never to intermediate records."""
    from source_review import apply,load
    reviews={**load()['records'],**load(private=True)['records']}
    for folder in folders:
        for path in (ROOT/folder).glob('*.json'):
            record=json.loads(path.read_text(encoding='utf8'))
            if record.get('id') in reviews:save(path,apply(record,reviews))


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', unicodedata.normalize('NFKD', text).lower()).strip('-')


def key(text):
    return re.sub('[^a-z0-9]', '', text.lower())


def clean(text):
    text = text.replace('\xad\n', '').replace('\xad', '').replace('\ufb01', 'fi').replace('\ufb02', 'fl')
    text = text.replace('\u2011', '-').replace('\u2010', '-').replace('\u2019', "'").replace('\u2018', "'")
    text = re.sub(r'(?<=[a-z])-\s*\n(?=[a-z])', '', text)
    text = re.sub(r'\s+', ' ', text).strip()
    # Only unambiguous recurrent OCR substitutions; no inferred game mechanics.
    text = re.sub(r'\b[lI]d(?=\d)', '1d', text)
    text = re.sub(r'\bdl(?=\d|\b)', 'd1', text)
    text = re.sub(r'\b(\d+)dl(\d*)\b', r'\1d1\2', text)
    text = text.replace('ldl O', '1d10').replace('l d8', '1d8').replace('dlOO', 'd100').replace('lOdlO', '10d10').replace('SO-foot', '50-foot').replace('lggwilv', 'Iggwilv').replace('SpelJs', 'Spells').replace('SpeJJs', 'Spells').replace('G reen', 'Green').replace('Meta magic', 'Metamagic').replace('Dark lord', 'Darklord').replace(')ander', 'Jander').replace('lncendax', 'Incendax')
    text = re.sub(r'(?<=\d) (?=\d)', '', text)
    text = text.replace('a n d', 'and').replace('func· tion', 'function').replace('vanis hes', 'vanishes').replace('within S miles', 'within 5 miles')
    text = text.replace('ldG', '1d6').replace('l day', '1 day').replace('l workweek', '1 workweek')
    text = text.replace('SO gp', '50 gp').replace('spell scroJ/s', 'spell scrolls')
    text = text.replace('comm on', 'common').replace('m edium', 'medium')
    text = text.replace('(+l)', '(+1)').replace('(+I)', '(+1)').replace('fi re', 'fire')
    text = re.sub(r'\b(DC|AC) (\d) (\d)\b', r'\1 \2\3', text)
    return text


def source_lines(page, book, number):
    result = []
    bottom = 730 if book == 'TCoE' else 741 if book == 'XGtE' else 739
    for b in page.get_text('dict')['blocks']:
        for line in b.get('lines', []):
            text = ''.join(s['text'] for s in line['spans'])
            box = line['bbox']
            if not text.strip() or box[1] < 22 or box[1] > bottom:
                continue
            if max(s['size'] for s in line['spans']) < 6.5 and not text.strip().isdigit() and text.strip() != 'Huge construct':
                continue  # tiny art captions, not the item text
            result.append(dict(text=text, box=box, page=number,
                               col=int(box[0] > page.rect.width / 2),
                               fonts=[s['font'] for s in line['spans']],
                               size=max(s['size'] for s in line['spans'])))
    return sorted(result, key=lambda l: (l['col'], round(l['box'][1], 1), l['box'][0]))


# Tables located against supplied Tasha page images. Row starts preserve wrapped
# cells; the two-page Teeth table is one four-column Markdown table per fragment.
TABLES = {
    119: [(dict(rect=(58, 300, 282, 462), xs=[58, 96, 178, 282],
                ys=[317, 331, 345, 360, 374, 389, 403, 418, 432, 447],
                headers=['d10', 'Damage Type', 'Color'], labels=list(map(str, range(1, 11)))))],
    122: [dict(rect=(49, 306, 277, 379), xs=[49, 113, 277], ys=[321, 336, 364],
               headers=['Rarity', 'AC'], labels=['Uncommon', 'Rare', 'Very rare'])],
    124: [dict(rect=(51, 291, 282, 500), xs=[51, 87, 282], ys=[307, 335, 350, 364, 379, 406, 421, 474],
               headers=['d100', 'Effect'], labels=['1-25', '26-45', '46-60', '61-70', '71-80', '81-85', '86-90', '91-00'])],
    127: [dict(rect=(60, 329, 284, 532), xs=[60, 85, 284], ys=[344, 372, 399, 453],
               headers=['d4', 'Property'], labels=['1', '2', '3', '4'])],
    130: [dict(rect=(305, 201, 532, 435), xs=[305, 342, 431, 532],
               ys=[217, 232, 246, 261, 276, 290, 305, 319, 334, 348, 363, 378, 392, 406, 421],
               headers=['d100', 'Card', 'Soul'], labels=[*map(str, range(1, 15)), '15-00'])],
    134: [dict(rect=(50, 85, 277, 290), xs=[50, 74, 277], ys=[101, 155, 208, 249],
               headers=['d4', 'Property'], labels=['1', '2', '3', '4'])],
    135: [dict(rect=(59, 580, 282, 695), xs=[59, 102, 160, 224, 253, 282],
               ys=[606, 621, 635, 650, 664, 679],
               headers=['Spell Level', 'Rarity', 'Spellcasting Ability Modifier', 'Save DC', 'Attack Bonus'],
               labels=['Cantrip', '1st', '2nd', '3rd', '4th', '5th'])],
    136: [dict(rect=(50, 306, 535, 714), xs=[50, 78, 171, 260, 535],
               ys=[322, 363, 391, 431, 472, 513, 553, 646],
               headers=['d20', 'Tale and Tooth', 'Creatures Summoned', 'Implanted Effect'], labels=list(map(str, range(1, 9))), wide=True)],
    137: [dict(rect=(62, 28, 548, 724), xs=[62, 90, 184, 273, 548],
               ys=[44, 85, 126, 180, 234, 287, 367, 434, 474, 502, 595, 662],
               headers=['d20', 'Tale and Tooth', 'Creatures Summoned', 'Implanted Effect'], labels=list(map(str, range(9, 21))), wide=True)],
}


def markdown_table(page, spec):
    rows = [spec['headers'], ['---'] * len(spec['headers'])]
    for i, y in enumerate(spec['ys']):
        bottom = spec['ys'][i + 1] - .2 if i + 1 < len(spec['ys']) else spec['rect'][3]
        cells = [spec['labels'][i]]
        for a, b in zip(spec['xs'][1:-1], spec['xs'][2:]):
            words = [w for w in page.get_text('words') if a - .5 <= w[0] < b - .5 and y - 2 <= w[1] < bottom - 2]
            grouped = []
            for w in sorted(words, key=lambda w:w[1]):
                if not grouped or w[1] - grouped[-1][0][1] > 4: grouped.append([])
                grouped[-1].append(w)
            text = '\n'.join(' '.join(w[4] for w in sorted(ws, key=lambda w:w[0])) for ws in grouped)
            cells.append(clean(text).replace('|', '\\|'))
        for row_index,col_index,value in spec.get('patches',[]):
            if row_index==i:cells[col_index]=value
        rows.append(cells)
    return '\n'.join('| ' + ' | '.join(row) + ' |' for row in rows)


def extract_book(file, book, first, last, frames=None):
    doc = fitz.open(file)
    lines = []
    for number in range(first, last + 1):
        page = doc[source_sheet(book,number)]
        current = source_lines(page, book, number)
        if book == 'TCoE':
            current = [l for l in current if not (number == 136 and l['text'].strip().isupper() and 'TEETH' in l['text'])]
            for spec in TABLES.get(number, []):
                x0, y0, x1, y1 = spec['rect']
                current = [l for l in current if not (x0 - 2 <= l['box'][0] < x1 and y0 <= l['box'][1] < y1)]
                current.append(dict(text=markdown_table(page, spec), box=spec['rect'], page=number,
                                    col=2 if spec.get('wide') else int(x0 > page.rect.width / 2), table=True, fonts=[], size=9))
        # Remove art labels and one lore-only sidebar without interrupting the
        # mechanically significant continuation in the opposite column.
        if book == 'TCoE':
            current = [l for l in current if not (number == 131 and l['col'] == 0 and l['box'][1] < 332)]
            current = [l for l in current if l.get('table') or l['size'] >= 6.5 or l['text'].strip() == 'Huge construct']
            current = [l for l in current if not (number == 132 and l['col'] == 1 and l['box'][1] >= 175)]
        current.sort(key=lambda l: (l['col'], round(l['box'][1], 1), l['box'][0]))
        if book == 'XGtE' and number == 140:
            current = [l for l in current if l['col'] == 0 and l['box'][1] < 588]
        lines.extend(current)
    category = re.compile(r'^(?:Wondrous item|Armor \(|Weapon \(|Rod,|Ring,|Staff,|Wand,|Potion,|Scroll,)')
    starts = []
    for i, line in enumerate(lines):
        if category.match(clean(line['text'])) and i and (lines[i-1]['text'].strip().upper() == lines[i-1]['text'].strip() or book == 'TCoE' and 11 < lines[i-1]['size'] < 12):
            starts.append(i-1)
    records = []
    corrections = {'B OOT S OF FALSE TRACKS': 'Boots of False Tracks', "REWARD'S HANDY SPICE POUCH": "Heward's Handy Spice Pouch", 'ORB OFT!ME': 'Orb of Time', 'STAFF OF F LOWERS': 'Staff of Flowers', 'UNBREAKABL E ARROW': 'Unbreakable Arrow', 'BARRIER TATTQO': 'Barrier Tattoo', 'DEMONOMICON OF lGGWILV': 'Demonomicon of Iggwilv', 'PLANECALLER1S CODEX': "Planecaller's Codex", 'MIGHTY SERVANT OF LEUK-0': 'Mighty Servant of Leuk-o'}
    for start, end in zip(starts, starts[1:] + [len(lines)]):
        title = clean(lines[start]['text'])
        name = corrections.get(title, title.title())
        name = re.sub(r"'S\b", "'s", name)
        name = re.sub(r'(?<=\w) (Of|The|And|To|With|In|Against) ', lambda m:' '+m.group(1).lower()+' ', name)
        at = start+1
        meta = clean(lines[at]['text']); at += 1
        while at < end and (meta.count('(') > meta.count(')') or meta.endswith('very rare')):
            meta += ' ' + clean(lines[at]['text']); at += 1
        cat, remainder = re.split(r',\s*(?=(?:uncommon|common|rare|very rare|legendary|artifact|rarity varies))', meta, maxsplit=1)
        att = re.search(r'\(requires attunement(.*?)\)', remainder)
        rarity = remainder[:att.start()].strip() if att else remainder.strip()
        if re.search(r'\(\+\d\)', rarity): rarity = 'varies'
        if rarity == 'rarity varies': rarity = 'varies'
        rarity_options = re.findall(r'(?<![a-z])(?:uncommon|common|very rare|rare|legendary|artifact)(?![a-z])', remainder)
        if not rarity_options: rarity_options = ['uncommon','rare','very rare'] if 'Barrier' in name else ['common','uncommon','rare'] if 'Spellwrought' in name else []
        # Preserve rarity-specific bonuses in the entry text.
        body = paragraphs(lines[at:end], book)
        if name == 'Mighty Servant of Leuk-o':
            statlines = [l for l in source_lines(doc[source_sheet(book,132)], book, 132) if l['col'] == 1 and l['box'][1] >= 175]
            statlines = [l for l in statlines if not (250 <= l['box'][1] <= 278)]
            stats = paragraphs(statlines, book)
            stats = stats.replace('Saving Throws', '| STR | DEX | CON | INT | WIS | CHA |\n| --- | --- | --- | --- | --- | --- |\n| 30 (+10) | 14 (+2) | 20 (+5) | 1 (-5) | 14 (+2) | 10 (+0) |\n\nSaving Throws', 1)
            body += '\n\n#### Construct Statistics\n\n' + stats
        if 'varies' == rarity: body = '*' + meta + '*\n\n' + body
        record = dict(kind='magic-item', id=f'{slug(name)}-{book.lower()}-2014', name=name, edition='2014',
                      source=dict(book=book, page=lines[start]['page']), category=cat,
                      rarity=rarity, rarityOptions=list(dict.fromkeys(rarity_options)), attunement=dict(required=bool(att), requirement=att.group(1).strip() if att else ''),
                      body=body, aliases=[], reprints=[], srd51Status='NON-SRD', reviewStatus='transcribed',
                      provenance=dict(provider='Supplied sourcebook PDF', upstreamId=f'{book}:{lines[start]["page"]}:{name}',
                                      url=f'local-source:{book}', revision=hashlib.sha256(file.read_bytes()).hexdigest(),
                                      license='Proprietary; private local transcription',
                                      corrections=['Dehyphenated line wraps; reconstructed source tables; normalized unambiguous OCR dice and heading substitutions.']),
                      transcription=dict(printedPages=sorted(set(l['page'] for l in lines[start:end])),
                                         sourceSha256=hashlib.sha256(file.read_bytes()).hexdigest(),
                                         reviewNote='Source-located extraction; OCR and table cells require editorial verification.'))
        records.append(record)
        if frames is not None:
            frames.append(dict(id=record['id'],name=name,lines=lines[at:end],metadata=meta))
    return records


def paragraphs(lines, book):
    paragraphs = []; buffer = ''; previous = None
    def flush():
        nonlocal buffer
        if buffer.strip(): paragraphs.append(clean(buffer))
        buffer = ''
    for line in lines:
        raw = line['text'].strip()
        if line.get('table'):
            flush(); paragraphs.append(raw); previous = None; continue
        # Drop illustration labels (the printed item headings have metadata and
        # are already sliced out by extract_book).
        if raw.isupper() and len(raw) > 6 and line['size'] < 9: continue
        if previous:
            same = line['page'] == previous['page'] and line['col'] == previous['col']
            gap = line['box'][1] - previous['box'][3]
            indented = same and line['box'][0] - previous['box'][0] > 6
            if same and (gap > 4 or indented) and not buffer.endswith(('\xad', '-')): flush()
        if raw.startswith(('â€¢', '\u2022')): flush(); raw = '- ' + raw[1:].strip()
        if buffer.endswith('\xad') or buffer.endswith('-') and raw[:1].islower(): buffer = buffer[:-1] + raw
        else: buffer += (' ' if buffer else '') + raw
        previous = line
    flush()
    return '\n\n'.join(paragraphs)


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--acquire', action='store_true'); opts = args.parse_args()
    snapshot = ROOT / 'data/open5e/srd-2014/MagicItem.json'
    if opts.acquire:
        data = urllib.request.urlopen(SRD_URL, timeout=30).read(); json.loads(data)
        snapshot.write_bytes(data)
        lockfile = ROOT / 'data/sources.lock.json'; lock = json.loads(lockfile.read_text())
        rel = snapshot.relative_to(ROOT).as_posix(); digest = hashlib.sha256(data).hexdigest()
        lock['files'][rel] = digest
        lock['open5e']['upstream'][rel] = dict(url=SRD_URL, sha256=digest)
        save(lockfile, lock)
    rows = json.loads(snapshot.read_text(encoding='utf8'))
    srd = fitz.open(ROOT / 'tmp/pdfs/SRD_CC_v5.1.pdf')
    headings = []
    for number in range(207, 254):
        lines = source_lines(srd[number-1], 'SRD', number)
        for i, l in enumerate(lines):
            if any('GillSans' in font for font in l['fonts']) and 11.8 < l['size'] < 12.2:
                text = clean(l['text'])
                if i+1 < len(lines) and 11.8 < lines[i+1]['size'] < 12.2 and any('GillSans' in font for font in lines[i+1]['fonts']):
                    text += ' ' + clean(lines[i+1]['text'])
                headings.append((key(text), number))
    records = []
    for row in rows:
        f = row['fields']; name = f['name']; att = f['requires_attunement']
        page = next((p for n,p in headings if n == key(name)), None)
        record = dict(kind='magic-item', id=row['pk']+'-srd51-2014', name=name, edition='2014',
                      source=dict(book='SRD 5.1', **({'page':page} if page else {})),
                      category=f['type'], rarity=f['rarity'].lower(), rarityOptions=list(dict.fromkeys(re.findall(r'(?<![a-z])(?:uncommon|common|very rare|rare|legendary|artifact)(?![a-z])', f['rarity'].lower()))),
                      attunement=dict(required=bool(att), requirement=re.sub(r'^requires attunement\s*', '', att).strip(' ()')),
                      body=f['desc'], aliases=[], reprints=[], srd51Status='SRD/SKIP', reviewStatus='transcribed',
                      provenance=dict(provider='Open5e', upstreamId=row['pk'], url=SRD_URL, revision=REV, license='CC-BY-4.0', corrections=[]))
        save(ROOT / 'library/imported/open5e/magic-items' / (record['id']+'.json'), record); records.append(record)
    for name, page in [('Ammunition, +1, +2, or +3',207),('Armor, +1, +2, or +3',208),('Shield, +1, +2, or +3',242)]:
        lines=source_lines(srd[page-1],'SRD',page)
        start=next(i for i,l in enumerate(lines) if clean(l['text'])==name)
        end=next(i for i in range(start+1,len(lines)) if 11.8<lines[i]['size']<12.2 and any('GillSans' in font for font in lines[i]['fonts']))
        meta=clean(lines[start+1]['text'])+' '+clean(lines[start+2]['text'])
        category,rarity=re.split(r',\s*(?=(?:uncommon|rare))',meta,maxsplit=1)
        record=dict(kind='magic-item',id=slug(name)+'-srd51-2014',name=name,edition='2014',source=dict(book='SRD 5.1',page=page),
                    category=category,rarity=rarity,rarityOptions=re.findall(r'(?<![a-z])(?:uncommon|very rare|rare|legendary)(?![a-z])',rarity),
                    attunement=dict(required=False,requirement=''),body=paragraphs(lines[start+3:end],'SRD'),aliases=[],reprints=[],srd51Status='SRD/SKIP',reviewStatus='reviewed',
                    provenance=dict(provider='Official SRD PDF',upstreamId=name,url=OFFICIAL_SRD,revision=hashlib.sha256((ROOT/'tmp/pdfs/SRD_CC_v5.1.pdf').read_bytes()).hexdigest(),license='CC-BY-4.0',corrections=['Filled a missing Open5e family from the official SRD; compared complete entry and rarity bonuses.']))
        save(ROOT/'library/imported/official-srd/magic-items'/(record['id']+'.json'),record);records.append(record)
    for book, pattern, first, last in [('XGtE','Xanathar*',136,140),('TCoE','Tashas*',119,137)]:
        source = source_pdf(book)
        items = extract_book(source, book, first, last)
        for record in items: save(ROOT/'private/content/magic-items'/book/(record['id']+'.json'), record)
        records.extend(items)
    save(ROOT/'private/reference/magic-items-transcription.json', dict(items=[dict(id=r['id'], name=r['name'], source=r['source'], reviewStatus=r['reviewStatus']) for r in records],
        notes=['Tasha Teeth of Dahlver-Nar continues through printed p.137, beyond the supplied guide range.',
               'SRD item entries begin on printed p.207 and end p.251 in the official local PDF; Orb of Dragonkind is pp.252-253.',
               'All entries remain transcribed, not editorially reviewed, until source comparison is completed.']))
    print(json.dumps(dict(total=len(records), counts={b:sum(r['source']['book']==b for r in records) for b in ['SRD 5.1','XGtE','TCoE']}, unresolvedSrdPages=[r['name'] for r in records if r['source']['book']=='SRD 5.1' and not r['source'].get('page')]), indent=2))


if __name__ == '__main__':
    main()
    import runpy
    runpy.run_path(str(ROOT/'scripts/review-magic-item-srd.py'), run_name='__main__')
    apply_saved_reviews(['library/imported/open5e/magic-items','library/imported/official-srd/magic-items'])
