"""Independent, cached reading of local PDF images for source review.

This does not approve records or replace their text. Cache files stay private.
Install RapidOCR into tmp/review-runtime before use. No runtime downloads.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import hashlib
import json
from pathlib import Path
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tmp/review-runtime'))
ENGINE = None


def read_page(task):
    import numpy as np
    import pymupdf as fitz
    from rapidocr_onnxruntime import RapidOCR
    import rapidocr_onnxruntime.utils as runtime
    global ENGINE
    file, sheet, page, book, source_hash, out, scale, english = task
    cache = Path(out) / f'{page:03}.json'
    if cache.exists():
        previous = json.loads(cache.read_text(encoding='utf8'))
        if previous.get('sourceHash') == source_hash and previous.get('scale') == scale:
            return page, 'cached'
    if ENGINE is None:
        original_session = runtime.InferenceSession
        def bounded_session(*args, **kwargs):
            kwargs['sess_options'].intra_op_num_threads = 1
            kwargs['sess_options'].inter_op_num_threads = 1
            return original_session(*args, **kwargs)
        runtime.InferenceSession = bounded_session
        ENGINE = RapidOCR(rec_model_path=str(ROOT / 'tmp/review-runtime/en_PP-OCRv3_rec_infer.onnx'), rec_batch_num=16) if english else RapidOCR()
    with fitz.open(file) as document:
        pixmap = document[sheet].get_pixmap(matrix=fitz.Matrix(scale, scale))
        pixels = np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(pixmap.height, pixmap.width, 3)
        result, elapsed = ENGINE(pixels)
    lines = [dict(box=[[round(x / scale, 2), round(y / scale, 2)] for x, y in box],
                  text=text, confidence=float(confidence)) for box, text, confidence in result or []]
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(dict(book=book, page=page, sourceHash=source_hash, scale=scale,
                                    engine='RapidOCR 1.2.3 / ONNX CPU / ' + ('English' if english else 'multilingual'), lines=lines), ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    return page, 'read'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--book', default='PHB-2014')
    parser.add_argument('--pages', default='11-311')
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--scale', type=float, default=2.5)
    parser.add_argument('--english', action='store_true')
    args = parser.parse_args()
    registry = ROOT / 'sourcebooks/registry.local.json'
    config = json.loads(registry.read_text(encoding='utf8'))[args.book]
    file = (registry.parent / config['file']).resolve()
    source_hash = hashlib.sha256(file.read_bytes()).hexdigest()
    pages = set()
    for span in args.pages.split(','):
        limits = list(map(int, span.split('-')))
        pages.update(range(limits[0], limits[-1] + 1))
    tasks = []
    out = ROOT / 'private/reference/source-review/ocr' / (args.book + ('-english' if args.english else ''))
    for page in sorted(pages):
        maps = [r['pdfStart'] + page - r['printedStart'] - 1 for r in config['pageMap']
                if r['printedStart'] <= page <= r['printedEnd']]
        if len(maps) != 1:
            raise ValueError(f'Ambiguous mapping: {args.book} p.{page}')
        tasks.append((str(file), maps[0], page, args.book, source_hash, str(out), args.scale, args.english))
    if args.book == 'PHB-2014':
        priority = set(range(64, 70)) | set(range(94, 99)) | set(range(143, 158)) | set(range(163, 180)) | set(range(189, 206)) | set(range(211, 290))
        tasks.sort(key=lambda task: (task[2] not in priority, task[2]))
    start = time.monotonic()
    count = 0
    with ProcessPoolExecutor(max_workers=args.workers) as executor:
        for future in as_completed([executor.submit(read_page, task) for task in tasks]):
            page, status = future.result()
            count += 1
            if count % 10 == 0 or count == len(tasks):
                print(f'{args.book}: {count}/{len(tasks)} pages; p.{page} {status}; {time.monotonic() - start:.0f}s', flush=True)


if __name__ == '__main__':
    main()
