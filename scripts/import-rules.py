"""Offline SRD-first rules import. Local PHB/supplement transcriptions stay private.

Requires pymupdf. Never marks machine extraction as reviewed. Source inventories
are derived from PDF headings/bookmarks, independently of the imported library.
Run again after editing extraction overrides; stable IDs are deterministic.
"""
import argparse
from collections import defaultdict
from difflib import SequenceMatcher
import hashlib
import json
from pathlib import Path
import re
import unicodedata
import urllib.request

import pymupdf as fitz
from source_review import apply as apply_source_review, load as load_source_reviews

ROOT = Path(__file__).resolve().parents[1]
SRD_URL = 'https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf'
SRD_SHA256 = '2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0'
KINDS = {'rules': 'Rules', 'class': 'Class', 'subclass': 'Subclass', 'race': 'Race',
         'background': 'Background', 'feat': 'Feat', 'equipment': 'Equipment',
         'spell': 'Spell', 'creature': 'Creature', 'magic-item': 'MagicItem'}
CLASSES = 'Barbarian Bard Cleric Druid Fighter Monk Paladin Ranger Rogue Sorcerer Warlock Wizard'.split()
RACES = ['Dwarf', 'Elf', 'Halfling', 'Human', 'Dragonborn', 'Gnome', 'Half-Elf', 'Half-Orc', 'Tiefling']
SUBCLASSES = {
    'Path of the Berserker', 'College of Lore', 'Life Domain', 'Circle of the Land',
    'Champion', 'Way of the Open Hand', 'Oath of Devotion', 'Hunter', 'Thief',
    'Draconic Bloodline', 'The Fiend', 'School of Evocation',
}
SPIRITS = {
    'Wildfire Spirit': ('Summon Wildfire Spirit', 40, [10, 14, 14, 13, 15, 11]),
    'Aberrant Spirit': ('Summon Aberration', 109, [16, 10, 15, 16, 10, 6]),
    'Bestial Spirit': ('Summon Beast', 109, [18, 11, 16, 4, 14, 5]),
    'Celestial Spirit': ('Summon Celestial', 110, [16, 14, 16, 10, 14, 16]),
    'Construct Spirit': ('Summon Construct', 111, [18, 10, 18, 14, 11, 5]),
    'Elemental Spirit': ('Summon Elemental', 111, [18, 15, 17, 4, 10, 16]),
    'Fey Spirit': ('Summon Fey', 112, [13, 16, 14, 14, 11, 16]),
    'Fiendish Spirit': ('Summon Fiend', 112, [13, 16, 15, 10, 10, 16]),
    'Shadow Spirit': ('Summon Shadowspawn', 114, [13, 16, 15, 4, 10, 16]),
    'Undead Spirit': ('Summon Undead', 114, [12, 16, 15, 4, 10, 9]),
}
PHB_NAMES = {'Arcane Trickser': 'Arcane Trickster', "Otto's Iresistible Dance": "Otto's Irresistible Dance"}
SUBCLASS_NAMES = {
    'Berserker': 'Path of the Berserker', 'Totem Warrior': 'Path of the Totem Warrior',
    'Lore': 'College of Lore', 'Valor': 'College of Valor',
    **{n: n + ' Domain' for n in ['Knowledge', 'Life', 'Light', 'Nature', 'Tempest', 'Trickery', 'War']},
    'Land': 'Circle of the Land', 'Moon': 'Circle of the Moon',
    'Open Hand': 'Way of the Open Hand', 'Shadow': 'Way of Shadow', 'Four Elements': 'Way of the Four Elements',
    **{n: 'Oath of ' + n for n in ['Devotion', 'Ancients', 'Vengeance']},
    'Archfey': 'The Archfey', 'Fiend': 'The Fiend', 'Great Old One': 'The Great Old One',
    **{n: 'School of ' + n for n in ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation']},
}
# Named equivalents are reviewed explicitly; no fuzzy matching of rules content.
ALIASES = {"Bigby's Hand": 'Arcane Hand', "Melf's Acid Arrow": 'Acid Arrow',
           'Hawk (Falcon)': 'Hawk', 'Elf, Drow': 'Drow', 'Gnome, Deep (Svirfneblin)': 'Deep Gnome (Svirfneblin)',
           "Mordenkainen's Faithful Hound": 'Faithful Hound',
           "Mordenkainen's Magnificent Mansion": 'Magnificent Mansion',
           "Mordenkainen's Private Sanctum": 'Private Sanctum',
           "Mordenkainen's Sword": 'Arcane Sword', "Nystul's Magic Aura": 'Arcanist’s Magic Aura',
           "Otiluke's Freezing Sphere": 'Freezing Sphere', "Otiluke's Resilient Sphere": 'Resilient Sphere',
           "Otto's Irresistible Dance": 'Irresistible Dance', "Rary's Telepathic Bond": 'Telepathic Bond',
           "Tasha's Hideous Laughter": 'Hideous Laughter', "Tenser's Floating Disk": 'Floating Disk',
           "Leomund's Secret Chest": 'Secret Chest', "Leomund's Tiny Hut": 'Tiny Hut',
           "Evard's Black Tentacles": 'Black Tentacles', "Drawmij's Instant Summons": 'Instant Summons'}


def key(s):
    return re.sub('[^a-z0-9]', '', unicodedata.normalize('NFKD', s).lower())


def slug(s):
    return re.sub('[^a-z0-9]+', '-', unicodedata.normalize('NFKD', s).lower()).strip('-')


def clean(s):
    s = s.replace('\xad', '-').replace('\ufb01', 'fi').replace('\ufb02', 'fl').replace('-‐‑', '-').replace('‐‑', '-').replace('‑', '-').replace('‐', '-')
    return re.sub(r'\s+', ' ', s).strip()


def save(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def rows(lines):
    """Assemble same-baseline fragments before finding headings or table cells."""
    result = []
    for line in sorted(lines, key=lambda l: (l['col'], round(l['y'], 0), l['x'])):
        if result and line['col'] == result[-1]['col'] and abs(line['y'] - result[-1]['y']) < 2:
            result[-1]['parts'].append(line)
        else:
            result.append(dict(page=line['page'], col=line['col'], y=line['y'], parts=[line]))
    for row in result:
        row['parts'].sort(key=lambda l: l['x'])
        row['text'] = clean(' '.join(l['text'] for l in row['parts']))
        row['x'] = row['parts'][0]['x']
        row['size'] = max(l['size'] for l in row['parts'])
        row['fonts'] = ' '.join(l['fonts'] for l in row['parts'])
    return result


class Source:
    def __init__(self, book):
        self.book = book
        if book == 'SRD 5.1':
            self.file = ROOT / 'tmp/pdfs/SRD_CC_v5.1.pdf'
            self.mapping = [{'printedStart': 1, 'printedEnd': 403, 'pdfStart': 1}]
        else:
            registry = ROOT / 'sourcebooks/registry.local.json'
            config = json.loads(registry.read_text(encoding='utf8'))[book]
            if config['edition'] != '2014':
                raise ValueError('Only 2014 sources are supported')
            self.file = registry.parent / config['file']
            self.mapping = config['pageMap']
        self.doc = fitz.open(self.file)
        self.hash = hashlib.sha256(self.file.read_bytes()).hexdigest()
        if book == 'SRD 5.1' and self.hash != SRD_SHA256:
            raise ValueError('SRD verification PDF differs from the pinned 5.1 source')
        self.cache = {}

    def sheet(self, page):
        matches = [r['pdfStart'] + page - r['printedStart'] - 1 for r in self.mapping
                   if r['printedStart'] <= page <= r['printedEnd']]
        if len(matches) != 1 or not 0 <= matches[0] < len(self.doc):
            raise ValueError(f'{self.book} p.{page}: invalid source mapping')
        return matches[0]

    def printed(self, sheet):
        matches = [r['printedStart'] + sheet - r['pdfStart'] + 1 for r in self.mapping
                   if r['pdfStart'] - 1 <= sheet < r['pdfStart'] + r['printedEnd'] - r['printedStart']]
        return matches[0] if len(matches) == 1 else None

    def page(self, number):
        if number in self.cache:
            return self.cache[number]
        page = self.doc[self.sheet(number)]
        lines = []
        bottom = 735 if self.book == 'SRD 5.1' else page.rect.height - 40
        for b in page.get_text('dict')['blocks']:
            for l in b.get('lines', []):
                spans = l['spans']
                if self.book == 'TCoE':
                    spans = [s for s in spans if s['font'] not in ['Fd879452', 'Fd31874', 'Fd879427', 'Fd363437']]
                    if not spans:
                        continue
                x, y, x1, y1 = l['bbox']
                text = clean(''.join(s['text'] for s in spans))
                if not text or y < 22 or y > bottom:
                    continue
                if self.book == 'PHB-2014' and number == 171 and key(text) == 'playingthegame':
                    continue  # illustrated divider title, not a gameplay rule
                lines.append(dict(text=text, x=x, y=y, x1=x1, y1=y1, page=number,
                                  col=int(x >= page.rect.width / 2), size=max(s['size'] for s in spans),
                                  leadBold=any('Bold' in s['font'] for s in spans[:next((i + 1 for i, s in enumerate(spans) if s['text'].strip()), 1)]),
                                  fonts=' '.join(s['font'] for s in spans)))
        result = rows(lines)
        self.cache[number] = result
        return result

    def locate(self, name, page, hint=0):
        candidates = self.page(page)
        wanted = key(name)
        scores = []
        for i, row in enumerate(candidates):
            # Some OCR headings occupy two successive lines.
            for count in [1, 2]:
                window = candidates[i:i + count]
                if len(window) != count or any(r['col'] != row['col'] for r in window):
                    continue
                text = key(' '.join(r['text'] for r in window))
                similarity = SequenceMatcher(None, wanted, text).ratio()
                if similarity < .70:
                    continue
                heading = row['text'].isupper() or 'GillSans' in row['fonts']
                score = similarity + (.08 if heading else 0) - min(abs(row['y'] - hint), 500) / 10000
                scores.append((score, i, count))
        if not scores:
            return None
        _, i, count = max(scores)
        row = candidates[i]
        return (page, row['col'], row['y']), count

    def span(self, start, end):
        result = []
        for page in range(start[0], end[0] + 1):
            for row in self.page(page):
                pos = page, row['col'], row['y']
                if start <= pos < end:
                    result.append(row)
        return result


def markdown(source_rows, srd=False):
    """Preserve paragraph boundaries, headings and table cells in reading order.

    SRD's Calibri runs identify its tables; body text uses Cambria. OCR tables
    are flagged for review rather than silently pretending inferred cells are exact.
    """
    chunks, paragraph, table = [], [], []

    def flush():
        if paragraph:
            text = ' '.join(paragraph)
            text = re.sub(r'(?<=[a-z])- (?=[a-z])', '', text)
            chunks.append(text)
            paragraph.clear()

    def flush_table():
        if not table:
            return
        count = max(len(r['parts']) for r in table)
        if count < 2:
            chunks.append('\n\n'.join(r['text'] for r in table))
        else:
            # Columns are inferred from rows with all cells. Center coordinates
            # avoid treating centered numeric values as separate columns.
            full = next(r for r in table if len(r['parts']) == count)
            centers = [(l['x'] + l['x1']) / 2 for l in full['parts']]
            rendered = []
            for r in table:
                cells = [''] * count
                for l in r['parts']:
                    center = (l['x'] + l['x1']) / 2
                    j = min(range(count), key=lambda j: abs(centers[j] - center))
                    cells[j] = (cells[j] + ' ' + l['text']).strip().replace('|', '\\|')
                rendered.append('| ' + ' | '.join(cells) + ' |')
            chunks.append('\n'.join([rendered[0], '| ' + ' | '.join(['---'] * count) + ' |', *rendered[1:]]))
        table.clear()

    previous = None
    for row in source_rows:
        if 'rendered' in row:
            flush()
            flush_table()
            chunks.append(row['rendered'])
            previous = None
            continue
        text = row['text']
        is_table = srd and 'Calibri' in row['fonts'] and 'Cambria' not in row['fonts'] and 'GillSans' not in row['fonts']
        if is_table:
            flush()
            if table and (row['page'], row['col']) != (table[-1]['page'], table[-1]['col']):
                flush_table()
            table.append(row)
            previous = row
            continue
        flush_table()
        heading = 'GillSans' in row['fonts'] if srd else text.isupper() and len(text) > 3 and len(text) < 95
        if heading:
            flush()
            chunks.append('#### ' + (text.title() if not srd else text))
        elif text.startswith(('•', '●')):
            flush()
            chunks.append('- ' + text[1:].strip())
        else:
            if srd and row['parts'][0].get('leadBold'):
                flush()
                text = re.sub(r'^(.{1,75}?\.)\s', r'**\1** ', text)
            if previous and row['page'] == previous['page'] and row['col'] == previous['col'] and row['y'] - previous['y'] > max(18, previous['size'] * 1.8):
                flush()
            paragraph.append(text)
        previous = row
    flush()
    flush_table()
    return '\n\n'.join(chunks).strip()


def class_progression(source_rows):
    """Rejoin level rows and wrapped feature cells, including column continuations.

    Caster tables span both page columns; martial tables continue down the
    second column. Their source header baselines distinguish these layouts.
    """
    first = next((r for r in source_rows if 'Calibri' in r['fonts'] and r['text'].startswith('The ')), None)
    if not first:
        return source_rows
    original = [r for r in source_rows if r['page'] == first['page'] and 'Calibri' in r['fonts'] and 'Cambria' not in r['fonts'] and 'GillSans' not in r['fonts']]
    header_left = next((r for r in original if r['col'] == 0 and r['text'].startswith('Level ')), None)
    wide = any('Spell Slots' in r['text'] for r in original) or bool(header_left and any(
        r['col'] == 1 and abs(r['y'] - header_left['y']) < 2 for r in original))
    parts = [dict(p, col=0 if wide else p['col']) for r in original for p in r['parts']]
    table_rows = rows(parts)
    first_level = next((i for i, r in enumerate(table_rows) if re.match(r'^1st\b', r['text'])), None)
    if first_level is None:
        return source_rows
    header = next((r for r in reversed(table_rows[:first_level]) if r['text'].startswith('Level ')), None)
    if not header:
        return source_rows
    centers = [(p['x'] + p['x1']) / 2 for p in header['parts']]
    names = [p['text'] for p in header['parts']]
    for r in table_rows[:first_level]:
        if r is header or r['y'] < header['y'] - 25 or r['col'] != header['col']:
            continue
        for p in r['parts']:
            if 'Spell Slots' in p['text'] or p['text'].startswith('The '):
                continue
            j = min(range(len(centers)), key=lambda j: abs(centers[j] - (p['x'] + p['x1']) / 2))
            names[j] = p['text'] + ' ' + names[j]
    feature_col = next((j for j, n in enumerate(names) if 'Features' in n), None)
    feature_x = header['parts'][feature_col]['x'] if feature_col is not None else None
    values = []
    for r in table_rows[first_level:]:
        ordinal = re.match(r'^(\d+)(st|nd|rd|th)\b', r['text'])
        if ordinal:
            if int(ordinal[1]) != len(values) + 1:
                return source_rows  # visibly pending review instead of guessing rows
            values.append([''] * len(names))
        if not values:
            continue
        for p in r['parts']:
            offset = 0 if wide else (r['col'] - header['col']) * 271.2
            x = p['x'] - offset
            center = (p['x'] + p['x1']) / 2 - offset
            if feature_x is not None and abs(x - feature_x) < 4:
                j = feature_col
            else:
                j = min(range(len(centers)), key=lambda j: abs(centers[j] - center))
            values[-1][j] = (values[-1][j] + ' ' + p['text']).strip()
    if len(values) != 20:
        return source_rows
    table = '\n'.join('| ' + ' | '.join(cell.replace('|', '\\|') or '—' for cell in row) + ' |'
                      for row in [names, ['---'] * len(names), *values])
    omitted = {id(r) for r in original}
    result = []
    inserted = False
    for r in source_rows:
        if id(r) in omitted:
            if not inserted:
                result.append(dict(rendered=table))
                inserted = True
        else:
            result.append(r)
    return result


def record(source, name, kind, start, end, body_rows):
    ident = f'{slug(name)}-{kind}-{ "srd51" if source.book == "SRD 5.1" else slug(source.book).removesuffix("-2014")}-2014'
    pages = sorted({r['page'] for r in body_rows}) or [start[0]]
    rendered_rows = class_progression(body_rows) if kind == 'class' and source.book == 'SRD 5.1' else body_rows
    if source.book == 'TCoE' and kind == 'subclass' and name.casefold() == 'circle of wildfire':
        block = source.statBlocks['Wildfire Spirit']
        omitted = {id(r) for r in block}
        rendered_rows = []
        inserted = False
        for row in body_rows:
            if id(row) in omitted:
                if not inserted:
                    rendered_rows.append(dict(rendered='#### Wildfire Spirit\n\n' + render_spirit(block, SPIRITS['Wildfire Spirit'][2])))
                    inserted = True
            else:
                rendered_rows.append(row)
    if source.book == 'PHB-2014' and name == 'Arcane Trickster':
        table_rows = [r for r in body_rows if r['page'] == 98 and r['col'] == 1 and r['y'] < 300]
        values = []
        for row in table_rows:
            match = re.match(r'^(\d+)(?:st|nd|rd|th)\s+(.*)', row['text'])
            if match:
                cells = [match[1], *match[2].split()]
                cells += ['—'] * (7 - len(cells))
                # These two scan cells contain no OCR glyph; verified against
                # the supplied p.98 page image, rather than another edition.
                if int(match[1]) in [19, 20]:
                    cells[6] = '1'
                values.append(cells)
        if len(values) != 18:
            raise ValueError('Arcane Trickster progression extraction changed')
        headers = ['Rogue Level', 'Cantrips Known', 'Spells Known', '1st', '2nd', '3rd', '4th']
        table = '\n'.join('| ' + ' | '.join(row) + ' |' for row in [headers, ['---'] * 7, *values])
        removed = {id(r) for r in table_rows}
        rendered_rows = []
        inserted = False
        for row in body_rows:
            if id(row) in removed:
                if not inserted:
                    rendered_rows.append(dict(rendered=table))
                    inserted = True
            else:
                rendered_rows.append(row)
    return dict(kind=kind, id=ident, name=name, edition='2014', source=dict(book=source.book, page=start[0]),
                sourcePages=pages, reviewStatus='transcribed', body=markdown(rendered_rows, source.book == 'SRD 5.1'),
                provenance=dict(provider='Official SRD PDF' if source.book == 'SRD 5.1' else 'Supplied sourcebook PDF',
                                upstreamId=f'{source.book}:{start[0]}:{name}',
                                url=SRD_URL if source.book == 'SRD 5.1' else 'local-source:' + source.book,
                                revision=source.hash,
                                license='CC-BY-4.0' if source.book == 'SRD 5.1' else 'Proprietary; private local transcription',
                                corrections=['Normalized line wraps; reconstructed reading order. Machine extraction requires source-image review.']))


def srd_sections(source):
    anchors = []
    for page in list(range(3, 114)) + list(range(195, 207)) + list(range(252, 261)) + list(range(358, 366)):
        for row in source.page(page):
            name = row['text']
            if 'GillSans' not in row['fonts']:
                continue
            kind = 'class' if name in CLASSES else 'race' if name in RACES else 'subclass' if name in SUBCLASSES else 'background' if name == 'Acolyte' else 'feat' if name == 'Grappler' else 'equipment' if name in ['Armor', 'Weapons', 'Adventuring Gear', 'Tools', 'Mounts and Vehicles', 'Trade Goods', 'Expenses'] and 62 <= page <= 74 else 'rules'
            if 8 <= page <= 55 and kind == 'rules':
                continue  # class features belong to their class/subclass record
            if kind != 'rules' or row['size'] >= 17:
                previous = anchors[-1] if anchors else None
                if (kind == 'rules' and previous and previous['kind'] == 'rules'
                    and previous['start'][:2] == (page, row['col'])
                    and abs(previous.get('headingSize', 0) - row['size']) < .1
                    and 0 < row['y'] - previous.get('headingY', -100) < row['size'] * 1.3):
                    previous['name'] = re.sub(r'^Appendix PH-[A-Z]:\s*', '', previous['name'] + ' ' + name)
                    previous['idName'] = name  # retain IDs from the original import
                    previous['skip'] += 1
                    previous['headingY'] = row['y']
                else:
                    anchors.append(dict(name=name, kind=kind, start=(page, row['col'], row['y']), skip=1,
                                        headingSize=row['size'], headingY=row['y']))
    # Spell lists and all remaining non-entry rules use the same reusable format.
    anchors.sort(key=lambda a: a['start'])
    result = []
    for i, a in enumerate(anchors):
        end = anchors[i + 1]['start'] if i + 1 < len(anchors) else (366, 0, 0)
        if a['start'][0] <= 113 < end[0]:
            end = (114, 0, 0)
        if a['start'][0] <= 206 < end[0]:
            end = (207, 0, 0)
        if a['start'][0] <= 260 < end[0]:
            end = (261, 0, 0)
        rr = source.span(a['start'], end)[a['skip']:]
        if rr:
            result.append((a, end, rr))
    return result


def srd_monster_sections(source, creature_names):
    """Retain templates, variant boxes and appendix introductions outside stat blocks."""
    source_rows = [r for p in list(range(261, 358)) + list(range(366, 404)) for r in source.page(p)]
    position = lambda r: (r['page'], r['col'], r['y'])
    starts, boundaries = [], [(358, 0, 0)]
    for row in source_rows:
        alias = ALIASES.get(row['text'], row['text'])
        if 'Calibri-Bold' in row['fonts'] and 11.8 < row['size'] < 12.2 and key(alias) in creature_names:
            starts.append(position(row)); boundaries.append(position(row))
        elif ('GillSans' in row['fonts'] and row['size'] >= 13 or row['text'].startswith('Variant:')
              or row['fonts'] == 'Calibri-Bold' and 11.8 < row['size'] < 12.2):
            boundaries.append(position(row))
    boundaries.sort()
    covered = [(start, next((p for p in boundaries if p > start), (403, 2, 0))) for start in starts]
    groups, current = [], []
    for row in source_rows:
        if any(start <= position(row) < end for start, end in covered):
            if current: groups.append((current, position(row))); current = []
        else:
            current.append(row)
    if current: groups.append((current, (403, 2, 0)))
    names = {'Half-Dragon Template': ('Half-Dragon Template', 1),
             'Appendix MM-A:': ('Miscellaneous Creatures', 3),
             'Variant: Diseased Giant Rats': ('Diseased Giant Rat Variant', 1),
             'Variant: Insect Swarms': ('Insect Swarm Variants', 1),
             'Appendix MM-B:': ('Nonplayer Characters', 3)}
    result = []
    for group, end in groups:
        if not any('Cambria' in r['fonts'] or 'Calibri' in r['fonts'] and r['size'] < 11.8 for r in group):
            continue
        if group[0]['text'] not in names:
            raise ValueError('Unclassified SRD monster section: ' + group[0]['text'])
        name, skip = names[group[0]['text']]
        result.append((dict(name=name, kind='rules', start=position(group[0]), skip=skip), end, group[skip:]))
    if len(result) != 5:
        raise ValueError('SRD monster section coverage changed')
    return result


def phb_anchors(source):
    result = []
    chapter = ''
    for level, title, sheet, detail in source.doc.get_toc(False):
        page = source.printed(sheet - 1)
        if page is None:
            continue
        if level == 1:
            chapter = title
        if not 11 <= page <= 311 or title.startswith('#'):
            continue
        kind = None
        if level == 2 and chapter.startswith('Chapter 2') and title in RACES:
            kind = 'race'
        elif level == 2 and chapter.startswith('Chapter 3') and title in CLASSES:
            kind = 'class'
        elif level == 3 and chapter.startswith('Chapter 3'):
            kind = 'subclass'
        elif level == 3 and chapter.startswith('Chapter 4'):
            kind = 'background'
        elif level == 3 and chapter.startswith('Chapter 6'):
            kind = 'feat'
        elif level == 2 and chapter.startswith('Chapter 5'):
            kind = 'equipment'
        elif chapter.startswith('Chapter 11') and page >= 211 and level == 4 and not re.match(r'^\d.*Level$', title):
            kind = 'spell'
        elif chapter.startswith('Appendix D') and level == 2:
            kind = 'creature'
        elif level == 2 and not chapter.startswith(('Chapter 2', 'Chapter 3', 'Chapter 11', 'Appendix D')):
            kind = 'rules'
        elif level == 1 and title.startswith('Appendix'):
            kind = 'rules'
        elif level == 1 and chapter.startswith('Chapter '):
            kind = 'rules'
        if not kind:
            continue
        name = PHB_NAMES.get(title, title)
        if level == 1 and chapter.startswith('Chapter '):
            name = title.partition(':')[2].strip()
        if kind == 'subclass':
            name = SUBCLASS_NAMES.get(name, name)
        if name == 'Destructive Wave = Destructive Smite':
            name = 'Destructive Wave'
        if name == "Drawnij's Instant Summons":
            name = "Drawmij's Instant Summons"
        location = source.locate(name, page, detail.get('to', fitz.Point()).y)
        if level == 1 and chapter.startswith('Chapter '):
            location = source.locate(title, page) or ((page, 0, 0), 0)
        if not location and kind in ['race', 'class'] and detail.get('to', fitz.Point()).y == 0:
            # Two illustrated opening titles have no OCR text. Their verified
            # chapter bookmarks still delimit complete sections.
            location = ((page, 0, 0), 0)
        if not location and kind in ['spell', 'race', 'class', 'subclass']:
            # Several supplied bookmarks have incorrect printed-page targets.
            # Require a close actual heading before correcting its locator.
            candidates = range(211, 290) if kind == 'spell' else range(max(11, page - 1), min(121, page + 2))
            for actual in candidates:
                found = source.locate(name, actual)
                if found:
                    row = next(r for r in source.page(actual) if (actual, r['col'], r['y']) == found[0])
                    if SequenceMatcher(None, key(name), key(row['text'])).ratio() >= .9 and row['text'].isupper():
                        location = found
                        page = actual
                        break
        result.append(dict(name=name, kind=kind, page=page,
                           start=location[0] if location else None, skip=location[1] if location else 0,
                           chapter=chapter))
    # Exhaustion is a complete rules box, absent from the supplied bookmarks.
    # Its separate boundary prevents it being swallowed by Petrified.
    exhaustion = source.locate('Exhaustion', 291)
    if not exhaustion:
        raise ValueError('PHB exhaustion rules box not located')
    result.append(dict(name='Exhaustion', kind='rules', page=291,
                       start=exhaustion[0], skip=exhaustion[1], chapter='Appendix A: Conditions'))
    # Some bookmarks point into class spell lists repeatedly. Only actual
    # description headings (level 4) count; deduplicate by source position.
    unique = {}
    for a in result:
        identity = a['kind'], key(a['name']), a['page']
        unique.setdefault(identity, a)
    return list(unique.values())


def spell_record(rec, rr, classes):
    text = '\n'.join(r['text'] for r in rr)
    # Match labels rather than assuming fixed metadata line counts.
    labels = list(re.finditer(r'(?im)\b(Cas[tl]ing\s*Time|Range|Componen[tl]s?|Duration)\s*:', text))
    if len(labels) < 4:
        return None
    fields = {}
    for i, m in enumerate(labels[:4]):
        end = labels[i + 1].start() if i < 3 else text.find('\n', m.end())
        label = key(m[1]).replace('caslingtime', 'castingtime').replace('componenls', 'components')
        if label == 'component':
            label = 'components'
        fields[label] = clean(text[m.end():end if end >= 0 else len(text)])
    for field, value in list(fields.items()):
        fixed = value
        for original, correction in [('Concenlralion', 'Concentration'), ('Conccntration', 'Concentration'),
            ('Canccntration', 'Concentration'), ('Ins l antaneous', 'Instantaneous'),
            ('Inslantaneous', 'Instantaneous'), ('Instanlaneous', 'Instantaneous'),
            ('minule', 'minute'), ('aclion', 'action'), ('actian', 'action'), ('banus', 'bonus'),
            ('up lo ', 'up to '), ('Sei f', 'Self')]:
            fixed = fixed.replace(original, correction)
        fixed = re.sub(r'\b[Il](?= (?:bonus|action|minute|hour|round|day))', '1', fixed)
        if field == 'range':
            fixed = re.sub(r'\bfeel\b', 'feet', fixed)
        if field == 'components':
            prefix, sep, material = fixed.partition('(')
            fixed = re.sub(r'\b5\b', 'S', prefix) + sep + material
        if fixed != value:
            rec['provenance']['corrections'].append(f'Normalized OCR {field}: {value} -> {fixed}')
        fields[field] = fixed
    meta = clean(text[:labels[0].start()])
    meta = re.sub(r'^[lI]\s*st', '1st', meta)
    meta = meta.replace('Stli-level', '5th-level').replace('can trip', 'cantrip').replace('i11usion', 'illusion').replace('evacatian', 'evocation')
    level = re.match(r'([1-9])', meta)
    schools = re.findall(r'abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation', meta.replace(' ', ''), re.I)
    if not schools:
        # Source-specific OCR misspellings, retained as corrections in provenance.
        for token in re.findall(r'[A-Za-z]+', meta.lower()):
            for school in ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation']:
                if SequenceMatcher(None, token, school).ratio() >= .8:
                    schools = [school]
                    rec['provenance']['corrections'].append(f'Normalized OCR school {token} to {school}.')
                    break
            if schools:
                break
    if not schools or not (level or 'cantrip' in meta.lower()):
        return None
    last = labels[3]
    body_start = text.find('\n', last.end())
    if body_start < 0:
        return None
    body = text[body_start + 1:]
    body_index = text[:body_start].count('\n') + 1
    description = markdown(rr[body_index:])
    parts = re.split(r'At Higher (?:Levels|Leveis)\.?', description, maxsplit=1, flags=re.I)
    comp = fields['components']
    material = re.search(r'\((.*)\)', comp)
    rec.pop('body')
    rec.update(level=int(level[1]) if level else 0, school=schools[0].title(),
               classes=sorted(classes), castingTime=fields['castingtime'], range=fields['range'],
               components=dict(verbal=bool(re.search(r'\bV\b', comp)), somatic=bool(re.search(r'\bS\b', comp)),
                               material=bool(re.search(r'\bM\b', comp)), description=material[1] if material else ''),
               duration=re.sub(r'^Concentration[,.]?\s*(?:up to\s*)?', '', fields['duration'], flags=re.I),
               concentration='concentration' in fields['duration'].lower(), ritual='ritual' in meta.lower(),
               description=parts[0].strip(), higherLevel=parts[1].strip() if len(parts) > 1 else '')
    return rec


def supplemental_anchors(source, ranges):
    subclass_inventory = json.loads((ROOT / 'data/research/class-subclass-inventory.json').read_text(encoding='utf8'))
    subclass_names = {key(name) for entry in subclass_inventory['subclasses']
                      if any(s['book'] == source.book for s in entry['sources'])
                      for name in [entry['name'], *entry['aliases']]}
    result = []
    for first, last in ranges:
        for page in range(first, last + 1):
            for row in source.page(page):
                text = row['text']
                if text in ['SPELL DESCRIPTIONS', 'SPELLS']:
                    continue
                # Body headings have source-specific small-cap fonts/sizes.
                if not text.isupper() or not 4 <= len(text) < 70 or len(row['parts']) > 5:
                    continue
                size = row['size']
                following = [r for r in source.page(page) if r['col'] == row['col'] and row['y'] < r['y'] < row['y'] + 35]
                kind = 'spell' if page >= 100 and following and re.search(r'level|levei|can.?trip|/eve/|Stli', following[0]['text'], re.I) else 'rules'
                name = text.title().replace("'S", "'s")
                name = name.replace(' 1S', "'s").replace(' 1s', "'s")
                if key(name) == key('1)Dal Wave'):
                    name = 'Tidal Wave'
                if key(name) in subclass_names:
                    kind = 'subclass'
                if source.book == 'TCoE' and 79 <= page <= 81 and 9.7 <= size <= 10:
                    kind = 'feat'
                if kind == 'rules' and (source.book == 'XGtE' and size < 11 or source.book == 'TCoE' and size < 12):
                    continue
                result.append(dict(name=name, kind=kind, start=(page, row['col'], row['y']), page=page, skip=1))
    # Every requested span must have an anchor, including text continuing from a
    # prior page. These are explicit review tasks, not silently discarded text.
    for first, last in ranges:
        result.append(dict(name=f'{source.book} supporting rules {first}-{last}', kind='rules', start=(first, 0, 0), page=first, skip=0))
    return sorted({a['start']: a for a in result}.values(), key=lambda a: a['start'])


def supplemental_classes(source):
    """The XGtE lists have four narrow columns, unlike its two-column prose."""
    associations = defaultdict(set)
    current = None
    for number in range(147, 150):
        page = source.doc[source.sheet(number)]
        lines = []
        for block in page.get_text('dict')['blocks']:
            for line in block.get('lines', []):
                x, y, x1, y1 = line['bbox']
                if y < 22 or y > 750:
                    continue
                lines.append(dict(text=clean(''.join(s['text'] for s in line['spans'])), x=x, y=y, x1=x1,
                                  size=10, fonts='', page=number, col=int(x / (page.rect.width / 4))))
        for row in rows(lines):
            match = re.fullmatch(r'(Bard|Cleric|Druid|Paladin|Ranger|Sorcerer|Warlock|Wizard)\s+Spells', row['text'], re.I)
            if match:
                current = match[1].title()
            elif current and '(' in row['text']:
                name = row['text'].split('(')[0].strip()
                if len(name) > 2 and not re.search('level', name, re.I):
                    associations[key(name)].add(current)
    return associations


def spirit_blocks(source):
    blocks = {}
    for name, (spell, page, abilities) in SPIRITS.items():
        page_rows = source.page(page)
        title = next((r for r in page_rows if key(r['text']) == key(name)), None)
        synthetic = False
        if title is None and name == 'Celestial Spirit':
            # The supplied scan paints this heading but contains no OCR glyphs
            # for it. Its title and panel were checked on the p.110 image.
            first = next(r for r in page_rows if r['col'] == 1 and r['text'] == 'Large celestial')
            title = dict(first, text=name, y=first['y'] - 12)
            synthetic = True
        if title is None:
            raise ValueError(f'{name}: source heading missing')
        block = [title] if synthetic else []
        for row in page_rows:
            if row['col'] != title['col'] or row['y'] < title['y']:
                continue
            if row is not title and any(f in row['fonts'] for f in ['Fd597699', 'Fd675632']):
                break  # normal spell prose resumes after the shaded panel
            block.append(row)
        blocks[name] = block
    return blocks


def render_spirit(block, abilities):
    chunks, paragraph = [], []
    skip_scores = False
    def flush():
        if paragraph:
            text = re.sub(r'(?<=[a-z])[-·] (?=[a-z])', '', ' '.join(paragraph))
            chunks.append(text)
            paragraph.clear()
    for row in block[1:]:
        text = row['text']
        if key(text) == 'strdexconintwischa':
            flush()
            chunks.append('| STR | DEX | CON | INT | WIS | CHA |\n| --- | --- | --- | --- | --- | --- |\n| ' +
                          ' | '.join(f'{a} ({(a - 10) // 2:+})' for a in abilities) + ' |')
            skip_scores = True
            continue
        if skip_scores:
            skip_scores = False
            continue
        # These recurrent OCR glyph/spacing corrections are confined to the
        # image-inspected stat panels, never applied to unrelated rules text.
        text = re.sub(r'(?<=\d) (?=\d)', '', text)
        text = text.replace('ldlO', '1d10').replace('ldl0', '1d10').replace('ldl2', '1d12')
        text = re.sub(r'\b[lI1]\s*d\s*(\d+)\b', r'1d\1', text)
        text = re.sub(r'\b[lI]d(?=\d)', '1d', text).replace('(+O)', '(+0)').replace('(+l)', '(+1)')
        text = re.sub(r'(?<=[a-z])· (?=[a-z])', '', text)
        text = text.replace('o f ', 'of ').replace('on ly', 'only').replace('spell . attack', 'spell attack')
        label = re.match(r'^(Armor Class|Hit Points|Speed|Damage Resistances|Damage Immunities|Condition Immunities|Senses|Languages|Challenge)\b', text)
        if label:
            flush()
            paragraph.append('**' + label[1] + '**' + text[label.end():])
        elif key(text) in ['actions', 'bonusactions', 'reactions']:
            flush()
            chunks.append('#### ' + {'actions': 'Actions', 'bonusactions': 'Bonus Actions', 'reactions': 'Reactions'}[key(text)])
        elif 'Fd101999' in row['fonts']:
            flush()
            paragraph.append(re.sub(r'^(.{1,100}?\.)\s', r'**\1** ', text))
        else:
            paragraph.append(text)
    flush()
    return '\n\n'.join(chunks)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--migrate', action='store_true', help='Replace source-page directives after extraction')
    parser.add_argument('--acquire-srd', action='store_true', help='Explicitly download the checksum-pinned official SRD verification PDF')
    args = parser.parse_args()
    if args.acquire_srd:
        data = urllib.request.urlopen(SRD_URL, timeout=30).read()
        if hashlib.sha256(data).hexdigest() != SRD_SHA256:
            raise ValueError('Downloaded SRD differs from pinned verification copy')
        dest = ROOT / 'tmp/pdfs/SRD_CC_v5.1.pdf'
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    sources = {b: Source(b) for b in ['SRD 5.1', 'PHB-2014', 'XGtE', 'TCoE']}
    spirits = spirit_blocks(sources['TCoE'])
    sources['TCoE'].statBlocks = spirits
    spirit_row_ids = {id(r) for block in spirits.values() for r in block}
    library = {}
    for folder in ['library/imported', 'library/custom', 'private/content']:
        for file in (ROOT / folder).rglob('*.json'):
            if 'rules-import' in file.parts or file.parent == ROOT / 'library/imported/official-srd/rules':
                continue  # output from this importer is never its own input
            r = json.loads(file.read_text(encoding='utf8'))
            if 'id' in r and 'kind' in r:
                library[r['id']] = r
    existing = {(r.get('kind', 'spell'), key(r['name'])): r for r in library.values() if r['source']['book'] == 'SRD 5.1'}
    inventory, generated, failures = [], {}, []
    index = defaultdict(list)

    def put(source, a, end, rr):
        if source.book == 'TCoE' and a['kind'] == 'spell':
            rr = [r for r in rr if id(r) not in spirit_row_ids]
        entry = dict(name=a['name'], kind=a['kind'], source=dict(book=source.book, page=a['start'][0]),
                     category=a['kind'], status='transcribed', extraction='extracted')
        equivalent = existing.get((a['kind'], key(ALIASES.get(a['name'], a['name']))))
        # Classes/races are not equivalent in their entirety: PHB includes
        # additional subclasses/subraces and narrative. Only exact entry kinds
        # with an explicit name match are reused automatically.
        if equivalent and (source.book == 'SRD 5.1' or a['kind'] in ['spell', 'creature', 'feat', 'background']):
            entry['recordId'] = equivalent['id']
            entry['extraction'] = 'existing-equivalent'
            inventory.append(entry)
            index[source.book].append((a['start'], end, equivalent['id']))
            return
        rec = record(source, a['name'], a['kind'], a['start'], end, rr)
        if a.get('idName'):
            rec['id'] = f'{slug(a["idName"])}-{a["kind"]}-srd51-2014'
        if a['kind'] == 'spell':
            rec = spell_record(rec, rr, spell_classes.get(key(a['name']), set()))
            if rec is None:
                entry['extraction'] = 'failed'
                failures.append(f"{source.book} p.{a['start'][0]} {a['name']}: spell metadata requires review")
        if rec and rec.get('body', rec.get('description', '')).strip():
            ident = rec['id']
            if ident in generated:
                # Distinct sections with identical headings must not overwrite.
                ident += '-p' + str(a['start'][0])
                rec['id'] = ident
            generated[ident] = rec
            entry['recordId'] = ident
            index[source.book].append((a['start'], end, ident))
        else:
            entry['extraction'] = 'failed'
        inventory.append(entry)

    spell_classes = defaultdict(set)
    for name, classes in supplemental_classes(sources['XGtE']).items():
        spell_classes[name].update(classes)
    source = sources['PHB-2014']
    current_class = None
    for level, name, sheet in source.doc.get_toc():
        if level == 3 and name.lower().endswith(' spells'):
            current_class = name.split()[0].title()
        elif level <= 3:
            current_class = None
        elif level == 5 and current_class:
            spell_classes[key(name)].add(current_class)
    for a, end, rr in srd_sections(sources['SRD 5.1']):
        put(sources['SRD 5.1'], a, end, rr)
    creature_names = {key(r['name']) for r in library.values() if r['kind'] == 'creature' and r['source']['book'] == 'SRD 5.1'}
    for a, end, rr in srd_monster_sections(sources['SRD 5.1'], creature_names):
        put(sources['SRD 5.1'], a, end, rr)

    # Normalize known names against existing independently maintained inventories.
    canonical = {}
    for file in ['data/research/rogue-spells.json', 'manifests/druid.json']:
        data = json.loads((ROOT / file).read_text(encoding='utf8'))
        for e in data.get('spells', data.get('entries', [])):
            canonical[key(e['name'])] = e['name']
            if file.endswith('rogue-spells.json'):
                spell_classes[key(e['name'])].add('Wizard')
    anchors = phb_anchors(source)
    located = sorted([a for a in anchors if a['start']], key=lambda a: a['start'])
    for a in anchors:
        if a['start'] is None:
            inventory.append(dict(name=a['name'], kind=a['kind'], category=a['kind'], source=dict(book=source.book, page=a['page']),
                                  status='unverified', extraction='unlocated'))
            failures.append(f"PHB-2014 p.{a['page']} {a['name']}: heading not located")
    for i, a in enumerate(located):
        end = located[i + 1]['start'] if i + 1 < len(located) else (312, 0, 0)
        if end <= a['start']:
            continue
        rr = source.span(a['start'], end)[a['skip']:]
        put(source, a, end, rr)

    # Reusable class lists retain PHB-only names/options while spell bodies
    # still resolve to SRD equivalents wherever available.
    phb_pages = {'Bard': 207, 'Cleric': 207, 'Druid': 208, 'Paladin': 208,
                 'Ranger': 209, 'Sorcerer': 209, 'Warlock': 210, 'Wizard': 210}
    for class_name, page in phb_pages.items():
        groups = defaultdict(list)
        for e in inventory:
            if e['source']['book'] != 'PHB-2014' or e['kind'] != 'spell' or not e.get('recordId'):
                continue
            if class_name not in spell_classes[key(e['name'])]:
                continue
            r = generated.get(e['recordId']) or library[e['recordId']]
            groups[r['level']].append(e['name'])
        name = class_name + ' spell list'
        rec = record(source, name, 'rules', (page, 0, 0), (page + 1, 0, 0), [])
        rec['body'] = '\n\n'.join('#### ' + ('Cantrips' if level == 0 else f'Level {level}') + '\n\n' +
                                  '\n'.join('- ' + n for n in sorted(set(names))) for level, names in sorted(groups.items()))
        if class_name == 'Wizard':
            rec['sourcePages'] = [210, 211]
        generated[rec['id']] = rec
        inventory.append(dict(name=name, kind='rules', category='rules', source=rec['source'],
                              status='transcribed', extraction='source-class-list', recordId=rec['id']))

    # Supplement coverage is driven by existing handbook requests, not by
    # everything registered on disk. Preserve ranges before migration.
    request_file = ROOT / 'data/research/handbook-source-requests.json'
    if request_file.exists():
        requests = json.loads(request_file.read_text(encoding='utf8'))
    else:
        requests = []
        for file in (ROOT / 'handbooks').rglob('*.brew'):
            for match in re.finditer(r'<OfficialPDF source="([^"]+)" pages="([^"]+)"\s*/>', file.read_text(encoding='utf8')):
                pages = set()
                for span in match[2].split(','):
                    parts = list(map(int, span.split('-')))
                    pages.update(range(parts[0], parts[-1] + 1))
                requests.append(dict(file=file.relative_to(ROOT).as_posix(), directive=match[0], book=match[1], pages=sorted(pages)))
        save(request_file, requests)
    # Soulknife's final features continue into the left column of p.65; the
    # former original-page packet stopped at p.64 and omitted those features.
    for request in requests:
        if request['book'] == 'TCoE' and 62 in request['pages'] and 64 in request['pages']:
            request['pages'] = sorted(set(request['pages'] + [65]))
    save(request_file, requests)
    for book in ['XGtE', 'TCoE']:
        wanted = sorted({p for r in requests if r['book'] == book for p in r['pages']})
        ranges = []
        for p in wanted:
            if ranges and p == ranges[-1][1] + 1:
                ranges[-1][1] = p
            else:
                ranges.append([p, p])
        source = sources[book]
        aa = supplemental_anchors(source, ranges)
        for i, a in enumerate(aa):
            if source.book == 'TCoE' and a['name'] in ['TCoE supporting rules 35-40', 'TCoE supporting rules 75-75']:
                # The requested Druid/Wizard sections begin in the right-hand
                # column. Left-hand Twilight/Genie continuations are unrelated
                # incomplete fragments, not reusable requested content.
                continue
            if a['kind'] == 'spell':
                a['name'] = canonical.get(key(a['name']), a['name'])
            bound = next(last + 1 for first, last in ranges if first <= a['start'][0] <= last)
            end = min(aa[i + 1]['start'], (bound, 0, 0)) if i + 1 < len(aa) else (bound, 0, 0)
            rr = source.span(a['start'], end)[a['skip']:]
            if rr:
                put(source, a, end, rr)

    for name, block in spirits.items():
        source = sources['TCoE']
        start = (block[0]['page'], block[0]['col'], block[0]['y'])
        rec = record(source, name, 'rules', start, start, block)
        rec['body'] = render_spirit(block, SPIRITS[name][2])
        rec['provenance']['corrections'].append('Separated the shaded spirit template from the enclosing spell; ability cells checked against the supplied page image; normalized OCR dice glyphs.')
        generated[rec['id']] = rec
        inventory.append(dict(name=name, kind='rules', category='summoned-spirit', source=rec['source'],
                              status='transcribed', extraction='source-panel', recordId=rec['id']))

    # Independently enumerate SRD spell and creature headings represented by
    # provider records. Keep missing verification explicit, never mark reviewed.
    for kind, first, last, font in [('spell', 114, 194, 'GillSans'), ('creature', 261, 403, 'Calibri-Bold'), ('magic-item', 207, 253, 'GillSans')]:
        source = sources['SRD 5.1']
        seen = set()
        for page in range(first, last + 1):
            page_rows = source.page(page)
            for row_index, row in enumerate(page_rows):
                if font not in row['fonts'] or not 11 <= row['size'] <= 13:
                    continue
                ident = kind, key(row['text'])
                if ident in seen:
                    continue
                if kind == 'creature' and 358 <= page <= 365:
                    continue
                r = existing.get((kind, key(ALIASES.get(row['text'], row['text']))))
                if not r and row_index + 1 < len(page_rows):
                    following = page_rows[row_index + 1]
                    if following['col'] == row['col'] and following['y'] - row['y'] < 20:
                        r = existing.get((kind, key(row['text'] + ' ' + following['text'])))
                if r:
                    seen.add(ident)
                    inventory.append(dict(name=r['name'], kind=kind, category=kind, source=dict(book=source.book, page=page),
                                          status='transcribed', extraction='existing-equivalent', recordId=r['id']))

    # Explicit variants are described under a shared heading, rather than
    # repeated as independent stat blocks in the source.
    for name, page, heading, word in [('Giant Rat (Diseased)', 378, 'Variant: Diseased Giant Rats', 'diseases'),
        *[(f'Swarm of {insect.title()}', 391, 'Variant: Insect Swarms', insect) for insect in ['beetles', 'centipedes', 'spiders', 'wasps']]]:
        text = ' '.join(r['text'] for r in sources['SRD 5.1'].page(page))
        if key(heading) not in key(text) or word not in text.lower():
            raise ValueError(f'Variant source evidence missing: {name}')
        r = existing[('creature', key(name))]
        inventory.append(dict(name=name, kind='creature', category='creature', source=dict(book='SRD 5.1', page=page),
                              status='transcribed', extraction='explicit-source-variant', sourceHeading=heading, recordId=r['id']))

    # This section follows the A–Z items and is maintained by the item-rules
    # importer; it must still participate in complete SRD coverage.
    inventory.append(dict(name='Sentient Magic Items',kind='rules',category='rules',
        source=dict(book='SRD 5.1',page=251),status='transcribed',
        extraction='existing-source-section',recordId='sentient-magic-items-srd51-2014'))

    overrides_file = ROOT / 'private/reference/rules-overrides.json'
    source_reviews = load_source_reviews()['records']
    private_reviews = load_source_reviews(private=True)['records']
    if source_reviews.keys() & private_reviews.keys():
        raise ValueError('Duplicate public/private source review IDs')
    source_reviews.update(private_reviews)
    public_overrides_file = ROOT / 'data/research/rules-overrides.json'
    overrides = json.loads(public_overrides_file.read_text(encoding='utf8')) if public_overrides_file.exists() else {}
    private_overrides = json.loads(overrides_file.read_text(encoding='utf8')) if overrides_file.exists() else {}
    if overrides.keys() & private_overrides.keys():
        raise ValueError('Duplicate public/private editorial override IDs')
    overrides.update(private_overrides)
    relocations_file = ROOT / 'private/reference/source-review/phb-class-relocations.json'
    relocations = json.loads(relocations_file.read_text(encoding='utf8')) if relocations_file.exists() else []
    for folder in ['library/imported/official-srd/rules', 'private/content/rules-import']:
        dest = (ROOT / folder).resolve()
        if not dest.is_relative_to(ROOT.resolve()):
            raise ValueError('Extraction destination outside workspace')
        for stale in dest.glob('*.json'):
            if stale.stem not in generated:
                stale.unlink()
    for ident, rec in generated.items():
        if rec['kind'] == 'spell':
            relations = json.loads((ROOT / 'data/research/druid-relations.json').read_text(encoding='utf8'))
            rec['availability'] = [dict(**{'class': c}, kind='base') for c in rec['classes']]
            rec['availability'] += [{k: v for k, v in g.items() if k != 'spell'} for g in relations['grants'] if key(g['spell']) == key(rec['name'])]
        # Manual corrections are separate from machine output and survive reimport.
        for relocation in relocations:
            if ident != relocation['parent'].lower() + '-class-phb-2014':
                continue
            if relocation['sourceHash'] != rec['provenance']['revision']:
                raise ValueError(f'Stale class section relocation: {ident}')
            if relocation['body'] not in rec['body']:
                rec['body'] += '\n\n' + relocation['body']
            rec['sourcePages'] = sorted(set(rec['sourcePages'] + relocation['pages']))
        if ident in overrides:
            override = overrides[ident]
            if override.get('sourceHash') != rec['provenance']['revision']:
                raise ValueError(f'Stale correction for changed source: {ident}')
            changes = override.get('changes', {})
            if any(field in changes for field in ['id', 'kind', 'source', 'sourcePages', 'provenance']):
                raise ValueError(f'Correction cannot change source identity: {ident}')
            rec.update(changes)
            rec['provenance']['corrections'].append('Applied source-hash-bound editorial override: ' + ', '.join(sorted(changes)))
        folder = 'library/imported/official-srd/rules' if rec['source']['book'] == 'SRD 5.1' else 'private/content/rules-import'
        rec = apply_source_review(rec, source_reviews)
        generated[ident] = rec
        save(ROOT / folder / (ident + '.json'), rec)
    for entry in inventory:
        inventory_record = generated.get(entry.get('recordId'))
        if inventory_record:
            entry['name'] = inventory_record['name']
    public_entries = [e for e in inventory if e['source']['book'] == 'SRD 5.1']
    private_entries = [e for e in inventory if e['source']['book'] != 'SRD 5.1']
    pending = sum((generated.get(e.get('recordId')) or library.get(e.get('recordId')) or {}).get('reviewStatus') != 'reviewed' for e in inventory)
    base = dict(edition='2014', evidence=[dict(book=b, sha256=s.hash) for b, s in sources.items()],
                research=dict(coverage='Source-derived extraction inventory; source review complete.' if not pending and not failures else 'Source-derived extraction inventory; review is incomplete.',
                              review='Machine transcription is not source-image verification.'))
    save(ROOT / 'data/research/srd-content-inventory.json', dict(base, title='SRD 5.1 content inventory', entries=public_entries))
    save(ROOT / 'private/reference/core-content-inventory.json', dict(base, title='2014 core and handbook supplements', entries=inventory))
    pending = sum((generated.get(e.get('recordId')) or library.get(e.get('recordId')) or {}).get('reviewStatus') != 'reviewed' for e in inventory)
    save(ROOT / 'private/reference/rules-extraction-report.json', dict(generated=len(generated), expected=len(inventory), failures=failures,
         pendingReview=pending, complete=not pending and not failures, privateEntries=len(private_entries)))
    if args.migrate:
        originals_file = ROOT / 'data/research/handbook-source-compositions.json'
        originals = json.loads(originals_file.read_text(encoding='utf8'))
        previous_file = ROOT / 'private/reference/last-handbook-migration.json'
        previous = json.loads(previous_file.read_text(encoding='utf8')) if previous_file.exists() else originals
        for file in originals:
            current = (ROOT / file).read_text(encoding='utf8')
            if current != originals[file] and current != previous.get(file):
                raise ValueError(f'{file}: composition changed since migration; preserve edits before regenerating')
        texts = dict(originals)
        all_records = dict(library, **generated)
        def choose(name, kind, book, prefer_srd=False):
            books = ['SRD 5.1', book] if prefer_srd else [book]
            for wanted in books:
                for e in inventory:
                    if e['source']['book'] == wanted and e['kind'] == kind and key(e['name']) == key(name) and e.get('recordId'):
                        return e['recordId']
            raise ValueError(f'No reusable {kind}: {book} {name}')
        for req in requests:
            ids = []
            pages = set(req['pages'])
            book, file = req['book'], req['file']
            if book == 'PHB-2014' and 94 in pages:
                ids = [choose('Rogue', 'class', book, True), choose('Thief', 'subclass', book, True),
                       choose('Assassin', 'subclass', book), choose('Arcane Trickster', 'subclass', book)]
            elif book == 'PHB-2014' and 64 in pages:
                ids = [choose('Druid', 'class', book, True), choose('Circle of the Land', 'subclass', book), choose('Circle of the Moon', 'subclass', book)]
            elif book == 'PHB-2014' and 201 in pages:
                ids = [choose('What Is a Spell?', 'rules', book, True), choose('Casting a Spell', 'rules', book, True), choose('Wizard spell list', 'rules', book)]
            elif min(pages) >= 100 and (book != 'PHB-2014' or min(pages) >= 211):
                expected_file = 'data/research/rogue-spells.json' if 'rogue' in file else 'manifests/druid.json'
                expected = json.loads((ROOT / expected_file).read_text(encoding='utf8'))
                for e in expected.get('spells', expected.get('entries', [])):
                    if e.get('kind', 'spell') != 'spell' or e['source']['book'] != book:
                        continue
                    if 'rogue' in file and e.get('id'):
                        continue  # already composed in the shared SRD spell section
                    if 'druid' in file:
                        continue  # now selected with correct access by SpellList
                    try:
                        ids.append(choose(e['name'], 'spell', book))
                    except ValueError:
                        continue  # unavailable publications remain explicit audit gaps
                if book == 'XGtE' and any(key(all_records[ident]['name']) == key('Tiny Servant') for ident in ids):
                    ids.append(choose('Tiny Servant', 'rules', book))
                if book == 'TCoE':
                    # Spirit stat blocks belong with their spell even though they
                    # scale with slot level and are not ordinary creature records.
                    if 'rogue' in file:
                        selected_spells = {key(all_records[ident]['name']) for ident in ids}
                    else:
                        selected_spells = {key(r['name']) for r in all_records.values() if r['kind'] == 'spell' and
                            any(g['class'] == 'Druid' for g in r.get('availability', []))}
                    for name, (spell, page, abilities) in SPIRITS.items():
                        if key(spell) in selected_spells:
                            ids.append(choose(name, 'rules', book))
                if not ids:
                    texts[file] = texts[file].replace(req['directive'], '<!-- Supplemental spells are selected from reusable records above. -->')
                    continue
            else:
                for start, end, ident in index[book]:
                    if start[0] not in pages:
                        continue
                    rec = all_records[ident]
                    if rec['name'].startswith(book + ' supporting rules') and (min(pages) < 60 or 75 in pages):
                        continue
                    if book == 'XGtE' and 44 in pages and start[0] >= 48:
                        continue
                    if book == 'TCoE' and 62 in pages and start[0] == 65:
                        continue  # Sorcerer begins on the same source page
                    if book == 'TCoE' and 75 in pages and rec['name'] in ['Elemental Gift', 'Sanctuary Vessel', 'Limited Wish']:
                        continue
                    if book == 'PHB-2014':
                        ident = choose(rec['name'], rec['kind'], book, True)
                    if ident not in ids:
                        ids.append(ident)
            if not ids:
                raise ValueError(f"No extracted records replace {req['directive']}")
            ids = list(dict.fromkeys(ids))
            replacement = '\n'.join(f'<{KINDS[all_records[ident]["kind"]]} id="{ident}" />' for ident in ids)
            texts[req['file']] = texts[req['file']].replace(req['directive'], replacement)
        for file, text in texts.items():
            text = text.replace('Supplemental Spell Pages', 'Supplemental Spell Entries')
            text = text.replace("original PHB pp. 97–98", 'reusable Arcane Trickster entry')
            text = text.replace('original pages provide their complete operating rules', 'reusable entries provide their complete operating rules')
            text = text.replace("The original pages below supply the guide's additional PHB and Xanathar spells.\nWhole source pages may also contain neighboring entries. Check spell access\nagainst your class, subclass, and optional features.", 'The spell section includes reusable PHB and Xanathar entries. Check spell access against your class, subclass, and optional features.')
            text = text.replace('Whole original pages preserve the spell text and adjacent material. Use the selector to determine Wizard eligibility and school restrictions. Higher-level or non-Wizard neighbors are not extra choices.', 'These reusable spell entries supplement the SRD entries above. Use the selector to determine Wizard eligibility and school restrictions.')
            text = text.replace('Original spell packets retain complete presentations, including spirit templates and continuation pages. Neighboring entries on a source page do not grant spell access.', 'Supplemental spells and spirit templates use reusable entries. Inclusion in this reference does not grant spell access.')
            text = text.replace('The following source pages include general spellcasting and the Wizard list; other class lists on neighboring pages are not additional access. The full Wizard list includes higher-level spells an Arcane Trickster cannot learn through its class progression.', 'The following reusable rules explain spellcasting. Use the spell selector for Wizard eligibility and the Arcane Trickster progression for learnable spell levels.')
            texts[file] = text
            (ROOT / file).write_text(text, encoding='utf8')
        save(previous_file, texts)
        for file in (ROOT / 'handbooks').glob('*.book.json'):
            config = json.loads(file.read_text(encoding='utf8'))
            config['privateLibraryRoots'] = ['private/content'] + [p for p in config.get('privateLibraryRoots', [])
                if p.replace('\\', '/').rstrip('/') != 'private/content' and not p.replace('\\', '/').startswith('private/content/')]
            config.pop('allowOriginalPDF', None)
            save(file, config)
    print(json.dumps(dict(generated=len(generated), expected=len(inventory), extractionFailures=len(failures), pendingReview=pending, complete=not pending and not failures)))


if __name__ == '__main__':
    main()
