"""Independent image OCR excerpts aligned to source entry boundaries. No approval."""
import importlib.util
import json
from difflib import SequenceMatcher
from source_review import ROOT

spec = importlib.util.spec_from_file_location('rules', ROOT / 'scripts/import-rules.py')
rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)


def ocr_rows(source, page, english=True):
    cache = ROOT / 'private/reference/source-review/ocr' / (source.book + ('-english' if english else '')) / f'{page:03}.json'
    data = json.loads(cache.read_text(encoding='utf8'))
    assert data['sourceHash'] == source.hash
    width = source.doc[source.sheet(page)].rect.width
    native = source.page(page)
    result = []
    for line in data['lines']:
        x = min(p[0] for p in line['box']); y = min(p[1] for p in line['box'])
        x1 = max(p[0] for p in line['box']); y1 = max(p[1] for p in line['box'])
        if y < 22 or y > source.doc[source.sheet(page)].rect.height - 40: continue
        col = int(x >= width / 2)
        same_column = [r for r in native if r['col'] == col]
        near = min(same_column, key=lambda r: abs(r['y'] - y)) if same_column else None
        position_y = near['y'] if near and abs(near['y'] - y) < 9 else y
        result.append(dict(text=line['text'], x=x, x1=x1, y=position_y, rawY=y, y1=y1, col=col, page=page,
            size=near['size'] if near else y1-y, fonts=near['fonts'] if near else '', confidence=line['confidence'],
            leadBold=near['parts'][0].get('leadBold',False) if near else False))
    return rules.rows(result)


def excerpts(book, kind="spell"):
    source = rules.Source(book)
    anchors = sorted([a for a in rules.phb_anchors(source) if a['start']], key=lambda a:a['start'])
    records = {r['name']:r for p in (ROOT / 'private/content/rules-import').glob('*.json')
        for r in [json.loads(p.read_text(encoding='utf8'))] if r['source']['book'] == book and r['kind'] == kind}
    result = []
    for index, anchor in enumerate(anchors):
        if anchor['kind'] != kind or anchor['name'] not in records: continue
        end = anchors[index+1]['start'] if index+1<len(anchors) else (312,0,0)
        native = source.span(anchor['start'], end)
        cutoff = native[anchor['skip'] - 1]['y'] if anchor['skip'] else anchor['start'][2]-1
        rows = [r for page in range(anchor['start'][0],end[0]+1) for r in ocr_rows(source,page)
            if (anchor['start'][0],anchor['start'][1],cutoff+2) <= (r['page'],r['col'],r['y']) < end]
        result.append(dict(id=records[anchor['name']]['id'],kind=kind,name=anchor['name'],start=anchor['start'],end=end,rows=rows))
    return result


def supplemental_excerpts(book, kind='spell'):
    source = rules.Source(book)
    requests = json.loads((ROOT / 'data/research/handbook-source-requests.json').read_text(encoding='utf8'))
    wanted = sorted({p for request in requests if request['book'] == book for p in request['pages']})
    ranges = []
    for page in wanted:
        if ranges and page == ranges[-1][1] + 1: ranges[-1][1] = page
        else: ranges.append([page, page])
    anchors = rules.supplemental_anchors(source, ranges)
    records = [r for p in (ROOT / 'private/content/rules-import').glob('*.json')
               for r in [json.loads(p.read_text(encoding='utf8'))] if r['source']['book'] == book and r['kind'] == kind]
    panels = rules.spirit_blocks(source) if book == 'TCoE' else {}
    result = []
    for index, anchor in enumerate(anchors):
        if anchor['kind'] != kind: continue
        candidates = [r for r in records if r['source']['page'] == anchor['start'][0]]
        if not candidates: continue
        record = max(candidates, key=lambda r: SequenceMatcher(None, rules.key(r['name']), rules.key(anchor['name'])).ratio())
        if SequenceMatcher(None, rules.key(record['name']), rules.key(anchor['name'])).ratio() < .8:
            if 'supporting rules' in anchor['name']:
                # A range-start sentinel can precede the first actual heading
                # without producing a nonempty reusable record.
                continue
            raise ValueError('Unmatched source heading: ' + anchor['name'])
        bound = next(last + 1 for first, last in ranges if first <= anchor['start'][0] <= last)
        end = min(anchors[index + 1]['start'], (bound, 0, 0)) if index + 1 < len(anchors) else (bound, 0, 0)
        native = source.span(anchor['start'], end)
        if not native: continue
        cutoff = native[anchor['skip'] - 1]['y'] if anchor['skip'] else anchor['start'][2] - 1
        selected = []
        for page in range(anchor['start'][0], end[0] + (end[1:] != (0, 0))):
            for row in ocr_rows(source, page):
                pos = row['page'], row['col'], row['y']
                if not ((anchor['start'][0], anchor['start'][1], cutoff + 2) <= pos < end): continue
                if kind == 'spell' and any((block[0]['page'], block[0]['col'], block[0]['y'] - 5) <= pos <=
                    (block[-1]['page'], block[-1]['col'], block[-1]['y'] + 4) for block in panels.values()): continue
                selected.append(row)
        result.append(dict(id=record['id'], name=record['name'], start=anchor['start'], end=end,
                           endName=anchors[index + 1]['name'] if index + 1 < len(anchors) else None, rows=selected))
    return result


if __name__ == '__main__':
    result = excerpts('PHB-2014')
    path = ROOT / 'private/reference/source-review/phb-spell-ocr-comparison.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n',encoding='utf8')
    print(f'Prepared {len(result)} PHB-only spell excerpts.')
