"""Render numbered source-line crops for discrepancies, without approving content."""
import argparse
import importlib.util
import json
from PIL import Image, ImageDraw
from source_review import ROOT

spec=importlib.util.spec_from_file_location('rules',ROOT/'scripts/import-rules.py')
rules=importlib.util.module_from_spec(spec);spec.loader.exec_module(rules)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('prefix')
    parser.add_argument('--book',default='PHB-2014')
    args=parser.parse_args()
    source=rules.Source(args.book)
    items=json.loads((ROOT/f'private/reference/source-review/{args.prefix}-reading-discrepancies.json').read_text(encoding='utf8'))['disagreements']
    crops=[]
    for i,d in enumerate(items):
        page=source.doc[source.sheet(d['page'])]
        width=page.rect.width
        rect=rules.fitz.Rect(15 if not d['col'] else width/2-5,max(0,d['y']-5),width/2+10 if not d['col'] else width-15,d['y']+20)
        pix=page.get_pixmap(matrix=rules.fitz.Matrix(2,2),clip=rect)
        crop=Image.frombytes('RGB',[pix.width,pix.height],pix.samples)
        panel=Image.new('RGB',(max(850,crop.width),crop.height+30),'white')
        ImageDraw.Draw(panel).text((5,5),f"{i}: {d['name']} p.{d['page']} col.{d['col']}",fill='black')
        panel.paste(crop,(0,28));crops.append(panel)
    folder=ROOT/'tmp/pdfs/source-review';folder.mkdir(parents=True,exist_ok=True)
    for start in range(0,len(crops),8):
        batch=crops[start:start+8]
        sheet=Image.new('RGB',(max(c.width for c in batch),sum(c.height for c in batch)),'white')
        y=0
        for crop in batch:sheet.paste(crop,(0,y));y+=crop.height
        sheet.save(folder/f'{args.prefix}-discrepancies-{start//8}.png')
    print(f'Rendered {len(crops)} source crops in {(len(crops)+7)//8} sheets.')


if __name__=='__main__':main()
