import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { compile, compileFile } from '../compiler/compile.js';
import { build } from '../compiler/publish.js';
import { ROOT, loadContent, readText } from '../compiler/files.js';
import { parsePages } from '../compiler/sourcebooks.js';
import { normalizeCreature } from '../scripts/import-srd.js';

test('SectionBreak is explicit, rejects attributes, and preserves code examples', async () => {
  const library = await loadContent();
  const template = await readText(path.join(ROOT, 'templates/spell.md'));
  const result = compile('<SectionBreak />\n# Heading\n\nText.\n\\page\nNext.', 'section.brew', library, template);
  assert.equal(result.nodes[0]!.kind, 'sectionBreak');
  assert(result.nodes.some(n => n.kind === 'break' && n.break === 'page'));
  assert.throws(() => compile('<SectionBreak side="left" />', 'bad.brew', library, template), /unexpected SectionBreak attribute/);
  assert(!compile('```markdown\n<SectionBreak />\n```', 'literal.brew', library, template).nodes.some(n => n.kind === 'sectionBreak'));
});

test('upstream dense zero placeholders do not print invented Elephant bonuses; legitimate zero bonuses survive', async () => {
  const raw = JSON.parse(await readText(path.join(ROOT, 'data/open5e/srd-2014/Creature.json')));
  const old = JSON.parse(await readText(path.join(ROOT, 'data/open5e/srd-2014/Monster-legacy.json')));
  const row = raw.find((r: { fields: { name: string } }) => r.fields.name === 'Elephant');
  const legacy = old.find((r: { fields: { name: string } }) => r.fields.name === 'Elephant');
  const corrected = normalizeCreature(row, [], [], [], legacy);
  assert.deepEqual(corrected.saves, {}); assert.deepEqual(corrected.skills, {});
  assert(corrected.provenance.corrections.some(c => c.includes('placeholders')));
  const sparse = structuredClone(row);
  for (const key of Object.keys(sparse.fields).filter(k => k.startsWith('saving_throw_') || k.startsWith('skill_bonus_'))) sparse.fields[key] = null;
  sparse.fields.saving_throw_strength = 0; sparse.fields.skill_bonus_perception = 0;
  const retained = normalizeCreature(sparse, [], [], [], legacy);
  assert.deepEqual(retained.saves, { Strength: 0 }); assert.deepEqual(retained.skills, { Perception: 0 });
  const uncorroborated = normalizeCreature(row, [], [], []);
  assert.equal(Object.keys(uncorroborated.saves).length, 6, 'do not silently guess without the corroborating source');
});

test('recto boundaries preserve parchment-only backs, official packets, references, and ordinary page breaks', { timeout: 60000 }, async () => {
  await mkdir(path.join(ROOT, 'tmp/pdfs'), { recursive: true });
  const dir = await mkdtemp(path.join(ROOT, 'tmp/pdfs/sections-'));
  try {
    const source = await PDFDocument.create();
    const font = await source.embedFont(StandardFonts.Helvetica);
    for (const text of ['Original one', 'Original two']) source.addPage([612, 792]).drawText(text, { x: 60, y: 700, font });
    await writeFile(path.join(dir, 'source.pdf'), await source.save());
    await writeFile(path.join(dir, 'registry.json'), JSON.stringify({ TEST: { file: 'source.pdf', edition: '2014', pageMap: [{ printedStart: 1, printedEnd: 2, pdfStart: 1 }] } }));
    const input = path.join(dir, 'sections.brew');
    await writeFile(input.replace('.brew', '.book.json'), JSON.stringify({ sourceRegistry: path.relative(ROOT, path.join(dir, 'registry.json')) }));
    await writeFile(input, '<SectionBreak />\n<SectionBreak />\n# First\n\nSee <ContentRef id="guidance-srd51-2014" />.\n<SectionBreak />\n<SectionBreak />\n# Second\n\nText.\n\\page\n# Ordinary\n\nText.\n<SectionBreak />\n# Original packet\n<OfficialPDF source="TEST" pages="1-2" />\n<SectionBreak />\n# After packet\n<Spell id="guidance-srd51-2014" />\n<SectionBreak />\n<SectionBreak />');
    const result = await build(input, { outDir: dir });
    const map = result.manifest.pageMap;
    for (const [title, expected] of [['First', 1], ['Second', 3], ['Ordinary', 4], ['Original packet', 5], ['After packet', 7]] as const) {
      assert.equal(map.headings.find(h => h.title === title)!.page, expected, title);
    }
    assert.deepEqual(map.pages.filter(p => p.kind === 'blank').map(p => p.number), [2]);
    assert.equal(map.pages.length, 8, 'trailing breaks do not add spacers before automatic credits');
    assert.equal(map.entries['guidance-srd51-2014']!.pages[0], 7);
    const pdf = getDocument({ data: new Uint8Array(await readFile(path.join(dir, 'sections.pdf'))), useSystemFonts: true });
    const doc = await pdf.promise;
    try {
      assert.equal(doc.numPages, 8);
      assert.equal((await (await doc.getPage(2)).getTextContent()).items.length, 0, 'blank back has no printed folio');
      const blankPaint = await (await doc.getPage(2)).getOperatorList();
      assert(blankPaint.fnArray.includes(OPS.paintImageXObject) || blankPaint.fnArray.includes(OPS.paintInlineImageXObject), 'divider back retains the paper texture instead of a white background');
      const text = await (await doc.getPage(5)).getTextContent();
      assert(text.items.some(i => 'str' in i && i.str.includes('Original one')));
    } finally { await pdf.destroy(); }
    const html = await readText(path.join(dir, 'sections.html'));
    assert.match(html, /data-page-ref="entry-guidance-srd51-2014-1">page 7/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('growing contents and indexes converge with front-facing boundaries', { timeout: 60000 }, async () => {
  await mkdir(path.join(ROOT, 'tmp/pdfs'), { recursive: true });
  const dir = await mkdtemp(path.join(ROOT, 'tmp/pdfs/section-navigation-'));
  try {
    const input = path.join(dir, 'navigation.brew');
    const chapters = Array.from({ length: 60 }, (_, i) => `<SectionBreak />\n# Chapter ${i + 1}\n\nText.`).join('\n');
    await writeFile(input, `<TableOfContents />\n${chapters}\n<SectionBreak />\n# Shared spell\n<Spell id="guidance-srd51-2014" />\n<SectionBreak />\n<Index type="spells" />`);
    const result = await build(input, { outDir: dir });
    const map = result.manifest.pageMap;
    assert(map.headings.find(h => h.title === 'Chapter 1')!.page > 2, 'contents expands beyond its initial placeholder');
    for (const heading of map.headings.filter(h => h.title.startsWith('Chapter ') || ['Shared spell', 'Spell Index'].includes(h.title))) assert.equal(heading.page % 2, 1, heading.title);
    for (const p of map.pages.filter(p => p.kind === 'blank')) assert.equal(p.number % 2, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Rogue keeps nine archetypes while the named companion owns all casting lessons, spells, and creatures', async () => {
  const book = await compileFile(path.join(ROOT, 'handbooks/rogue.brew'));
  assert(!book.includes.some(p => /classes[\\/]druid/.test(p)));
  for (const group of ['general', 'combat']) assert(book.includes.some(p => p.endsWith(path.join(group, 'section.brew'))));
  assert(!book.includes.some(p => /2014[\\/]magic[\\/]/.test(p)));
  assert(!book.includes.some(p => p.endsWith('spellcasting.md') || p.endsWith('spell-selection.md')));
  assert.equal(book.includes.filter(p => /classes[\\/]rogue[\\/].*\.md$/.test(p)).length, 9);
  assert.equal(book.references.length, 0, 'the core handbook must not compose full spells or creatures');
  assert(!book.nodes.some(n => n.kind === 'index'));
  assert.match(book.markdown, /Rogue: Arcane Trickster/);
  const companion = await compileFile(path.join(ROOT, 'handbooks/rogue-arcane-trickster.brew'));
  assert.equal(companion.references.filter(r => r.type === 'creature' && !r.repeated).length, 28);
  assert.equal(companion.references.filter(r => r.type === 'spell').length, 127);
  assert(companion.includes.some(p => p.endsWith(path.join('magic', 'topics.brew'))));
  assert(companion.includes.some(p => p.endsWith('spellcasting.md')));
  assert(companion.includes.some(p => p.endsWith('spell-selection.md')));
  assert(!companion.includes.some(p => p.endsWith(path.join('general', 'section.brew')) || p.endsWith(path.join('combat', 'section.brew'))));
  const metadata = JSON.parse(await readText(path.join(ROOT, 'data/research/rogue-spells.json')));
  const spells = metadata.spells as { name: string; school: string; access: string; optional?: boolean }[];
  assert.equal(spells.find(s => s.name === 'Cause Fear')!.access, 'ANY');
  assert.equal(spells.find(s => s.name === 'Shadow Blade')!.access, 'E/I');
  assert.equal(spells.find(s => s.name === 'Summon Undead')!.school, 'Necromancy');
  assert(!spells.some(s => s.name === 'Beast Bond'));
  assert(spells.some(s => s.name === 'Life Transference'));
  assert.equal(spells.filter(s => s.optional).length, 4);
  const inventory = JSON.parse(await readText(path.join(ROOT, 'manifests/rogue.json')));
  assert.equal(inventory.entries.filter((e: { kind: string }) => e.kind === 'subclass').length, 9);
  assert(!inventory.entries.some((e: { kind: string }) => ['spell', 'creature'].includes(e.kind)));
  const companionInventory = JSON.parse(await readText(path.join(ROOT, 'manifests/rogue-arcane-trickster.json')));
  assert(!companionInventory.entries.some((e: { kind: string }) => e.kind === 'subclass'));
  const ape = companionInventory.entries.find((e: { name: string }) => e.name === 'Giant Ape');
  assert.equal(ape.source.page, 323, 'retain the supplied MM print locator');
  assert.equal(ape.acceptedReprints[0].page, 373, 'use the independently checked SRD locator for the reusable alternative');
  assert(book.nodes.some(n => n.kind === 'official' && n.source === 'PHB-2014' && n.pages === '94-98'));
  assert(!book.nodes.some(n => n.kind === 'official' && ['SCAG', 'DMG-2014', 'MM-2014'].includes(n.source)));
  const packet = (source: string) => companion.nodes.filter(n => n.kind === 'official' && n.source === source).flatMap(n => n.kind === 'official' ? parsePages(n.pages) : []);
  assert(packet('PHB-2014').includes(219), 'Blade Ward continuation must be present');
  for (const page of [109, 111, 112, 113, 114]) assert(packet('TCoE').includes(page), `complete spell/spirit presentation on Tasha p. ${page}`);
  for (const page of [153, 167, 169, 171]) assert(packet('XGtE').includes(page), `Xanathar continuation on p. ${page}`);
  const coreTasha = book.nodes.filter(n => n.kind === 'official' && n.source === 'TCoE').flatMap(n => n.kind === 'official' ? parsePages(n.pages) : []);
  assert(!coreTasha.includes(75), 'optional expanded Wizard list belongs only in the companion');
  assert(packet('TCoE').includes(75));
});
