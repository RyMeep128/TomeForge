import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { compile } from 'json-schema-to-typescript';

type Schema = Record<string, any>;
const string = { type: 'string' }, number = { type: 'number' }, boolean = { type: 'boolean' };
const id = { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' };
const array = (items: Schema): Schema => ({ type: 'array', items });
const nullable = (s: Schema): Schema => ({ anyOf: [s, { type: 'null' }] });
const object = (properties: Schema, required = Object.keys(properties)): Schema => ({ type: 'object', properties, required, additionalProperties: false });
const map = (values: Schema): Schema => ({ type: 'object', additionalProperties: values });
const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });
const strings = array(string), ids = array(id);
const level = { type: 'integer', minimum: 1, maximum: 20 };
const text = object({ name: string, description: string });
const expression: Schema = { oneOf: [
  object({ op: { enum: ['all', 'any'] }, conditions: array(ref('expression')) }),
  object({ op: { const: 'level' }, classId: nullable(id), minimum: level }),
  object({ op: { const: 'ability' }, ability: { enum: ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] }, minimum: { type: 'integer', minimum: 1 } }),
  object({ op: { const: 'record' }, targetId: id }),
  object({ op: { const: 'text' }, text: string }),
] };
const featureLink = object({ level: nullable(level), featureId: id });
const spellGrant = object({ level: nullable(level), spellIds: ids, alwaysPrepared: nullable(boolean), condition: nullable(ref('expression')) });
const choice = object({ count: nullable({ type: 'integer', minimum: 0 }), options: strings, description: string });
const properties: Record<string, Schema> = {};
function content(name: string, fields: Schema) {
  properties[name] = object(Object.fromEntries(Object.entries({ ...fields, description: string }).map(([k, v]) => [k, k === 'description' ? v : nullable(v as Schema)])));
}
const features = array(featureLink), prerequisites = array(ref('expression'));
const speed = object(Object.fromEntries(['walk', 'fly', 'swim', 'burrow', 'climb'].map(k => [k, nullable({ type: 'number', minimum: 0 })])));
const abilityBonus = array(object({ abilities: strings, amount: number, choose: nullable(number), description: string }));
const resource = object({ description: string, amount: nullable(number), ability: nullable(string), perLevel: nullable(boolean) });
const table = object({ caption: nullable(string), columns: strings, rows: array(strings), markdown: string });
const section = object({ heading: string, depth: { type: 'integer', minimum: 1, maximum: 6 }, markdown: string });
const progression = array(object({ level, cells: map(string) }));
content('class', { hitDie: { type: 'integer', enum: [6, 8, 10, 12] }, primaryAbilities: strings, savingThrowProficiencies: strings,
  armorProficiencies: strings, weaponProficiencies: strings, toolProficiencies: strings, skillProficiencies: choice,
  spellcastingAbility: string, spellcastingType: string, subclassSelectionLevel: level, subclassIds: ids, features,
  startingEquipment: strings, multiclassRequirements: prerequisites, progressionTable: progression });
content('subclass', { parentClassId: id, selectionLevel: level, features, spellGrants: array(spellGrant), expandedSpellList: ids });
content('feature', { parentClassId: id, parentSubclassId: id, requiredLevel: level, prerequisites, grantedSpellIds: ids,
  relatedCreatureIds: ids, resource, recharge: string, activationType: string });
content('spell', { level: { type: 'integer', minimum: 0, maximum: 9 }, school: string, castingTime: string, range: string, duration: string,
  concentration: boolean, ritual: boolean, components: object({ verbal: boolean, somatic: boolean, material: boolean,
    materialDescription: nullable(string), materialCostGP: nullable({ type: 'number', minimum: 0 }), materialConsumed: nullable(boolean) }),
  classIds: ids, subclassIds: ids, damageTypes: strings, savingThrows: strings, attackType: string, conditionsApplied: strings,
  summonableCreatureIds: ids, higherLevelDescription: string });
content('creature', { size: string, creatureType: string, creatureSubtypes: strings, alignment: string,
  challengeRating: { type: 'number', minimum: 0 }, experiencePoints: { type: 'integer', minimum: 0 }, proficiencyBonus: number,
  armorClass: object({ value: nullable(number), description: string }), hitPoints: object({ average: nullable(number), dice: nullable(string), description: string }),
  speed, hover: boolean, swarm: boolean, abilityScores: object(Object.fromEntries(['strength','dexterity','constitution','intelligence','wisdom','charisma'].map(k => [k, nullable({ type: 'integer', minimum: 1 })]))),
  savingThrows: map(number), skills: map(number), damageImmunities: strings, damageResistances: strings, damageVulnerabilities: strings,
  conditionImmunities: strings, senses: map(string), languages: strings, habitats: strings, traits: array(text), actions: array(text),
  bonusActions: array(text), reactions: array(text), legendaryActions: array(text), mythicActions: array(text), lairActions: array(text), spellcasting: array(text) });
const race = { parentRaceId: id, subraceIds: ids, creatureType: string, sizes: strings, speed, abilityScoreBonuses: abilityBonus,
  languages: strings, traits: features, grantedSpellIds: ids, proficiencies: strings };
for (const t of ['race', 'subrace', 'species']) content(t, race);
content('feat', { category: string, repeatable: boolean, minimumLevel: level, prerequisites, abilityScoreBonuses: abilityBonus,
  grantedSpellIds: ids, grantedProficiencies: strings, features });
content('magic_item', { itemType: string, rarity: string, requiresAttunement: boolean, attunementRequirements: prerequisites,
  baseItemId: id, charges: resource, recharge: string, weight: number, valueGP: number, grantedSpellIds: ids, relatedCreatureIds: ids,
  cursed: boolean, sentient: boolean, consumable: boolean, properties: strings });
content('background', { abilityScoreOptions: abilityBonus, skillProficiencies: strings, toolProficiencies: strings,
  languageOptions: choice, startingEquipment: strings, grantedFeatIds: ids, features, personalityTraits: strings, ideals: strings, bonds: strings, flaws: strings });
const equipment = { category: string, costGP: { type: 'number', minimum: 0 }, weight: { type: 'number', minimum: 0 }, properties: strings };
for (const t of ['equipment', 'tool', 'vehicle']) content(t, equipment);
content('weapon', { ...equipment, weaponType: string, damageDice: string, damageType: string, normalRange: number, longRange: number, mastery: string });
content('armor', { ...equipment, baseArmorClass: number, addsDexterityModifier: boolean, maximumDexterityModifier: number, strengthRequirement: number, stealthDisadvantage: boolean });
const rule = { category: string, parentSectionId: id, relatedClassIds: ids, relatedRecordIds: ids, sections: array(section), tables: array(table) };
for (const t of ['rule', 'introduction', 'condition', 'language']) content(t, rule);
content('table', { ...table.properties, parentSectionId: id });
const pageReference = object({
  id: string, originContentId: string, fieldPath: string, start: {type:'integer',minimum:0}, end:{type:'integer',minimum:0}, line:{type:'integer',minimum:1},
  originalText:string,context:string,originRevision:string,originContentRevision:string,
  sourceReference:object({sourceId:string,edition:string,printedPageStart:{type:'integer',minimum:1},printedPageEnd:{type:'integer',minimum:1},chapter:string,section:string},['sourceId','edition']),
  targetContentIds:ids,candidateIds:ids,status:{enum:['resolved','unresolved','ambiguous','external','stale','missing-target']},relationship:{const:'rules-reference'},
  resolutionMethod:string,reviewStatus:{enum:['pending','verified']},targetRevisions:map(string),notes:string,occurrence:{type:'integer',minimum:1},
},['id','originContentId','fieldPath','start','end','line','originalText','context','originRevision','sourceReference','targetContentIds','candidateIds','status','relationship','resolutionMethod','reviewStatus']);
const common = object({
  pageReferences: array(ref('pageReference')),
  id, name: { type: 'string', minLength: 1 }, type: { enum: Object.keys(properties) }, subtype: nullable(string), ruleset: { const: '2014' }, schemaVersion: { const: 1 },
  source: object({ book: string, bookCode: nullable(string), pages: nullable(array({ type: 'integer', minimum: 1 })), publisher: nullable(string), publicationYear: nullable({ type: 'integer', minimum: 1900 }) }),
  origin: { enum: ['official', 'homebrew', 'unknown'] }, author: nullable(string),
  license: object({ type: nullable(string), redistributable: nullable(boolean) }), tags: nullable(strings), aliases: nullable(strings),
  relationships: array(object({ type: { enum: ['belongs_to', 'grants', 'requires', 'references', 'summons', 'replaces', 'extends', 'variant_of', 'available_to', 'derived_from'] }, targetId: id,
    conditions: array(ref('expression')), external: boolean })), replaces: nullable(ids), replacedBy: nullable(ids),
  status: object({ transcribed: boolean, reviewed: boolean, verified: boolean }),
  unknowns: map({ enum: ['not_extracted', 'not_stated', 'not_applicable'] }),
  enrichment: object({ version: { const: 1 }, inputHash: nullable(string), verifiedFields: strings, evidence: array(object({ field: string, sourceHash: string, pages: array({ type: 'integer', minimum: 1 }), method: string })) }),
  provenance: nullable({ type: 'object', additionalProperties: true }),
  transcription: nullable({ type: 'object', additionalProperties: true }),
  sections: array(section), tables: array(table), content: {},
});
common.required = common.required.filter((key: string) => key !== 'pageReferences');
// A discriminated union makes generated TypeScript narrow content by record.type.
const schema = { $schema: 'http://json-schema.org/draft-07/schema#', $id: 'https://tomeforge.local/schemas/content-v1',
  title: 'CatalogRecord', $defs: { expression, pageReference }, oneOf: Object.entries(properties).map(([type, fields]) => ({
    ...common, title: `${type.replace(/(^|_)(\w)/g, (_, _p, c) => c.toUpperCase())}Record`,
    properties: { ...common.properties, type: { const: type }, content: fields },
  })) };
await mkdir('data/schemas', { recursive: true });
const outputs: Record<string, string> = {
  'data/schemas/content-v1.schema.json': JSON.stringify(schema, null, 2) + '\n',
  'compiler/catalog-types.ts': await compile(schema as any, 'CatalogRecord', { bannerComment: '/* Generated by npm run schema:generate. Do not edit. */', additionalProperties: false, style: { singleQuote: true } }),
};
for (const [file, output] of Object.entries(outputs)) {
  if (process.argv.includes('--check')) {
    if (await readFile(file, 'utf8') !== output) throw new Error(`${file}: generated schema/types are stale`);
  } else await writeFile(file, output);
}
