"""Transcribe supporting rules from the official SRD and supplied Xanathar PDF.

Source-located extraction; original pages are never inserted in the book.
"""
import importlib.util
import hashlib
from pathlib import Path
import pymupdf as fitz

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('items',ROOT/'scripts/import-magic-items.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


def table(rect, xs, ys, headers, labels): return dict(rect=rect,xs=xs,ys=ys,headers=headers,labels=labels)


SRD_TABLES={
 251:[table((328,232,555,334),[328,361,555],[244,266,288],['d100','Communication'],['01-60','61-90','91-00']),
      table((328,407,555,466),[328,348,555],[419,430,441,452],['d4','Senses'],['1','2','3','4']),
      table((328,526,555,596),[328,360,435,468,555],[538,549,560,571,582],['d100','Alignment','d100','Alignment'],['01-15','16-35','36-50','51-63','64-73'])],
 252:[table((57,100,286,389),[57,80,286],[112,145,178,200,222,244,266,299,332,354],['d10','Purpose'],list(map(str,range(1,11))))]
}
X_TABLES={
126:[table((327,62,565,199),[327,378,565],[79,92,105,118,131,144,157,170,183],['Check Total','Items Found'],['1-5','6-10','11-15','16-20','21-25','26-30','31-35','36-40','41+']),
     table((327,223,565,305),[327,395,565],[236,249,262,275,288],['Rarity','Asking Price'],['Common','Uncommon','Rare','Very rare','Legendary']),
     table((327,416,565,603),[327,365,565],[431,444,457,470,495,508,521,534,547,560,573,586],['d12','Complication'],list(map(str,range(1,13))))],
129:[table((50,291,288,373),[50,134,288],[305,318,331,344,357],['Rarity','Monster CR'],['Common','Uncommon','Rare','Very rare','Legendary']),
     table((50,585,288,666),[50,130,178,288],[599,612,625,638,650],['Rarity','Workweeks','Cost'],['Common','Uncommon','Rare','Very rare','Legendary']),
     table((316,555,565,711),[316,350,565],[569,594,619,644,669,694],['d6','Complication'],list(map(str,range(1,7))))],
130:[table((56,132,300,200),[56,151,225,300],[145,158,171,184],['Potion','Time','Cost'],['Healing','Greater healing','Superior healing','Supreme healing'])],
133:[table((44,539,292,685),[44,107,180,292],[553,566,579,592,605,618,631,644,657,670],['Spell Level','Time','Cost'],['Cantrip','1st','2nd','3rd','4th','5th','6th','7th','8th','9th']),
     table((313,92,565,248),[313,346,565],[106,131,156,181,206,231],['d6','Complication'],list(map(str,range(1,7)))),
     table((313,461,565,541),[313,383,565],[474,487,500,513,526],['Rarity','Base Price'],['Common','Uncommon','Rare','Very rare','Legendary']),
     table((313,578,565,643),[313,362,565],[602,615,628],['Check Total','Offer'],['1-10','11-20','21+'])],
134:[table((59,414,301,555),[59,95,301],[428,453,478,491,516,541],['d6','Complication'],list(map(str,range(1,7))))]
}
# These four table cells have ambiguous or absent OCR glyphs. Values were checked
# against the supplied printed-page image, not inferred from other editions.
X_TABLES[129][1]['patches']=[(0,1,'1'),(0,2,'50 gp'),(3,1,'25'),(4,1,'50')]


def page_lines(doc, number, book, specs, predicate):
    page=doc[number-1 if book=='SRD' else m.source_sheet(book,number)]
    lines=[l for l in m.source_lines(page,book,number) if predicate(l)]
    for t in specs:
        x0,y0,x1,y1=t['rect']
        lines=[l for l in lines if not(x0-2<=l['box'][0]<x1 and y0<=l['box'][1]<y1)]
        event=dict(text=m.markdown_table(page,t),box=t['rect'],page=number,col=int(x0>page.rect.width/2),table=True,size=9,fonts=[])
        if predicate(event): lines.append(event)
    return sorted(lines,key=lambda l:(l['col'],round(l['box'][1],1),l['box'][0]))


def rules_text(lines, book):
    chunks=[];buf=[]
    for l in lines:
        heading=not l.get('table') and (book=='SRD' and any('GillSans' in f for f in l['fonts']) or book=='XGtE' and l['text'].strip().isupper() and len(l['text'].strip())>8)
        if heading:
            if buf:chunks.append(m.paragraphs(buf,book));buf=[]
            chunks.append('#### '+m.clean(l['text']).title())
        else: buf.append(l)
    if buf: chunks.append(m.paragraphs(buf,book))
    return '\n\n'.join(chunks)


def write_rule(name, book, page, body, file):
    public=book=='SRD 5.1'
    r=dict(kind='rules',id=m.slug(name)+'-'+('srd51' if public else 'xgte')+'-2014',name=name,edition='2014',body=body,
           source=dict(book=book,page=page),reviewStatus='transcribed',
           provenance=dict(provider='Official SRD PDF' if public else 'Supplied sourcebook PDF',upstreamId=name,
                           url=m.OFFICIAL_SRD if public else 'local-source:XGtE',revision=hashlib.sha256(file.read_bytes()).hexdigest(),
                           license='CC-BY-4.0' if public else 'Proprietary; private local transcription',corrections=['Reconstructed tables and normalized line wraps.']))
    m.save(ROOT/('library/custom/magic-item-rules' if public else 'private/content/magic-item-rules')/(r['id']+'.json'),r)


def main():
    file=ROOT/'tmp/pdfs/SRD_CC_v5.1.pdf';doc=fitz.open(file)
    lines=page_lines(doc,206,'SRD',[],lambda l:True)+page_lines(doc,207,'SRD',[],lambda l:True)
    # Slice by the actual A-Z heading rather than the guide's page claims.
    stop=next(i for i,l in enumerate(lines) if m.clean(l['text'])=='Magic Items A-Z')
    write_rule('Using Magic Items','SRD 5.1',206,rules_text(lines[:stop],'SRD'),file)
    lines=page_lines(doc,251,'SRD',SRD_TABLES[251],lambda l:l['col']==1 or l['box'][1]>=377)
    lines+=page_lines(doc,252,'SRD',SRD_TABLES[252],lambda l:l['col']==0 or l['box'][1]<178)
    write_rule('Sentient Magic Items','SRD 5.1',251,rules_text(lines,'SRD'),file)
    file=m.source_pdf('XGtE');doc=fitz.open(file)
    selections=[('Buying Magic Items',126,[(126,lambda l:l['col']==0 and l['box'][1]>=262 or l['col']==1 and l['box'][1]<634)]),
                ('Crafting Magic Items',128,[(128,lambda l:l['col']==1 and l['box'][1]>=257),(129,lambda l:True),(130,lambda l:l['col']==0 and l['box'][1]<201)]),
                ('Scribing Spell Scrolls',133,[(133,lambda l:l['col']==0 and l['box'][1]>=357 or l['col']==1 and l['box'][1]<260)]),
                ('Selling Magic Items',133,[(133,lambda l:l['col']==1 and l['box'][1]>=266),(134,lambda l:l['col']==0 and 390<l['box'][1]<578)])]
    for name,page,slices in selections:
        lines=[]
        for number,predicate in slices:lines+=page_lines(doc,number,'XGtE',X_TABLES.get(number,[]),predicate)
        write_rule(name,'XGtE',page,rules_text(lines,'XGtE'),file)
    m.apply_saved_reviews(['library/custom/magic-item-rules','private/content/magic-item-rules'])
    print('Imported 2 SRD rules records and 4 private Xanathar appendix records; matching source reviews reapplied.')


if __name__=='__main__':main()
