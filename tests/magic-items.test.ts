import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ROOT, loadContent, readText } from '../compiler/files.js';
import { compile, compileFile } from '../compiler/compile.js';
import { validateContent, isMagicItem, type MagicItem } from '../compiler/model.js';
import { selectMagicItems, magicItemGroup } from '../compiler/magic-items.js';

const publicLibrary = await loadContent();
const srd = [...publicLibrary.values()].filter(isMagicItem);
const template = await readText(path.join(ROOT, 'templates/spell.md'));

test('complete SRD inventory includes the three families missing from the pinned provider', () => {
  assert.equal(srd.length, 240);
  for (const name of ['Ammunition, +1, +2, or +3', 'Armor, +1, +2, or +3', 'Shield, +1, +2, or +3', 'Orb of Dragonkind', 'Wings of Flying']) {
    const item = srd.find(r => r.name === name); assert(item, name);
    assert(item.source.page && item.body.length > 50);
  }
  assert(!srd.some(r => r.name === 'Cloak of Invisibility')); // Added to later SRD; excluded from 5.1.
  assert(srd.every(r => r.edition === '2014' && r.srd51Status === 'SRD/SKIP'));
});

test('sort/group modes use rarity order and alphabetical names rather than lexical rarity', () => {
  const base = srd[0]!;
  const rows: MagicItem[] = ['legendary', 'common', 'rare', 'uncommon', 'artifact', 'very rare', 'varies'].flatMap((rarity, i) =>
    ['Zeta', 'Alpha'].map(name => ({ ...base, id: `test-${i}-${name.toLowerCase()}`, name, rarity })));
  const selected = selectMagicItems(rows, { groupBy: 'rarity', sortBy: 'name' });
  assert.deepEqual(selected.filter((_, i) => i % 2 === 0).map(r => r.rarity), ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies']);
  for (let i = 0; i < selected.length; i += 2) assert.deepEqual(selected.slice(i, i + 2).map(r => r.name), ['Alpha', 'Zeta']);
  assert.equal(new Set(selected.map(r => r.id)).size, rows.length);
  const alpha = selectMagicItems(rows, { sortBy: 'name' });
  assert(alpha.slice(0, 7).every(r => r.name === 'Alpha'));
  assert.equal(magicItemGroup({ ...base, category: 'Armor (shield)' }, 'category'), 'Armor');
  assert.throws(() => selectMagicItems(rows, { sortBy: 'price' }), /sortBy/);
  assert.throws(() => selectMagicItems(rows, { groupBy: 'price' }), /groupBy/);
  assert.throws(() => selectMagicItems(rows, { attunement: 'yes' }), /attunement/);
  assert.throws(() => selectMagicItems(rows, { edition: '2024' }), /2014/);
});

test('filters select rarity families and category headers without duplicating variants', () => {
  const shield = srd.find(r => r.name === 'Shield, +1, +2, or +3')!;
  assert(selectMagicItems([shield], { rarity: 'rare', category: 'Armor' }).includes(shield));
  assert.equal(selectMagicItems([shield], { attunement: 'true' }).length, 0);
  assert.equal(selectMagicItems([shield], { source: 'SRD 5.1', attunement: 'false' }).length, 1);
  assert(selectMagicItems(srd, { rarity: 'rare' }).some(r => r.name === 'Potion of Healing'));
  assert(selectMagicItems(srd, { rarity: 'legendary' }).some(r => r.name === 'Spell Scroll'));
  assert(!selectMagicItems(srd, { rarity: 'common' }).some(r => r.name === 'Figurine of Wondrous Power'));
  assert.throws(() => validateContent({ ...shield, body: '' }, 'test'), /body/);
  assert.throws(() => validateContent({ ...shield, edition: '2024' }, 'test'), /edition/);
  assert.throws(() => validateContent({ ...shield, attunement: {} }, 'test'), /attunement/);
});

test('official SRD corrections preserve current scroll rules and dependent creature statistics', () => {
  const scroll = srd.find(r => r.name === 'Spell Scroll')!;
  assert.match(scroll.body, /requires the spell's normal casting time/);
  assert.match(scroll.body, /If the casting is interrupted, the scroll is not lost/);
  assert.match(scroll.body, /copied from a spell scroll, the copier/);
  const bag = srd.find(r => r.name === 'Bag of Tricks')!;
  assert.match(bag.body, /vanishes at the next dawn or when it is reduced to 0 hit points/);
  const deck = srd.find(r => r.name === 'Deck of Many Things')!;
  assert.match(deck.body, /#### Avatar of Death/);
  assert.match(deck.body, /Reaping Scythe/);
  const wand = srd.find(r => r.name === 'Wand of Wonder')!;
  assert.match(wand.body, /\| 06-10 \| You cast faerie fire/);
  assert.match(wand.body, /\| 16-20 \|/);
  assert.match(srd.find(r => r.name === 'Adamantine Armor')!.category, /but not hide/);
});

test('items, rules, forward references, indexes, and repeated selections retain content identity', () => {
  const id = srd[0]!.id;
  const result = compile(`<ContentRef id="${id}" />\n<MagicItem id="${id}" />\n<MagicItem id="${id}" />\n<Rules id="using-magic-items-srd51-2014" />\n<Index type="magic-items" />`, 'test.brew', publicLibrary, template);
  assert.equal(result.references.filter(r => r.type === 'magic-item').length, 2);
  assert.equal(result.references[1]!.repeated, true);
  assert.equal((result.markdown.match(/class="magic-item"/g) ?? []).length, 1);
  assert(result.nodes.some(n => n.kind === 'index' && n.type === 'magic-items'));
  assert(result.markdown.includes('data-kind="rules"'));
  assert.throws(() => compile(`<ContentRef id="${id}" />`, 'test', publicLibrary, template), /no full entry/);
  assert.throws(() => compile(`<Spell id="${id}" />`, 'test', publicLibrary, template), /not a spell/);
});

test('private transcriptions retain all teeth rows, spellwrought DCs, and Mighty Servant abilities', async t => {
  const library = await loadContent(ROOT, ['private/content/magic-items', 'private/content/magic-item-rules'].map(p => path.join(ROOT,p)));
  const teeth = [...library.values()].find(r => r.name === 'Teeth of Dahlver-Nar');
  if (!teeth) { t.skip('Private PDFs have not been transcribed in this checkout'); return; }
  assert(isMagicItem(teeth));
  for (let row = 1; row <= 20; row++) assert(teeth.body.includes(`| ${row} |`), `Missing tooth ${row}`);
  const servant = [...library.values()].find(r => r.name === 'Mighty Servant of Leuk-o')!;
  assert(isMagicItem(servant));
  assert(servant.body.includes('| 30 (+10) | 14 (+2) | 20 (+5) | 1 (-5) | 14 (+2) | 10 (+0) |'));
  assert.match(servant.body, /DC 20\s+Wisdom saving throw/);
  assert(servant.body.includes('Crushing Leap'));
  assert(servant.body.includes('Huge construct'));
  const crafting = library.get('crafting-magic-items-xgte-2014');
  if (crafting?.kind === 'rules') {
    assert(crafting.body.includes('| Common | 1 | 50 gp |'));
    assert(crafting.body.includes('| Very rare | 25 | 20,000 gp |'));
    assert(crafting.body.includes('| Legendary | 50 | 100,000 gp |'));
  }
});

test('structured-only books reject original page insertions', async () => {
  assert.throws(() => compile('<OfficialPDF source="PHB-2014" pages="94-98" />', 'test.brew', publicLibrary, template), /original PDF insertions are disabled/);
});
