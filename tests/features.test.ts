import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { ROOT, loadContent, readJson, readText } from '../compiler/files.js';
import { isSpell, isCreature } from '../compiler/model.js';
import { selectCreatures, selectSpells, fraction, type Relations } from '../compiler/filters.js';
import { compileFile, compile, renderCreature } from '../compiler/compile.js';
import { mapPrinted, parsePages } from '../compiler/sourcebooks.js';
import { auditBook } from '../compiler/audit.js';

const library = await loadContent();
const relations = await readJson<Relations>(path.join(ROOT, 'data/research/druid-relations.json'));
const spellTemplate = await readText(path.join(ROOT, 'templates/spell.md'));

test('imports the full publishable SRD and joins complete creature traits/actions/attacks', async () => {
  assert.equal([...library.values()].filter(isSpell).length, 319);
  assert.equal([...library.values()].filter(isCreature).length, 322);
  assert(!library.has('elf-drow-srd51-2014'));
  const bear = library.get('brown-bear-srd51-2014')!;
  assert(isCreature(bear));
  assert.equal(bear.cr, 1); assert.equal(bear.speed.climb, 30);
  assert(bear.traits.some(t => t.name === 'Keen Smell'));
  assert(bear.actions.some(a => a.name === 'Bite' && a.description.includes('piercing damage') && a.attacks.length));
  const aboleth = library.get('aboleth-srd51-2014')!; assert(isCreature(aboleth));
  const rendered = renderCreature(aboleth, await readText(path.join(ROOT, 'templates/creature.md')));
  assert.match(rendered, /Legendary Actions/); assert.match(rendered, /Costs 2 Actions/);
  assert(rendered.includes(aboleth.legendaryDescription));
  for (const action of aboleth.actions) assert(rendered.includes(action.description));
});

test('class filters distinguish base access, circle grants, optional spells, and research gaps', () => {
  const base = selectSpells(library.values(), { class: 'Druid' }, relations);
  assert(!base.some(s => s.name === 'Acid Arrow')); // Land: Swamp grant, not base access.
  const expanded = selectSpells(library.values(), { class: 'Druid', includeSubclasses: 'true', groupBy: 'level' }, relations);
  assert(expanded.some(s => s.name === 'Acid Arrow'));
  assert(expanded.every((s, i) => !i || s.level >= expanded[i - 1]!.level));
  const optional = selectSpells(library.values(), { class: 'Druid', includeOptional: 'true' }, relations);
  assert(optional.some(s => s.name === 'Augury'));
  assert.throws(() => selectSpells(library.values(), { class: 'Wizard', includeSubclasses: 'true' }, relations), /research unavailable/);
  assert.throws(() => selectSpells(library.values(), { level: '12' }, relations), /level must be/);
  assert.equal(selectSpells(library.values(), { class: 'Druid', level: '0', ritual: 'true' }, relations).length, 0);
});

test('creature filters handle fractional CR, swimming/flying limits, swarms, and summoning rules', () => {
  assert.equal(fraction('1/8'), 0.125); assert.throws(() => fraction('1/0'), /invalid CR/);
  const low = selectCreatures(library.values(), { wildShapeLevel: '2', groupBy: 'CR' }, relations);
  assert(low.length > 10 && low.every(c => c.cr <= 0.25 && !c.speed.fly && !c.speed.swim && !c.swarm));
  const moon = selectCreatures(library.values(), { wildShapeLevel: '6', circle: 'Moon' }, relations);
  assert(moon.some(c => c.name === 'Polar Bear')); assert(moon.every(c => c.cr <= 2 && !c.speed.fly));
  const summons = selectCreatures(library.values(), { summonableBy: 'giant-insect' }, relations);
  assert.deepEqual(new Set(summons.map(c => c.name)), new Set(['Giant Centipede', 'Giant Spider', 'Giant Wasp', 'Giant Scorpion']));
  assert.throws(() => selectCreatures(library.values(), { summonableBy: 'unknown-spell' }, relations), /research unavailable/);
});

test('creature references deduplicate across filtered selections and keep source locations', () => {
  const result = compile('<Creature id="brown-bear-srd51-2014" />\n<Bestiary type="Beast" maxCR="1" />', 'test.brew', library, spellTemplate);
  assert.equal((result.markdown.match(/### Brown Bear/g) ?? []).length, 1);
  assert.match(result.markdown, /Brown Bear — see/);
  assert(result.references.some(r => r.id === 'brown-bear-srd51-2014' && r.repeated));
});

test('recursive includes resolve relative paths, retain child diagnostics, and reject cycles/escapes', async () => {
  await mkdir(path.join(ROOT, 'tmp'), { recursive: true });
  const dir = await mkdtemp(path.join(ROOT, 'tmp', 'include-test-'));
  try {
    await mkdir(path.join(dir, 'parts'));
    await writeFile(path.join(dir, 'main.brew'), '<Include file="parts/a.md" />');
    await writeFile(path.join(dir, 'parts/a.md'), '# Included\n<Include file="b.md" />');
    await writeFile(path.join(dir, 'parts/b.md'), '<Spell id="guidance-srd51-2014" />');
    const result = await compileFile(path.join(dir, 'main.brew'));
    assert.equal(result.includes.length, 2); assert(result.references[0]!.file.endsWith('parts/b.md'));
    await writeFile(path.join(dir, 'parts/b.md'), '<Spell id="missing" />');
    await assert.rejects(compileFile(path.join(dir, 'main.brew')), /parts\/b.md:1: unresolved/);
    await writeFile(path.join(dir, 'parts/b.md'), '<Include file="../main.brew" />');
    await assert.rejects(compileFile(path.join(dir, 'main.brew')), /include cycle:[\s\S]*main.brew/);
    await writeFile(path.join(dir, 'main.brew'), '<Include file="../../README.md" />');
    await assert.rejects(compileFile(path.join(dir, 'main.brew')), /outside configured content roots/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('printed PDF mapping is explicit and rejects ambiguous or malformed ranges', () => {
  const book = { file: 'x.pdf', edition: '2014' as const, pageMap: [{ printedStart: 1, printedEnd: 20, pdfStart: 3 }] };
  assert.equal(mapPrinted(book, 10), 12); assert.deepEqual(parsePages('1-3,7'), [1, 2, 3, 7]);
  assert.throws(() => mapPrinted(book, 21), /no.*mapping/);
  assert.throws(() => parsePages('4-2'), /invalid/); assert.throws(() => parsePages('1,,2'), /invalid/);
  assert.throws(() => mapPrinted({ ...book, pageMap: [...book.pageMap, ...book.pageMap] }, 2), /ambiguous/);
});

test('independent guide audit distinguishes inclusion, availability, missing content, and unfinished research', { timeout: 60000 }, async () => {
  const result = await auditBook('druid');
  assert.equal(result.report.summary.expected, 207);
  assert(result.report.summary.missing > 0 && result.report.summary.unverified > 0);
  assert(result.incomplete);
  assert.equal(result.report.sourceReview.excludedCreatureIds.length, 3);
  const guidance = result.report.coverage.find(e => e.name === 'Guidance')!;
  assert(guidance.availableStructured && guidance.includedStructured);
  const crane = result.report.coverage.find(e => e.name === 'Giant Crane')!;
  assert(crane.unverified && crane.source.page === undefined);
  assert.match(result.markdown, /do not establish exhaustive/);
});
