"""Check assembled book destinations/order and render every page for visual QA.

Requires pymupdf, Pillow and Poppler pdftoppm. Writes private QA artifacts to tmp.
"""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path
import pymupdf as fitz
from PIL import Image,ImageDraw

ROOT=Path(__file__).resolve().parents[1]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--book',default='magic-items')
    parser.add_argument('--renderer',choices=['poppler','pymupdf'],default='poppler');args=parser.parse_args()
    name=args.book;pdf=ROOT/'output/pdf'/f'{name}.pdf'
    manifest=json.loads((ROOT/'output/pdf'/f'{name}.manifest.json').read_text(encoding='utf8'))
    page_map=manifest['pageMap'];doc=fitz.open(pdf)
    assert len(doc)==len(page_map['pages'])
    assert not manifest['official'], 'Original PDF insertions are forbidden'
    texts=[p.get_text() for p in doc]
    normalize=lambda s:''.join(c.lower() for c in s if c.isalnum())
    items={key:r for key,r in page_map['entries'].items() if r['type']=='magic-item'}
    assert len(items)==335
    for key,r in items.items():
        assert any(normalize(r['name']) in normalize(texts[p-1]) for p in r['pages']),(key,r['pages'])
    for p in page_map['pages']:
        if p['kind']=='blank':assert not texts[p['number']-1].strip()
    for h in page_map['headings']:
        if h['level']==1 and h['title']!='Credits':assert h['page']%2==1,(h['title'],h['page'])
    out=ROOT/'tmp/pdfs'/f'{name}-review';out.mkdir(parents=True,exist_ok=True)
    if args.renderer=='poppler':
        subprocess.run(['pdftoppm','-scale-to','800','-png',str(pdf),str(out/'page')],check=True,capture_output=True)
    else:
        for index,page in enumerate(doc):
            page.get_pixmap(matrix=fitz.Matrix(800/page.rect.height,800/page.rect.height)).save(out/f'page-{index+1:03}.png')
    files=sorted(out.glob('page-*.png'))
    assert len(files)==len(doc)
    for start in range(0,len(files),8):
        sheet=Image.new('RGB',(1240,4*825),'#e4e1da');draw=ImageDraw.Draw(sheet)
        for i,file in enumerate(files[start:start+8]):
            with Image.open(file) as im:
                im=im.convert('RGB');im.thumbnail((615,800));x=(i%2)*620;y=(i//2)*825
                draw.text((x+8,y+4),f'{name} / page {start+i+1}',fill='#111');sheet.paste(im,(x,y+22))
        sheet.save(out/f'review-{start//8+1:02}.jpg',quality=88)
    report=dict(book=name,pages=len(doc),items=len(items),originalPdfInsertions=0,entryNamesRetained=True,
                majorSectionsRecto=True,blankBacksHaveNoText=True,pdfSha256=hashlib.sha256(pdf.read_bytes()).hexdigest())
    (out/'report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(report,indent=2))


if __name__=='__main__':main()
