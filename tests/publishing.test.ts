import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { PDFDocument, StandardFonts, PDFName, PDFArray, PDFDict, degrees, rgb } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { build, compileFile } from '../compiler/publish.js';
import { ROOT, loadContent, readText, sha256 } from '../compiler/files.js';
import { isCreature, isSpell } from '../compiler/model.js';
import { resolveOfficial } from '../compiler/sourcebooks.js';

const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
await mkdir(path.join(ROOT, 'tmp/pdfs'), { recursive: true });
async function extract(file: string) {
  const task = getDocument({ data: new Uint8Array(await readFile(file)), useSystemFonts: false,
    standardFontDataUrl: path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts').replaceAll('\\', '/') + '/' });
  const doc = await task.promise;
  const pages: string[] = [], items: { str: string; height: number; transform: number[] }[][] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i); assert.deepEqual(page.view, [0, 0, 612, 792]);
      const text = await page.getTextContent();
      const row = text.items.filter(i => 'str' in i) as { str: string; height: number; transform: number[] }[];
      pages.push(row.map(i => i.str).join(' ')); items.push(row);
    }
    return { pages, items };
  } finally { await task.destroy(); }
}
test('offline publishing preserves all five spells, real 10pt scale, and one separate credits page', { timeout: 60000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'sample-test-'));
  try {
    const input = path.join(ROOT, 'handbooks/five-spells.brew');
    const first = await build(input, { outDir });
    assert.equal(first.manifest.externalNetwork, 'blocked'); assert.equal(first.manifest.layout.pages, 2);
    const imageHash = sha256(await readFile(path.join(outDir, 'five-spells.png')));
    const content = await extract(path.join(outDir, 'five-spells.pdf'));
    const library = await loadContent();
    for (const ref of first.manifest.references) {
      const spell = library.get(ref.id)!; assert(isSpell(spell));
      assert(normalize(content.pages[0]!).includes(normalize(spell.description)));
      if (spell.higherLevel) assert(normalize(content.pages[0]!).includes(normalize(spell.higherLevel)));
    }
    const credit = normalize(await readText(path.join(ROOT, 'templates/attribution.txt')));
    assert(!normalize(content.pages[0]!).includes(credit)); assert(normalize(content.pages[1]!).includes(credit));
    const body = content.items[0]!.find(i => i.str.startsWith('Whispering to'));
    assert(body && Math.abs(body.height - 10) < 0.2);
    assert(content.items.every((row, i) => row.filter(item => item.str.trim()).every(item => item.transform[4]! >= (i % 2 ? 46 : 54))));
    const second = await build(input, { outDir });
    assert.deepEqual(second.manifest.pageMap, first.manifest.pageMap);
    assert.deepEqual(second.manifest.layout, first.manifest.layout);
    assert.equal(sha256(await readFile(path.join(outDir, 'five-spells.png'))), imageHash);
  } finally { await rm(outDir, { recursive: true, force: true }); }
});

test('illustrated cover stays one page, loads project artwork offline, and preserves following page numbers', { timeout: 60000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'cover-test-'));
  try {
    const input = path.join(outDir, 'cover.brew');
    const cover = path.relative(outDir, path.join(ROOT, 'guides/druid/cover.md')).replaceAll('\\', '/');
    await writeFile(input, `<Include file="${cover}" />\n\\page\n# After the Cover\n<Spell id="guidance-srd51-2014" />`);
    const result = await build(input, { outDir });
    assert.equal(result.manifest.layout.pages, 3);
    assert.equal(result.manifest.externalNetwork, 'blocked');
    assert.equal(result.manifest.inputHashes['assets/covers/druid-woodland.png'], sha256(await readFile(path.join(ROOT, 'assets/covers/druid-woodland.png'))));
    const content = await extract(path.join(outDir, 'cover.pdf'));
    assert.match(content.pages[0]!, /DRUID/); assert.match(normalize(content.pages[0]!), /handbook/);
    assert(!content.pages[0]!.includes('After the Cover'));
    assert.match(content.pages[1]!, /After the Cover/); assert.match(content.pages[1]!, /Guidance/);
    assert.equal(result.manifest.layout.spells[0]!.page, 2);
    const html = await readText(path.join(outDir, 'cover.html'));
    assert.match(html, /cover-page/); assert.match(html, /\.\.\/.*assets\/covers\/druid-woodland\.png/);
  } finally { await rm(outDir, { recursive: true, force: true }); }
});

test('pagination uses full-width fallback, continued stat blocks, and table headers without losing content', { timeout: 60000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'flow-test-'));
  try {
    const input = path.join(outDir, 'flow.brew');
    const paragraphs = Array.from({ length: 45 }, (_, i) => `**Action ${i}.** ${('A measured action description with complete rules text. ').repeat(5)}`).join('\n\n');
    const rows = Array.from({ length: 70 }, (_, i) => `| Reference-${i} | Detail-${i} |`).join('\n');
    await writeFile(input, `<TableOfContents />\n# A Long Creature\n<div class="creature" data-content-id="test-creature" data-kind="creature" id="test-entry">\n\n### Test Creature\n\n${paragraphs}\n\n</div>\n# A Long Table\n\n| Reference | Detail |\n|---|---|\n${rows}\n<Index type="creatures" />`);
    const result = await build(input, { outDir });
    assert(result.manifest.pageMap.pages.some(p => p.wide));
    const data = await extract(path.join(outDir, 'flow.pdf'));
    assert(data.pages.join(' ').includes('continued'));
    const normalized = normalize(data.pages.join(' '));
    for (let i = 0; i < 45; i++) assert(normalized.includes(normalize(`Action ${i}.`)), `lost action ${i}`);
    for (let i = 0; i < 70; i++) assert(normalized.includes(normalize(`Reference-${i}`)), `lost table row ${i}`);
    const tablePages = data.pages.filter(p => /Reference-\d/.test(p)).length;
    assert.equal((normalized.match(/referencedetail/g) ?? []).length, tablePages, 'repeat one header per table page');
    assert(result.manifest.pageMap.entries['test-creature']!.pages.length > 1);
    for (const h of result.manifest.pageMap.headings) assert(h.page >= 1 && h.page <= data.pages.length);
  } finally { await rm(outDir, { recursive: true, force: true }); }
});

test('official PDF assembly maximizes originals, blends edges, and preserves numbering/navigation', { timeout: 60000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'assembly-test-'));
  try {
    const source = await PDFDocument.create(); const font = await source.embedFont(StandardFonts.Helvetica);
    source.addPage([400, 600]).drawText('WRONG COVER PAGE', { x: 40, y: 500, font, size: 14 });
    const portrait = source.addPage([400, 600]);
    portrait.drawRectangle({ x: 0, y: 0, width: 400, height: 600, color: rgb(0.9, 0.1, 0.1) });
    portrait.drawText('PRINTED BOOK PAGE TEN', { x: 40, y: 500, font, size: 14 });
    portrait.drawText('10', { x: 20, y: 8, font, size: 9 });
    const landscape = source.addPage([800, 600]);
    landscape.drawRectangle({ x: 0, y: 0, width: 800, height: 600, color: rgb(0.1, 0.2, 0.9) });
    landscape.drawText('PRINTED BOOK PAGE ELEVEN', { x: 40, y: 500, font, size: 14 });
    const rotated = source.addPage([600, 800]); rotated.setCropBox(20, 40, 400, 600); rotated.setRotation(degrees(90));
    rotated.drawText('PRINTED BOOK PAGE TWELVE', { x: 60, y: 550, font, size: 14 });
    await writeFile(path.join(outDir, 'original.pdf'), await source.save());
    const registryFile = path.join(outDir, 'registry.json');
    const sourceConfig = { file: 'original.pdf', edition: '2014', paperColor: '#dbc9a7', folioBottom: 36, pageMap: [{ printedStart: 10, printedEnd: 12, pdfStart: 2 }] };
    const centerConfig = { ...sourceConfig, folioBottom: 16, folioAlignment: 'center' };
    const registry = (testConfig: object) => JSON.stringify({ TEST: testConfig, CENTER: centerConfig });
    await writeFile(registryFile, registry(sourceConfig));
    const input = path.join(outDir, 'assembled.brew');
    await writeFile(input.replace('.brew', '.book.json'), JSON.stringify({ sourceRegistry: path.relative(ROOT, path.join(outDir, 'registry.json')) }));
    await writeFile(input, '<TableOfContents />\n# Original Chapter\n<OfficialPDF source="TEST" pages="10-11" />\n<OfficialPDF source="CENTER" pages="12" />\n# A Spell\n<Spell id="guidance-srd51-2014" />\n<Index type="spells" />');
    const result = await build(input, { outDir });
    const final = path.join(outDir, 'assembled.pdf'); const data = await extract(final);
    const official = result.manifest.pageMap.pages.filter(p => p.kind === 'official'); assert.equal(official.length, 3);
    assert.equal(result.manifest.official[0]!.paperColor, '#DBC9A7');
    assert.equal(result.manifest.official[0]!.folioBottom, 36);
    assert(data.pages[official[0]!.number - 1]!.includes('PRINTED BOOK PAGE TEN'));
    assert(data.pages[official[1]!.number - 1]!.includes('PRINTED BOOK PAGE ELEVEN'));
    assert(data.pages[official[2]!.number - 1]!.includes('PRINTED BOOK PAGE TWELVE'));
    assert(!data.pages.join(' ').includes('WRONG COVER PAGE'));
    for (const [index, p] of official.entries()) {
      const items = data.items[p.number - 1]!;
      const badge = items.find(i => i.str === `Tomeforge ${p.number}`)!;
      assert(badge, 'missing physical Tomeforge folio');
      assert.equal(badge.height, 8); assert.equal(badge.transform[5], index === 2 ? 19 : 39);
      if (index === 2) assert(Math.abs(badge.transform[4]! + font.widthOfTextAtSize(badge.str, 8) / 2 - 306) < 0.01, 'centered folio must be centered on the sheet');
      else assert(p.number % 2 ? badge.transform[4]! > 500 : badge.transform[4] === 16, 'outer folio must follow handbook parity');
    }
    const enlarged = data.items[official[0]!.number - 1]!.find(i => i.str === 'PRINTED BOOK PAGE TEN')!;
    assert(Math.abs(enlarged.height - 14 * 1.32) < 0.01, 'portrait must fill Letter height without footer/binder shrink');
    assert(Math.abs(enlarged.transform[4]! - 94.8) < 0.01);
    const wide = data.items[official[1]!.number - 1]!.find(i => i.str === 'PRINTED BOOK PAGE ELEVEN')!;
    assert(Math.abs(wide.height - 14 * 0.765) < 0.01, 'landscape must fit proportionally to full Letter width');
    assert(Math.abs(wide.transform[4]! - 30.6) < 0.01);
    const rotatedText = data.items[official[2]!.number - 1]!.find(i => i.str === 'PRINTED BOOK PAGE TWELVE')!;
    assert(Math.abs(rotatedText.height - 14 * 1.02) < 0.01, 'CropBox and rotation must determine the fit');
    assert(data.items[official[0]!.number - 1]!.some(i => i.str === '10'), 'keep the source printed folio');

    // Raster probes verify the actual PDF background and full-height artwork,
    // independently of the geometry calculations and source manifest.
    const rasterTask = getDocument({ data: new Uint8Array(await readFile(final)),
      standardFontDataUrl: path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts').replaceAll('\\', '/') + '/' });
    const rasterDoc = await rasterTask.promise;
    const factory = rasterDoc.canvasFactory as { create(w: number, h: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }; destroy(c: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }): void };
    try {
      for (let i = 0; i < 2; i++) {
        const page = await rasterDoc.getPage(official[i]!.number), canvas = factory.create(612, 792);
        try {
          await page.render({ canvas: canvas.canvas, viewport: page.getViewport({ scale: 1 }) }).promise;
          const pixel = (x: number, y: number) => Array.from(canvas.context.getImageData(x, y, 1, 1).data).slice(0, 3);
          const close = (actual: number[], expected: number[]) => assert(actual.every((v, channel) => Math.abs(v - expected[channel]!) <= 2), `pixel ${actual} differs from ${expected}`);
          close(pixel(5, 5), [219, 201, 167]);
          if (!i) close(pixel(306, 790), [230, 26, 26]);
          else close(pixel(2, 396), [26, 51, 230]);
        } finally { factory.destroy(canvas); }
      }
    } finally { await rasterTask.destroy(); }
    const pdf = await PDFDocument.load(await readFile(final)); assert(pdf.catalog.has(PDFName.of('Outlines')));
    const pageRefs = new Set(pdf.getPages().map(p => p.ref.toString()));
    for (const page of pdf.getPages()) for (const ref of page.node.Annots()?.asArray() ?? []) {
      const a = pdf.context.lookup(ref); if (!(a instanceof PDFDict)) continue;
      const action = a.lookup(PDFName.of('A'));
      const d = a.lookup(PDFName.of('Dest')) ?? (action instanceof PDFDict ? action.lookup(PDFName.of('D')) : undefined);
      if (d instanceof PDFArray) assert(pageRefs.has(d.get(0).toString()), 'dangling PDF destination');
    }
    const compiled = await compileFile(input);
    const { paperColor: _color, folioBottom: _offset, ...withoutColor } = sourceConfig;
    await writeFile(registryFile, registry(withoutColor));
    assert.equal((await resolveOfficial(compiled, registryFile)).requests[0]!.paperColor, '#EEE5CE');
    assert.equal((await resolveOfficial(compiled, registryFile)).requests[0]!.folioBottom, 24);
    assert.equal((await resolveOfficial(compiled, registryFile)).requests[0]!.folioAlignment, 'outer');
    const validHash = sha256(await readFile(final));
    for (const invalid of ['white', '#fff', '#12345Z', 42, null]) {
      await writeFile(registryFile, registry({ ...sourceConfig, paperColor: invalid }));
      await assert.rejects(build(input, { outDir }), /paperColor must be a #RRGGBB/);
    }
    assert.equal(sha256(await readFile(final)), validHash, 'invalid colors must not replace a valid output');
    for (const invalid of [-1, 779, '36', null]) {
      await writeFile(registryFile, registry({ ...sourceConfig, folioBottom: invalid }));
      await assert.rejects(build(input, { outDir }), /folioBottom must be a number/);
    }
    await writeFile(registryFile, registry({ ...sourceConfig, folioAlignment: 'left' }));
    await assert.rejects(build(input, { outDir }), /folioAlignment must be outer or center/);
    await writeFile(registryFile, registry(sourceConfig));
    await writeFile(input, '<OfficialPDF source="TEST" pages="99" />');
    await assert.rejects(build(input, { outDir }), /no.*mapping/);
    await writeFile(input, '<OfficialPDF source="MISSING" pages="1" />');
    await assert.rejects(build(input, { outDir }), /source is not configured/);
  } finally { await rm(outDir, { recursive: true, force: true }); }
});

test('unplaceable content and missing/external assets fail without replacing a valid PDF', { timeout: 60000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'failure-test-'));
  const input = path.join(outDir, 'failure.brew');
  try {
    await writeFile(input, '<Spell id="guidance-srd51-2014" />'); await build(input, { outDir });
    const previous = sha256(await readFile(path.join(outDir, 'failure.pdf')));
    await writeFile(input, '# Test\n\n' + 'An indivisible and excessive paragraph. '.repeat(1000));
    await assert.rejects(build(input, { outDir }), /Unplaceable/);
    assert.equal(sha256(await readFile(path.join(outDir, 'failure.pdf'))), previous);
    await writeFile(input, '# Test\n![missing](absent.png)');
    await assert.rejects(build(input, { outDir }), /missing asset|failed request|source image cannot be decoded/i);
    await writeFile(input, '# Test\n![remote](https://example.com/remote.png)');
    await assert.rejects(build(input, { outDir }), /external request|source image cannot be decoded/i);
  } finally { await rm(outDir, { recursive: true, force: true }); }
});

test('Druid book preserves every selected spell description and creature action in the final PDF', { timeout: 180000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'druid-test-'));
  try {
    const result = await build(path.join(ROOT, 'handbooks/druid.brew'), { outDir });
    const content = await extract(path.join(outDir, 'druid.pdf'));
    // Ignore repeated running folios/continued titles while checking paragraph text.
    const text = normalize(content.pages.join(' '));
    const library = await loadContent();
    for (const id of new Set(result.manifest.references.map(r => r.id))) {
      const record = library.get(id)!;
      if (isSpell(record)) {
        for (const paragraph of [record.description, record.higherLevel].filter(Boolean)) {
          // Lists/table headers may be repeated on continuations, so check each line.
          for (const line of paragraph.split('\n').filter(s => s.trim())) assert(text.includes(normalize(line)), `lost spell text: ${record.name}`);
        }
      } else if (isCreature(record)) for (const action of [...record.traits, ...record.actions]) {
        for (const line of action.description.split('\n').filter(s => s.trim())) assert(text.includes(normalize(line)), `lost creature text: ${record.name} / ${action.name}`);
      }
    }
    assert.equal((normalize(content.pages.join(' ')).match(/thisworkincludesmaterialtaken/g) ?? []).length, 1);
    assert(result.manifest.pageMap.headings.some(h => h.title === 'Spell Index'));
    assert(result.manifest.pageMap.headings.some(h => h.title === 'Creature Index'));
  } finally { await rm(outDir, { recursive: true, force: true }); }
});

test('CLI usage errors exit nonzero', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'compiler/cli.ts', 'build'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /Usage:/);
});
