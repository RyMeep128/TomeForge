"""Optional independent PDF QA: Poppler, pypdf, and Pillow."""
from pathlib import Path
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pypdf import PdfReader
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'tmp/pdfs/introduction-review'
TOPICS = json.loads((ROOT / 'data/research/introduction-sources.json').read_text(encoding='utf-8'))['topics']


def normalized(text):
    text = re.sub(r'[^a-z0-9]', '', text.lower())
    text = re.sub(r'tomeforge2014rules\d+', '', text)
    return re.sub(r'page\d+', 'page', text)


def review(name):
    pdf = ROOT / f'output/pdf/{name}.pdf'
    manifest = json.loads(pdf.with_suffix('.manifest.json').read_text(encoding='utf-8'))
    headings = manifest['pageMap']['headings']
    cursor = 0
    destinations = []
    for topic in TOPICS:
        match = next((i for i in range(cursor, len(headings)) if headings[i]['title'] == topic['title']), None)
        assert match is not None, f'{name}: missing or out-of-order topic {topic["title"]}'
        destinations.append(headings[match]['page'])
        cursor = match + 1
    first, last = destinations[0], destinations[-1]
    pages = PdfReader(pdf).pages
    texts = [p.extract_text() for p in pages[first - 1:last]]
    assert all(len(t) > 700 for t in texts), f'{name}: suspicious short introductory page'
    assert all(abs(float(p.mediabox.width) - 612) < .1 and abs(float(p.mediabox.height) - 792) < .1 for p in pages)
    folder = OUT / name
    folder.mkdir(parents=True, exist_ok=True)
    subprocess.run(['pdftoppm', '-f', str(first), '-l', str(last), '-r', '90', '-png', str(pdf), str(folder / 'page')], check=True, capture_output=True)
    images = sorted(folder.glob('page-*.png'))
    assert len(images) == last - first + 1
    sheets = []
    for offset in range(0, len(images), 2):
        pair = [Image.open(p).convert('RGB') for p in images[offset:offset + 2]]
        sheet = Image.new('RGB', (pair[0].width * 2, pair[0].height + 28), '#ece6d8')
        draw = ImageDraw.Draw(sheet)
        for i, picture in enumerate(pair):
            sheet.paste(picture, (i * pair[0].width, 28))
            draw.text((i * pair[0].width + 12, 7), f'{name} / PDF page {first + offset + i}', fill='#2a231b')
        target = folder / f'review-{offset // 2 + 1:02}.jpg'
        sheet.save(target, quality=94)
        sheets.append(str(target.relative_to(ROOT)))
        for picture in pair:
            picture.close()
    result = {'book': name, 'first': first, 'last': last, 'introPages': len(texts), 'totalPages': len(pages), 'reviewSheets': sheets}
    print(f'{name}: {len(texts)} introductory pages, all 34 topics in order; {len(pages)} total PDF pages', flush=True)
    return result, normalized(' '.join(texts))


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(review, ['druid-introduction', 'druid', 'druid-with-sourcebooks']))
    assert results[0][1] == results[1][1] == results[2][1], 'Instructional text differs across editions beyond physical page references'
    (OUT / 'report.json').write_text(json.dumps({'textParity': True, 'books': [r[0] for r in results]}, indent=2) + '\n', encoding='utf-8')
    print('Introduction text parity passed across all three editions. Inspect review sheets for visual QA.', flush=True)
