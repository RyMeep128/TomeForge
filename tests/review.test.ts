import test from 'node:test';
import assert from 'node:assert/strict';
import { applySourceReview, contentFingerprint, type SourceReview } from '../compiler/review.js';
import { loadContent, ROOT } from '../compiler/files.js';
import path from 'node:path';
import type { Creature, Spell, MarkdownContent } from '../compiler/model.js';

const library = await loadContent();

test('review proofs are idempotent and reject edits after source verification', () => {
  const record = library.get('divine-word-srd51-2014')!;
  const evidence = record.reviewEvidence!;
  const proof: SourceReview = {
    inputHash: contentFingerprint(record), outputHash: contentFingerprint(record), patch: {}, previous: {},
    source: evidence.source, method: evidence.method, checks: evidence.checks,
  };
  assert.deepEqual(applySourceReview(record, { [record.id]: proof }), record);
  assert.throws(() => applySourceReview({ ...record, name: 'Changed after review' }, { [record.id]: proof }), /stale source review/);
  assert.throws(() => applySourceReview(record, { [record.id]: { ...proof, patch: { id: 'replacement' } } }), /identity/);
});

test('verified source corrections preserve spell mechanics and omitted tables', () => {
  const word = library.get('divine-word-srd51-2014') as Spell;
  assert.match(word.description, /stunned/);
  assert.doesNotMatch(word.description, /dazed/);
  const killer = library.get('phantasmal-killer-srd51-2014') as Spell;
  assert.match(killer.description, /end of each/);
  assert.equal((library.get('mass-cure-wounds-srd51-2014') as Spell).school, 'Evocation');
  assert.match((library.get('control-weather-srd51-2014') as Spell).description, /Torrential rain/);
  const activation = library.get('activating-an-item-rules-srd51-2014') as MarkdownContent;
  assert.match(activation.body, /Fast Hands/);
  assert.match(activation.body, /proficiency bonus does apply/);
  assert.match(activation.body, /charges it regained\./);
  assert.deepEqual(activation.sourcePages, [206, 207]);
  const sentient = library.get('sentient-magic-items-srd51-2014') as MarkdownContent;
  assert.equal(sentient.reviewStatus, 'reviewed');
  assert.match(sentient.body, /12 \+ the item/);
  assert.match(sentient.body, /1d12 hours/);
});

test('creature reviews retain corrected mechanics, variant inheritance and action sections', () => {
  const bear = library.get('brown-bear-srd51-2014') as Creature;
  assert.match(bear.actions.find(a => a.name === 'Bite')!.description, /\+5 to hit/);
  assert.equal(bear.actions.find(a => a.name === 'Bite')!.attacks[0]!.to_hit_mod, 5);
  assert.equal((library.get('chain-devil-srd51-2014') as Creature).cr, 8);
  const solar = library.get('solar-srd51-2014') as Creature;
  assert.match(solar.actions.find(a => a.name === 'Slaying Longbow')!.description, /100 hit points/);
  const rat = library.get('giant-rat-diseased-srd51-2014') as Creature;
  assert.deepEqual(rat.traits.map(t => t.name), ['Keen Smell', 'Pack Tactics']);
  const unicorn = library.get('unicorn-srd51-2014') as Creature;
  assert.equal(unicorn.actions.filter(a => a.name === 'Hooves').length, 2);
  assert.deepEqual(new Set(unicorn.actions.filter(a => a.name === 'Hooves').map(a => a.section)), new Set(['ACTION', 'LEGENDARY_ACTION']));
  assert.match((library.get('ankheg-srd51-2014') as Creature).armorClassText!, /prone/);
});

test('wide class tables preserve complete starting blocks before later features', () => {
  for (const record of library.values()) {
    if (record.kind !== 'class') continue;
    const c = record as MarkdownContent;
    const start = c.body.indexOf('#### Proficiencies');
    const end = c.body.indexOf('#### Equipment');
    const block = c.body.slice(start, end);
    for (const label of ['Armor', 'Weapons', 'Tools', 'Saving Throws', 'Skills']) {
      assert(block.includes(`**${label}:**`), `${c.name}: ${label} belongs in Proficiencies`);
    }
    assert.doesNotMatch(block, /\| Level \||#### Spellcasting|#### Martial Arts/);
  }
  const monk = library.get('monk-class-srd51-2014') as MarkdownContent;
  assert.match(monk.body, /\| 20th \| \+6 \| 1d10 \| 20 \| \+30 ft\. \| Perfect Self \|/);
  const warlock = library.get('warlock-class-srd51-2014') as MarkdownContent;
  assert.match(warlock.body, /\| 20th \| \+6 \| Eldritch Master \| 4 \| 15 \| 4 \| 5th \| 8 \|/);
});

test('local source reviews keep same-name kinds, table continuations and servant commands distinct', async t => {
  const local = await loadContent(ROOT, [path.join(ROOT, 'private/content')]);
  const feat = local.get('mounted-combat-feat-phb-2014') as MarkdownContent | undefined;
  if (!feat) { t.skip('local PHB is not installed'); return; }
  const rules = local.get('mounted-combat-rules-phb-2014') as MarkdownContent;
  assert.equal(feat.kind, 'feat');
  assert.equal(feat.name, 'Mounted Combatant');
  assert.match(feat.body, /melee attack rolls/);
  assert.equal(rules.kind, 'rules');
  assert.match(rules.body, /mount|mounted/i);
  assert.doesNotMatch(rules.body, /You can force an attack/);
  const knight = local.get('eldritch-knight-subclass-phb-2014') as MarkdownContent;
  assert.match(knight.body, /during a short rest\. The weapon must be within your/);
  assert.match(knight.body, /\| 20th \| 3 \| 13 \| 4 \| 3 \| 3 \| 1 \|/);
  const trickster = local.get('arcane-trickster-subclass-phb-2014') as MarkdownContent;
  assert.match(trickster.body, /You can perform one of these tasks without being/);
  assert.match(trickster.body, /\| 20th \| 4 \| 13 \| 4 \| 3 \| 3 \| 1 \|/);
  const servant = local.get('tiny-servant-spell-xgte-2014') as Spell;
  assert.match(servant.description, /120 feet/);
  assert.match(servant.higherLevel ?? '', /two additional objects/);
  const panel = local.get('tiny-servant-rules-xgte-2014') as MarkdownContent;
  assert.match(panel.body, /Slam/);
  assert.doesNotMatch(panel.body, /At Higher Levels/);
});

test('PHB source review preserves ritual memberships, equipment ownership and independent exhaustion', async t => {
  const local = await loadContent(ROOT, [path.join(ROOT, 'private/content')]);
  const bard = local.get('bard-spell-list-rules-phb-2014') as MarkdownContent | undefined;
  if (!bard) { t.skip('local PHB is not installed'); return; }
  for (const name of ['Comprehend Languages', 'Detect Magic', 'Identify', 'Illusory Script', 'Unseen Servant', "Otto's Irresistible Dance"]) {
    assert(bard.body.includes(`- ${name}`), `${name}: printed Bard membership survives bookmark omissions`);
  }
  assert.deepEqual((local.get('aura-of-purity-spell-phb-2014') as Spell).classes, ['Paladin']);
  assert.deepEqual((local.get('destructive-wave-spell-phb-2014') as Spell).classes, ['Paladin']);
  assert.deepEqual((local.get('beast-sense-spell-phb-2014') as Spell).classes, ['Druid', 'Ranger']);
  assert.deepEqual((local.get('feign-death-spell-phb-2014') as Spell).classes, ['Bard', 'Cleric', 'Druid', 'Wizard']);
  const weapons = local.get('weapons-equipment-phb-2014') as MarkdownContent;
  const gear = local.get('adventuring-gear-equipment-phb-2014') as MarkdownContent;
  assert.match(weapons.body, /\| Unarmed strike \| — \| 1 bludgeoning/);
  assert(weapons.sourcePages!.includes(149));
  assert.doesNotMatch(gear.body, /\| Crossbow, light \|/);
  assert.match(gear.body, /treating the alchemist['’]s fire as an improvised weapon/);
  const tools = local.get('tools-equipment-phb-2014') as MarkdownContent;
  assert.match(tools.body, /\| Dragonchess set \| 1 gp \| 1\/2 lb\. \|/);
  assert.match(tools.body, /\| Shawm \| 2 gp \| 2 lb\. \|/);
  const petrified = local.get('petrified-rules-phb-2014') as MarkdownContent;
  const exhaustion = local.get('exhaustion-rules-phb-2014') as MarkdownContent;
  assert.doesNotMatch(petrified.body, /Disadvantage on ability checks|six levels/i);
  assert.match(exhaustion.body, /food and drink/);
  assert.match(exhaustion.body, /\| 6 \| Death/);
});
