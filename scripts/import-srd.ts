import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ROOT, readJson, verifySources } from '../compiler/files.js';
import { normalizeSpell } from './import-sample.js';
import { validateContent, type Creature, type Spell } from '../compiler/model.js';
import { loadSourceReviews, applySourceReview } from '../compiler/review.js';

type Row = { pk: string; fields: Record<string, any> };
export const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const title = (s: string) => s.replace(/(^|[_-])\w/g, m => m.replace(/[_-]/, ' ').toUpperCase());
const signed = (n: number) => n >= 0 ? `+${n}` : String(n);
const REV = '7d21c969d9290259a04ab678addc6c758f4ffa03';

export function normalizeCreature(row: Row, traits: Row[], actions: Row[], attacks: Row[], legacy?: Row): Creature {
  const f = row.fields;
  if (f.document !== 'srd-2014') throw new Error(`${row.pk}: expected srd-2014`);
  const abilities = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
  const speed = Object.fromEntries(['walk', 'burrow', 'climb', 'fly', 'swim'].filter(k => f[k] != null).map(k => [k, Number(f[k])]));
  const senses = ['blindsight', 'darkvision', 'tremorsense', 'truesight'].filter(k => f[k + '_range'] != null)
    .map(k => `${k} ${f[k + '_range']} ft.`);
  if (f.passive_perception != null) senses.push(`passive Perception ${f.passive_perception}`);
  const ownActions = actions.filter(a => a.fields.parent === row.pk);
  const record: Creature = {
    kind: 'creature', id: row.pk.replace(/^srd_/, '') + '-srd51-2014', name: f.name, edition: '2014',
    source: { book: 'SRD 5.1' },
    provenance: { provider: 'Open5e', upstreamId: row.pk,
      url: `https://github.com/open5e/open5e-api/tree/${REV}/data/v2/wizards-of-the-coast/srd-2014`,
      revision: REV, license: 'CC-BY-4.0', corrections: [] },
    size: title(f.size), type: title(f.type) + (f.subcategory ? ` (${f.subcategory})` : ''), alignment: f.alignment ?? '',
    cr: Number(f.challenge_rating), armorClass: f.armor_class, armorDetail: f.armor_detail ?? '', hitPoints: f.hit_points,
    hitDice: f.hit_dice ?? legacy?.fields.hit_dice ?? '', speed, hover: f.hover ?? false,
    swarm: legacy?.fields.subtype?.toLowerCase() === 'swarm' || f.name.startsWith('Swarm of '),
    abilities: Object.fromEntries(abilities.map(k => [k, f['ability_score_' + k]])) as Creature['abilities'],
    saves: Object.fromEntries(abilities.filter(k => f['saving_throw_' + k] != null).map(k => [title(k), f['saving_throw_' + k]])),
    skills: Object.fromEntries(Object.keys(f).filter(k => k.startsWith('skill_bonus_') && f[k] != null)
      .map(k => [title(k.replace('skill_bonus_', '')), f[k]])),
    defenses: ['damage_vulnerabilities', 'damage_resistances', 'damage_immunities', 'condition_immunities']
      .map(k => ({ label: title(k), text: f[k + '_display'] || (f[k] ?? []).join(', ') })).filter(x => x.text),
    senses: senses.join(', '), languages: f.languages_desc || (f.languages ?? []).join(', ') || '—',
    description: legacy?.fields.desc ?? '', legendaryDescription: legacy?.fields.legendary_desc ?? '',
    traits: traits.filter(t => t.fields.parent === row.pk).map(t => ({ name: t.fields.name, description: t.fields.desc })),
    actions: ownActions.map(a => ({ name: a.fields.name, description: a.fields.desc, section: a.fields.action_type,
      order: a.fields.order_in_statblock ?? 0, ...(a.fields.legendary_action_cost ? { cost: a.fields.legendary_action_cost } : {}),
      attacks: attacks.filter(t => t.fields.parent === a.pk).map(t => t.fields) }))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
  };
  // Some upstream mounts contain a zero for every save and skill instead of
  // null. Only remove this dense placeholder shape when the independent legacy
  // record explicitly confirms that neither bonus list exists. Sparse +0
  // bonuses are legitimate and must survive normalization.
  if (legacy && Object.keys(record.saves).length === 6 && Object.keys(record.skills).length === 18 &&
      [...Object.values(record.saves), ...Object.values(record.skills)].every(n => n === 0) &&
      abilities.every(k => legacy.fields[k + '_save'] == null) &&
      Object.keys(JSON.parse(legacy.fields.skills_json || '{}')).length === 0) {
    record.saves = {}; record.skills = {};
    record.provenance.corrections.push('Removed dense all-zero saving throw and skill placeholders; the legacy stat block lists neither bonus section.');
  }
  return validateContent(record, row.pk) as Creature;
}

export async function importSrd(root = ROOT) {
  const reviews = await loadSourceReviews(root);
  await verifySources(root);
  const base = path.join(root, 'data/open5e/srd-2014');
  const [rawSpells, creatures, traits, actions, attacks, legacy] = await Promise.all(
    ['Spell', 'Creature', 'CreatureTrait', 'CreatureAction', 'CreatureActionAttack', 'Monster-legacy'].map(n => readJson<Row[]>(path.join(base, `${n}.json`))));
  const inventory = await readJson<{ entries: { name: string; class: string; level: number; page: number }[] }>(path.join(root, 'data/research/srd-class-spells.json'));
  const grants = await readJson<{ grants: { spell: string; class: string; kind: 'subclass' | 'optional'; grant: string }[] }>(path.join(root, 'data/research/druid-relations.json'));
  const spellKeys = new Set(rawSpells!.map(r => nameKey(r.fields.name)));
  for (const entry of inventory.entries) if (!spellKeys.has(nameKey(entry.name))) throw new Error(`SRD spell list has unresolved name: ${entry.name}`);
  const spells = rawSpells!.map(r => {
    const spell = normalizeSpell(r as unknown as Parameters<typeof normalizeSpell>[0], false);
    const baseGrants = inventory.entries.filter(e => nameKey(e.name) === nameKey(spell.name));
    spell.classes = [...new Set(baseGrants.map(g => g.class))].sort();
    spell.kind = 'spell';
    spell.availability = [...baseGrants.map(g => ({ class: g.class, kind: 'base' as const })),
      ...grants.grants.filter(g => nameKey(g.spell) === nameKey(spell.name)).map(({ spell: _, ...g }) => g)];
    return spell;
  });
  const review = await readJson<{ excludedCreatureIds: { id: string; reason: string }[] }>(path.join(root, 'data/research/import-review.json'));
  const excluded = new Set(review.excludedCreatureIds.map(r => r.id));
  const creatureRecords = creatures!.filter(r => !excluded.has(r.pk)).map(r => {
    if (!r.fields.hit_dice) throw new Error(`${r.pk}: unreviewed incomplete creature row`);
    return normalizeCreature(r, traits!, actions!, attacks!, legacy!.find(l => nameKey(l.fields.name) === nameKey(r.fields.name)));
  });
  for (const [kind, records] of [['spells', spells], ['creatures', creatureRecords]] as const) {
    const dest = path.join(root, 'library/imported/open5e', kind); await mkdir(dest, { recursive: true });
    for (const record of records) await writeFile(path.join(dest, `${record.id}.json`), JSON.stringify(applySourceReview(record, reviews), null, 2) + '\n');
  }
  console.log(`Imported ${spells.length} spells and ${creatureRecords.length} creatures (2014 SRD).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  importSrd().catch(error => { console.error(error.message); process.exitCode = 1; });
}
