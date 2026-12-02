"""Check physical destinations and render the completed Rogue PDF for visual QA.

Requires pypdf, Pillow, and Poppler pdftoppm. Outputs stay under tmp/pdfs/.
This supplements visual inspection; it does not replace it.
"""
import json
import subprocess
import argparse
import hashlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageChops, ImageStat
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
MAJOR = {
    'rogue': [
        'Contents', 'Welcome to Dungeons & Dragons', 'How Combat Works', 'Playing a Rogue',
        'Rogue Class and Archetypes', 'Inquisitive, Mastermind, Scout, and Swashbuckler',
        'Steady Aim, Phantom, and Soulknife', 'Equipment, Tools, and Shared Rules',
        'Optional Feats', 'Printing Checklist and Reference Gaps',
    ],
    'rogue-arcane-trickster': [
    'Contents', 'Using This Companion',
    'Introduction to Spellcasting', 'Arcane Trickster Spellcasting',
    'Arcane Trickster Rules and Errata', 'Arcane Trickster Spell Selector',
    'Shared Wizard Spell Entries', 'PHB-2014 Supplemental Spell Pages',
    'XGtE Supplemental Spell Pages', 'TCoE Supplemental Spell Pages',
    'Find Familiar', 'Animate Dead', 'Polymorph Favorites',
    'Optional Expanded Wizard Choices', 'Spell and Creature Reference Gaps', 'Spell Index', 'Creature Index',
    ],
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--book', choices=MAJOR, default='rogue')
    parser.add_argument('--pages', help='Refresh a physical range, e.g. 29-39. Requires an existing render of all unchanged pages; extend through the last page when pagination changes.')
    args = parser.parse_args()
    book = args.book
    OUT = ROOT / f'tmp/pdfs/{book}-review'
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((ROOT / f'output/pdf/{book}.manifest.json').read_text())
    physical = manifest['pageMap']
    pdf = ROOT / f'output/pdf/{book}.pdf'
    reader = PdfReader(pdf)
    assert len(reader.pages) == len(physical['pages'])
    sections = {}
    for title in MAJOR[book]:
        page = next(h['page'] for h in physical['headings'] if h['title'] == title)
        assert page % 2 == 1, (title, page)
        sections[title] = page
    blanks = [p['number'] for p in physical['pages'] if p['kind'] == 'blank']
    for page in blanks:
        assert page % 2 == 0 and not reader.pages[page - 1].extract_text().strip(), page
    # Check that all recorded full entries survive into the assembled PDF.
    normalize = lambda s: ''.join(c.lower() for c in s if c.isalnum())
    for entry in physical['entries'].values():
        assert any(normalize(entry['name']) in normalize(reader.pages[p-1].extract_text()) for p in entry['pages']), entry['name']
    if book == 'rogue':
        assert not physical['entries'], 'Core Rogue contains a full spell or creature entry'
        assert not any(h['title'] in ['Spell Index', 'Creature Index', 'Arcane Trickster Spellcasting'] for h in physical['headings'])
        assert 'Rogue: Arcane Trickster' in ''.join(page.extract_text() for page in reader.pages[:40]), 'Missing companion notice'
    print(f'{book}: {len(reader.pages)} pages; {len(sections)} major boundaries on odd pages; {len(blanks)} parchment backs; all composed entry names retained.', flush=True)
    command = ['pdftoppm', '-scale-to', '900', '-png']
    if args.pages:
        first, last = map(int, args.pages.split('-'))
        assert 1 <= first <= last <= len(reader.pages)
        assert all((OUT / f'page-{page:03}.png').exists() for page in range(1, len(reader.pages)+1) if not first <= page <= last), 'Run a complete review first'
        command += ['-f', str(first), '-l', str(last)]
    subprocess.run(command + [str(pdf), str(OUT / 'page')], check=True, capture_output=True)
    for file in OUT.glob('page-*.png'):
        if int(file.stem.split('-')[-1]) > len(reader.pages):
            file.unlink()
    files = sorted(OUT.glob('page-*.png'))
    assert len(files) == len(reader.pages)
    reference_page = next(p['number'] for p in physical['pages'] if p['kind'] == 'generated' and p['number'] > 1)
    with Image.open(files[reference_page - 1]) as reference:
        reference_corner = reference.convert('RGB').crop((8, 8, 35, 35))
    for page in blanks:
        with Image.open(files[page - 1]) as im:
            paper = im.convert('RGB')
            assert sum(ImageStat.Stat(paper).mean) / 3 < 250, f'White divider back p. {page}'
            difference = ImageChops.difference(paper.crop((8, 8, 35, 35)), reference_corner)
            assert max(ImageStat.Stat(difference).mean) <= 1, f'Divider back does not match normal page parchment: p. {page}'
    # Six-page review sheets at readable resolution, including every page.
    for file in OUT.glob('review-*.jpg'):
        file.unlink()
    for start in range(0, len(files), 6):
        pictures = [Image.open(p).convert('RGB') for p in files[start:start+6]]
        width, height = pictures[0].size
        sheet = Image.new('RGB', (width*2, (height+25)*3), '#e6e6e6')
        draw = ImageDraw.Draw(sheet)
        for index, picture in enumerate(pictures):
            x, y = (index % 2)*width, (index // 2)*(height+25)
            draw.text((x+8, y+6), f'{book} / physical page {start+index+1}', fill='#111111')
            sheet.paste(picture, (x, y+25))
            picture.close()
        sheet.save(OUT / f'review-{start//6+1:02}.jpg', quality=90)
    (OUT / 'report.json').write_text(json.dumps(dict(book=book, pdfSha256=hashlib.sha256(pdf.read_bytes()).hexdigest(), pages=len(reader.pages), majorSections=sections, blankBacks=blanks, entryNamesRetained=True, dividerBacksMatchParchment=True, dividerBacksHaveNoText=True, refreshedRange=args.pages or 'all'), indent=2)+'\n')
    print('Refreshed '+(args.pages or 'every page')+'; divider backs match the normal parchment and contain no text. Review sheets: '+str(OUT), flush=True)


if __name__ == '__main__':
    main()
