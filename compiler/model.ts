import { validateReferenceMetadata } from './references.js';
export interface Spell {
  pageReferences?: import('./references.js').PageReference[];
  kind?: 'spell';
  id: string;
  name: string;
  edition: '2014';
  level: number;
  school: string;
  classes: string[];
  availability?: { class: string; kind: 'base' | 'subclass' | 'optional'; grant?: string }[];
  castingTime: string;
  range: string;
  components: { verbal: boolean; somatic: boolean; material: boolean; description: string };
  duration: string;
  concentration: boolean;
  ritual: boolean;
  description: string;
  higherLevel: string;
  source: { book: string; page?: number };
  reviewStatus?: 'transcribed' | 'reviewed';
  reviewEvidence?: {
    source: { book: string; sha256: string; pages: number[]; url: string };
    contentHash: string; method: string; checks: string[];
  };
  sourcePages?: number[];
  equivalentSources?: { book: string; name: string; page?: number }[];
  provenance: {
    provider: string;
    upstreamId: string;
    url: string;
    revision: string;
    license: string;
    corrections: string[];
  };
}

export type Provenance = Spell['provenance'];
export interface Creature extends Pick<Spell, 'id' | 'name' | 'edition' | 'source' | 'provenance' | 'reviewStatus' | 'reviewEvidence' | 'sourcePages' | 'equivalentSources' | 'pageReferences'> {
  kind: 'creature';
  size: string;
  type: string;
  alignment: string;
  cr: number;
  armorClass: number;
  armorDetail: string;
  armorClassText?: string;
  typeLine?: string;
  experiencePoints?: number;
  speedText?: string;
  skillsText?: string;
  hitPoints: number;
  hitDice: string;
  speed: Record<string, number>;
  hover: boolean;
  swarm?: boolean;
  abilities: Record<'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma', number>;
  saves: Record<string, number>;
  skills: Record<string, number>;
  defenses: { label: string; text: string }[];
  senses: string;
  languages: string;
  description: string;
  legendaryDescription: string;
  traits: { name: string; description: string }[];
  actions: { name: string; description: string; section: string; order: number; cost?: number; attacks: Record<string, unknown>[] }[];
}
export type MarkdownKind = 'subclass' | 'rules' | 'class' | 'race' | 'background' | 'feat' | 'equipment';
export interface MarkdownContent extends Pick<Spell, 'id' | 'name' | 'edition' | 'source' | 'provenance' | 'reviewStatus' | 'reviewEvidence' | 'sourcePages' | 'equivalentSources' | 'pageReferences'> {
  kind: MarkdownKind;
  body: string;
}
export interface MagicItem extends Pick<Spell, 'id' | 'name' | 'edition' | 'source' | 'provenance' | 'reviewEvidence' | 'sourcePages' | 'equivalentSources' | 'pageReferences'> {
  kind: 'magic-item';
  category: string;
  rarity: string;
  rarityOptions?: string[];
  attunement: { required: boolean; requirement: string };
  body: string;
  aliases: string[];
  reprints: { book: string; page?: number; note?: string }[];
  srd51Status: 'SRD/SKIP' | 'NON-SRD' | 'PARTIAL/VARIANT';
  reviewStatus: 'transcribed' | 'reviewed';
  variants?: { name: string; body: string }[];
  states?: { name: string; body: string }[];
}
export type Content = Spell | Creature | MarkdownContent | MagicItem;
export const isMagicItem = (record: Content): record is MagicItem => record.kind === 'magic-item';
export const isSpell = (record: Content): record is Spell => !record.kind || record.kind === 'spell';
export const isCreature = (record: Content): record is Creature => record.kind === 'creature';

export function validateContent(value: unknown, file: string): Content {
  const c = value as Content;
  if (!c || typeof c !== 'object') throw new Error(`${file}: expected a content record`);
  if(c.pageReferences)validateReferenceMetadata(c.pageReferences,`${file}: pageReferences`);
  if (!c.kind || c.kind === 'spell') return validateSpell(value, file);
  const fail = (message: string): never => { throw new Error(`${file}: ${message}`); };
  if (!c.id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.id) || !c.name) fail('invalid id or name');
  if (c.edition !== '2014') fail('edition conflict: expected 2014');
  if (!c.source?.book) fail('missing source book');
  if (!c.provenance || ['provider', 'upstreamId', 'url', 'revision', 'license'].some(k =>
    typeof c.provenance[k as 'provider'] !== 'string' || !c.provenance[k as 'provider'])) fail('missing provenance');
  if (c.reviewStatus !== undefined && !['transcribed', 'reviewed'].includes(c.reviewStatus)) fail('invalid reviewStatus');
  if (c.sourcePages && (!Array.isArray(c.sourcePages) || c.sourcePages.some(p => !Number.isInteger(p) || p < 1))) fail('invalid sourcePages');
  if (c.kind === 'magic-item') {
    for (const field of ['category', 'rarity', 'body'] as const) if (typeof c[field] !== 'string' || !c[field].trim()) fail(`missing ${field}`);
    if (typeof c.attunement?.required !== 'boolean' || typeof c.attunement.requirement !== 'string') fail('invalid attunement');
    if (!Array.isArray(c.aliases) || !c.aliases.every(a => typeof a === 'string') || !Array.isArray(c.reprints) || c.reprints.some(r => !r.book)) fail('invalid aliases/reprints');
    if (!['SRD/SKIP', 'NON-SRD', 'PARTIAL/VARIANT'].includes(c.srd51Status) || !['transcribed', 'reviewed'].includes(c.reviewStatus)) fail('invalid classification/review status');
    for (const field of ['variants', 'states'] as const) if (c[field] && (!Array.isArray(c[field]) || c[field]!.some(v => !v.name || !v.body))) fail(`invalid ${field}`);
    if (c.rarityOptions && (!Array.isArray(c.rarityOptions) || c.rarityOptions.some(r => !['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].includes(r)))) fail('invalid rarityOptions');
    return c;
  }
  if (c.kind === 'creature') {
    for (const field of ['size', 'type', 'alignment', 'hitDice', 'languages', 'senses'] as const) {
      if (typeof c[field] !== 'string') fail(`invalid ${field}`);
    }
    for (const field of ['cr', 'armorClass', 'hitPoints'] as const) {
      if (typeof c[field] !== 'number' || !Number.isFinite(c[field]) || c[field] < 0) fail(`invalid ${field}`);
    }
    for (const field of ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const) {
      if (!Number.isInteger(c.abilities?.[field]) || c.abilities[field] < 1) fail(`invalid ability ${field}`);
    }
    if (!c.speed || Object.values(c.speed).some(v => !Number.isFinite(v) || v < 0)) fail('invalid movement speeds');
    if (!Array.isArray(c.traits) || !Array.isArray(c.actions)) fail('missing traits/actions');
    if ([...c.traits, ...c.actions].some(t => typeof t.name !== 'string' || typeof t.description !== 'string')) fail('invalid trait/action text');
    return c;
  }
  if (!['subclass', 'rules', 'class', 'race', 'background', 'feat', 'equipment'].includes(c.kind) || typeof (c as MarkdownContent).body !== 'string' || !(c as MarkdownContent).body.trim()) fail('unsupported content kind or missing body');
  return c;
}

export function validateSpell(value: unknown, file: string): Spell {
  const fail = (message: string): never => { throw new Error(`${file}: ${message}`); };
  if (!value || typeof value !== 'object') fail('expected a spell record');
  const s = value as Spell;
  for (const field of ['id', 'name', 'school', 'castingTime', 'range', 'duration', 'description'] as const) {
    if (typeof s[field] !== 'string' || !s[field].trim()) fail(`missing or invalid ${field}`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.id)) fail('invalid stable id');
  if (s.edition !== '2014') fail(`edition conflict: expected 2014, received ${s.edition}`);
  if (!Number.isInteger(s.level) || s.level < 0 || s.level > 9) fail('level must be 0-9');
  if (!Array.isArray(s.classes) || !s.classes.every(x => typeof x === 'string')) fail('invalid classes');
  for (const field of ['concentration', 'ritual'] as const) {
    if (typeof s[field] !== 'boolean') fail(`invalid ${field}`);
  }
  if (!s.components || ['verbal', 'somatic', 'material'].some(k =>
    typeof s.components[k as 'verbal'] !== 'boolean') || typeof s.components.description !== 'string') {
    fail('invalid components');
  }
  if (typeof s.higherLevel !== 'string') fail('invalid higherLevel');
  if (!s.source || typeof s.source.book !== 'string' || !s.source.book) fail('missing source book');
  if (s.source.page !== undefined && (!Number.isInteger(s.source.page) || s.source.page < 1)) fail('invalid source page');
  if (!s.provenance || ['provider', 'upstreamId', 'url', 'revision', 'license'].some(k =>
    typeof s.provenance[k as 'provider'] !== 'string' || !s.provenance[k as 'provider'])) fail('missing provenance');
  if (s.reviewStatus !== undefined && !['transcribed', 'reviewed'].includes(s.reviewStatus)) fail('invalid reviewStatus');
  if (s.sourcePages && (!Array.isArray(s.sourcePages) || s.sourcePages.some(p => !Number.isInteger(p) || p < 1))) fail('invalid sourcePages');
  if (!Array.isArray(s.provenance.corrections) || !s.provenance.corrections.every(x => typeof x === 'string')) fail('invalid corrections');
  return s;
}
