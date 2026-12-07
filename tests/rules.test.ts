import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ROOT, loadContent, readJson, readText } from '../compiler/files.js';
import { compile, compileFile } from '../compiler/compile.js';
import { assessContent, type ContentExpectation } from '../compiler/content-audit.js';
import { validateContent, isSpell, type Content, type MarkdownContent } from '../compiler/model.js';

const library = await loadContent();
const template = await readText(path.join(ROOT, 'templates/spell.md'));

test('all twelve SRD classes retain twenty complete progression rows and their features', () => {
  const classes = [...library.values()].filter(r => r.kind === 'class') as MarkdownContent[];
  assert.equal(classes.length, 12);
  for (const c of classes) {
    for (let level = 1; level <= 20; level++) {
      assert.match(c.body, new RegExp(`\\| ${level}(?:st|nd|rd|th) \\|`), `${c.name} level ${level}`);
    }
    assert.equal(c.reviewStatus, 'reviewed');
    assert(c.reviewEvidence?.checks.length, 'complete source review has hash-bound evidence');
    assert.equal(c.provenance.license, 'CC-BY-4.0');
  }
  const rogue = library.get('rogue-class-srd51-2014') as MarkdownContent;
  assert(rogue.body.includes('| 10th | +4 | 5d6 | Ability Score Improvement |'), 'wrapped cell continues across source columns');
  assert(rogue.body.includes('| 20th | +6 | 10d6 | Stroke of Luck |'));
  const druid = library.get('druid-class-srd51-2014') as MarkdownContent;
  assert(druid.body.includes('| 1st | +2 | Druidic, Spellcasting | 2 | 2 |'));
  assert(druid.body.includes('| 20th | +6 | Archdruid | 4 | 4 | 3 | 3 | 3 | 3 | 2 | 2 | 1 | 1 |'));
});

test('typed prose components and forward references preserve identity and reject wrong kinds', () => {
  const sample = library.get('rogue-class-srd51-2014') as MarkdownContent;
  const records = new Map<string, Content>();
  const components = ['Class', 'Subclass', 'Race', 'Background', 'Feat', 'Equipment', 'Rules'];
  for (const component of components) {
    const record = { ...sample, id: 'test-' + component.toLowerCase(), kind: component.toLowerCase() };
    records.set(record.id, validateContent(record, 'test.json'));
  }
  for (const component of components) {
    const id = 'test-' + component.toLowerCase();
    const book = compile(`<ContentRef id="${id}" />\n<${component} id="${id}" />`, 'types.brew', records, template);
    assert.equal(book.references[0]!.type, component.toLowerCase());
    assert(book.markdown.includes(`data-content-id="${id}"`));
  }
  assert.throws(() => compile('<Race id="test-class" />', 'types.brew', records, template), /not a race/);
  assert.throws(() => compile('<ContentRef id="test-class" />', 'types.brew', records, template), /has no full entry/);
  assert.throws(() => validateContent({ ...sample, body: ' ' }, 'blank.json'), /missing body/);
});

test('coverage requires a reusable record of the correct kind and explicit review', () => {
  const record = library.get('rogue-class-srd51-2014')!;
  const entry: ContentExpectation = { name: 'Rogue', kind: 'class', source: { book: 'PHB-2014', page: 94 }, recordId: record.id, extraction: 'extracted' };
  assert.equal(assessContent([entry], new Map())[0]!.available, false);
  const transcribed = new Map(library).set(record.id, { ...record, reviewStatus: 'transcribed' as const, reviewEvidence: undefined });
  assert.equal(assessContent([entry], transcribed)[0]!.reviewed, false);
  assert.equal(assessContent([{ ...entry, kind: 'race' }], library)[0]!.available, false);
  const reviewed = new Map(library).set(record.id, { ...record, reviewStatus: 'reviewed' });
  assert.equal(assessContent([entry], reviewed)[0]!.reviewed, true);
});

test('SRD inventory includes source-located spells, items, and explicit creature variants', async () => {
  const { entries } = await readJson<{ entries: ContentExpectation[] }>(path.join(ROOT, 'data/research/srd-content-inventory.json'));
  for (const [kind, expected] of [['spell', 319], ['creature', 322], ['magic-item', 240]] as const) {
    assert.equal(entries.filter(e => e.kind === kind).length, expected);
  }
  assert(assessContent(entries, library).every(e => e.available));
  assert(entries.some(e => e.name === 'Swarm of Wasps' && e.source.page === 391));
  assert(entries.some(e => e.name === 'Orb of Dragonkind' && e.source.page === 252));
  for (const r of library.values()) assert.equal(r.source.book, 'SRD 5.1', 'private sourcebook text must stay outside the public library');
});

test('local handbook records preserve supplemental features and optional spell access', async t => {
  const privateLibrary = await loadContent(ROOT, [path.join(ROOT, 'private/content')]);
  const soulknife = privateLibrary.get('soulknife-subclass-tcoe-2014') as MarkdownContent | undefined;
  if (!soulknife) { t.skip('local sourcebook transcriptions are not installed'); return; }
  for (const feature of ['Psionic Power', 'Psychic Blades', 'Soul Blades', 'Psychic Veil', 'Rend Mind']) assert(soulknife.body.includes(feature));
  assert(soulknife.sourcePages?.includes(65));
  const elementalWeapon = privateLibrary.get('elemental-weapon-spell-phb-2014')!;
  assert(isSpell(elementalWeapon));
  assert(!elementalWeapon.classes.includes('Druid'));
  assert(elementalWeapon.availability?.some(g => g.class === 'Druid' && g.kind === 'optional'));
  const vine = privateLibrary.get('grasping-vine-spell-phb-2014')!;
  assert(isSpell(vine));
  assert.equal(vine.concentration, true);
  assert.equal(vine.duration, '1 minute');
  assert.equal(vine.castingTime, '1 bonus action');
  const feign = privateLibrary.get('feign-death-spell-phb-2014')!;
  assert(isSpell(feign));
  assert.equal(feign.components.somatic, true, 'OCR 5 in a component code means S, not a missing somatic requirement');
  const undead = privateLibrary.get('summon-undead-spell-tcoe-2014')!;
  assert(isSpell(undead));
  assert(undead.description.includes("choose the creature's form: Ghostly, Putrid, or Skeletal"));
  assert(undead.description.includes('drops to 0 hit points or when the spell ends.'));
  assert(!undead.description.includes('Armor Class'), 'boxed templates must not interrupt spell prose');
  const spirit = privateLibrary.get('undead-spirit-rules-tcoe-2014') as MarkdownContent;
  assert(spirit.body.includes('| 12 (+1) | 16 (+3) | 15 (+2) | 4 (-3) | 10 (+0) | 9 (-1) |'));
  assert(spirit.body.includes('**Armor Class** 11 + the level of the spell'));
  assert(spirit.body.includes('**Deathly Touch (Ghostly Only).**'));
  const wildfire = privateLibrary.get('circle-of-wildfire-subclass-tcoe-2014') as MarkdownContent;
  assert(wildfire.body.includes('| 10 (+0) | 14 (+2) | 14 (+2) | 13 (+1) | 15 (+2) | 11 (+0) |'));
  const rogue = await compileFile(path.join(ROOT, 'handbooks/rogue.brew'));
  assert.equal(rogue.references.filter(r => r.type === 'subclass').length, 9);
  assert(!rogue.references.some(r => r.id.includes('beast-master') || r.id.includes('sorcerer')));
});
