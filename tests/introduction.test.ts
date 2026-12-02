import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { compile, compileFile } from '../compiler/compile.js';
import { build } from '../compiler/publish.js';
import { ROOT, loadContent, readText, sha256 } from '../compiler/files.js';
import { selectCreatures, type Relations } from '../compiler/filters.js';
import { isCreature } from '../compiler/model.js';

const library = await loadContent();
const template = await readText(path.join(ROOT, 'templates/spell.md'));

test('inline content references support forward targets without inserting or deduplicating entries', () => {
  const result = compile('Try <ContentRef id="wolf-srd51-2014" /> here.\n\n<Creature id="wolf-srd51-2014" />\n<Creature id="wolf-srd51-2014" />', 'forward.brew', library, template);
  assert.match(result.markdown, /Try <a class="content-reference"[^>]+>Wolf/);
  assert.match(result.markdown, /data-page-ref="entry-wolf-srd51-2014-1"/);
  assert.equal(result.references.length, 2);
  assert.equal(result.references[0]!.repeated, false);
  assert.equal(result.references[1]!.repeated, true);
  assert.equal((result.markdown.match(/data-content-id="wolf-srd51-2014"/g) ?? []).length, 1);
  assert.throws(() => compile('<ContentRef id="missing" />', 'bad.brew', library, template), /bad.brew:1: unresolved ContentRef/);
  assert.throws(() => compile('Hello\n<ContentRef id="wolf-srd51-2014" />', 'bad.brew', library, template), /bad.brew:2: ContentRef.*no full entry/);
});

test('both Druid editions include all 34 independent topics once in the requested order', async () => {
  const intro = await compileFile(path.join(ROOT, 'handbooks/druid-introduction.brew'));
  const topics = intro.includes.filter(p => /guides[\\/]2014[\\/].*\.md$/.test(p));
  assert.equal(topics.length, 34);
  assert.equal(new Set(topics).size, 34);
  assert(topics[0]!.endsWith('welcome.md'));
  assert(topics[33]!.endsWith('first-session.md'));
  for (const name of ['druid', 'druid-with-sourcebooks']) {
    const book = await compileFile(path.join(ROOT, `handbooks/${name}.brew`));
    assert.deepEqual(book.includes.filter(p => topics.includes(p)), topics);
    assert(book.markdown.indexOf('# Welcome to Dungeons') < book.markdown.indexOf('# Druid Spells'));
  }
});

test('recommended Wild Shape minimum levels agree with the actual edition-aware filters', async () => {
  const guide = await readText(path.join(ROOT, 'guides/2014/classes/druid/wild-shape-selection.md'));
  const relations = JSON.parse(await readText(path.join(ROOT, 'data/research/druid-relations.json'))) as Relations;
  const rows = [...guide.matchAll(/\| \*\*[^:]+: ([^*]+)\*\* \| (\d+) \/ (\d+) \|/g)];
  assert.equal(rows.length, 12);
  for (const row of rows) {
    const creature = [...library.values()].find(r => isCreature(r) && r.name.toLowerCase() === row[1]!.toLowerCase());
    assert(creature, `unknown recommended form ${row[1]}`);
    for (const [index, circle] of [[2, ''], [3, 'Moon']] as const) {
      const minimum = Number(row[index]);
      const eligible = (level: number) => selectCreatures(library.values(), { type: 'Beast', wildShapeLevel: String(level), ...(circle ? { circle } : {}) }, relations).some(r => r.id === creature.id);
      assert(eligible(minimum), `${creature.name} unavailable at claimed ${circle} level ${minimum}`);
      if (minimum > 2) assert(!eligible(minimum - 1), `${creature.name} available before claimed minimum`);
    }
  }
});

test('published forward links resolve physical pages, styles are hashed, and shallow contents keep deep bookmarks', { timeout: 60000 }, async () => {
  await mkdir(path.join(ROOT, 'tmp/pdfs'), { recursive: true });
  const dir = await mkdtemp(path.join(ROOT, 'tmp/pdfs/intro-reference-'));
  try {
    const input = path.join(dir, 'linked.brew');
    await writeFile(input.replace('.brew', '.book.json'), JSON.stringify({ tocDepth: 1 }));
    await writeFile(input, '<TableOfContents />\n# Start\n\nTry <ContentRef id="guidance-srd51-2014" />.\n\n## Details\n\nSome details.\n\\page\n<Spell id="guidance-srd51-2014" />');
    const result = await build(input, { outDir: dir });
    const html = await readText(path.join(dir, 'linked.html'));
    const target = result.manifest.pageMap.entries['guidance-srd51-2014']!;
    assert(html.includes(`data-page-ref="${target.anchor}">page ${target.pages[0]}</span>`));
    assert.equal(result.manifest.inputHashes['guides/shared/styles/introduction.css'], sha256(await readFile(path.join(ROOT, 'guides/shared/styles/introduction.css'))));
    assert(result.manifest.pageMap.headings.some(h => h.title === 'Details'));
    assert(!/class="navigation-row[^>]*>[\s\S]*?<[^>]*>Details<\//.test(html.split('id="section-1"')[0]!));
    const original = sha256(await readFile(path.join(dir, 'linked.pdf')));
    await writeFile(input, '# Invalid\n\n<a href="#missing" data-page-ref="missing">page …</a>');
    await assert.rejects(build(input, { outDir: dir }), /Unresolved handbook page reference/);
    assert.equal(sha256(await readFile(path.join(dir, 'linked.pdf'))), original);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
