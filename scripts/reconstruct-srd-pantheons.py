"""Rejoin full-width deity table columns by physical word coordinates."""
import json
import re
import pymupdf as fitz
from source_review import ROOT
ALIGNMENTS={'LG','NG','CG','LN','N','CN','LE','NE','CE'}


def main():
    pdf=fitz.open(ROOT/'tmp/pdfs/SRD_CC_v5.1.pdf');tables={};current=None;starts=None
    for page_number in [360,361,362]:
        page=pdf[page_number-1]
        words=sorted([w for w in page.get_text('words') if 22<=w[1]<735],key=lambda w:(round(w[1]),w[0]))
        rows=[]
        for w in words:
            if rows and abs(w[1]-rows[-1][0][1])<2:rows[-1].append(w)
            else:rows.append([w])
        for row in rows:
            row.sort(key=lambda w:w[0]);text=' '.join(w[4] for w in row)
            if text in ['Celtic Deities','Greek Deities','Egyptian Deities','Norse Deities']:
                current=text;tables[current]=[];continue
            if current is None:continue
            if [w[4] for w in row][:2]==['Deity','Alignment']:
                starts=[row[0][0]-2,next(w[0] for w in row if w[4]=='Alignment')-2,
                    next(w[0] for w in row if w[4]=='Suggested')-2,next(w[0] for w in row if w[4]=='Symbol')-2];continue
            if starts is None:continue
            cells=['']*4
            for word in row:
                col=max(i for i,x in enumerate(starts) if word[0]>=x)
                cells[col]+=(' ' if cells[col] else '')+word[4]
            cells=[re.sub('[-\u00ad\u2010\u2011]+','-',c) for c in cells]
            if cells[1] in ALIGNMENTS:
                tables[current].append(cells)
            elif any(cells):
                if not tables[current]:raise ValueError((page_number,text,cells))
                for col,cell in enumerate(cells):
                    if cell:tables[current][-1][col]+=' '+cell
    assert {name:len(rows) for name,rows in tables.items()}=={'Celtic Deities':14,'Greek Deities':19,'Egyptian Deities':14,'Norse Deities':20}
    path=ROOT/'private/reference/source-review/srd-pantheon-cells.json';path.write_text(json.dumps(tables,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    for name,rows in tables.items():
        print(name)
        for row in rows:print(' | '.join(row))


if __name__=='__main__':main()
