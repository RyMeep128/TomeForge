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

test('source-page insertions fail before publication and preserve the last valid PDF', { timeout: 60000 }, async () => {
  const outDir = await mkdtemp(path.join(ROOT, 'tmp/pdfs', 'generated-only-'));
  try {
    const input = path.join(outDir, 'book.brew');
    await writeFile(input, '<Spell id="guidance-srd51-2014" />');
    const result = await build(input, { outDir });
    assert.equal(result.manifest.official.length, 0);
    const previous = sha256(await readFile(path.join(outDir, 'book.pdf')));
    await writeFile(input, '<OfficialPDF source="PHB-2014" pages="94-98" />');
    await writeFile(input.replace('.brew', '.book.json'), JSON.stringify({ allowOriginalPDF: true }));
    await assert.rejects(build(input, { outDir }), /book.brew:1: original PDF insertions are disabled/);
    assert.equal(sha256(await readFile(path.join(outDir, 'book.pdf'))), previous);
    await writeFile(input, '<Include file="child.brew" />');
    await writeFile(path.join(outDir, 'child.brew'), '# Nested\n<OfficialPDF source="OTHER" pages="1" />');
    await assert.rejects(build(input, { outDir }), /child.brew:2: original PDF insertions are disabled/);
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
    const library = await loadContent(ROOT, [path.join(ROOT, 'private/content')]);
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
