import type { Content, Creature, Spell } from './model.js';
import { isCreature, isSpell } from './model.js';
import type { Attributes } from './document.js';

export interface Relations {
  grants?: { spell: string; class: string; kind: string; grant: string }[];
  classCoverage: Record<string, { subclass: string; optional: string }>;
  summoning: { id: string; name: string; class: string; types?: string[]; maxCR?: number; ids?: string[]; note?: string }[];
  summoningResearch: string;
}
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export function fraction(value: string): number {
  if (!/^\d+(?:\.\d+)?(?:\/\d+)?$/.test(value)) throw new Error(`invalid CR ${value}`);
  const [a, b] = value.split('/').map(Number);
  const result = a! / (b ?? 1);
  if (!Number.isFinite(result) || result < 0) throw new Error(`invalid CR ${value}`);
  return result;
}
export function bool(attrs: Attributes, name: string, fallback = false): boolean {
  if (attrs[name] === undefined) return fallback;
  if (!['true', 'false'].includes(attrs[name]!)) throw new Error(`${name} must be true or false`);
  return attrs[name] === 'true';
}
export function level(value: string, min = 0, max = 9): number {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new Error(`level must be ${min}-${max}`);
  return Number(value);
}
export function selectSpells(records: Iterable<Content>, attrs: Attributes, relations: Relations): Spell[] {
  const subclasses = bool(attrs, 'includeSubclasses'), optional = bool(attrs, 'includeOptional');
  if ((subclasses || optional) && !attrs.class) throw new Error('class is required for subclass/optional access');
  const reviewed = Object.entries(relations.classCoverage).find(([name]) => key(name) === key(attrs.class ?? ''))?.[1];
  if (subclasses && !reviewed?.subclass) throw new Error(`subclass relationship research unavailable for ${attrs.class}`);
  if (optional && !reviewed?.optional) throw new Error(`optional spell relationship research unavailable for ${attrs.class}`);
  const wantedLevel = attrs.level === undefined ? undefined : level(attrs.level);
  const maxLevel = attrs.maxLevel === undefined ? 9 : level(attrs.maxLevel);
  const result = [...records].filter(isSpell).filter(spell => {
    if (attrs.edition && attrs.edition !== spell.edition) return false;
    if (attrs.source && key(attrs.source) !== key(spell.source.book)) return false;
    if (wantedLevel !== undefined && spell.level !== wantedLevel || spell.level > maxLevel) return false;
    if (attrs.ritual !== undefined && spell.ritual !== bool(attrs, 'ritual')) return false;
    if (attrs.concentration !== undefined && spell.concentration !== bool(attrs, 'concentration')) return false;
    if (!attrs.class) return true;
    return (spell.availability ?? spell.classes.map(c => ({ class: c, kind: 'base' }))).some(a =>
      key(a.class) === key(attrs.class!) && (a.kind === 'base' || a.kind === 'subclass' && subclasses || a.kind === 'optional' && optional));
  });
  return result.sort((a, b) => (attrs.groupBy === 'level' ? a.level - b.level : 0) || a.name.localeCompare(b.name, 'en'));
}
export function selectCreatures(records: Iterable<Content>, attrs: Attributes, relations: Relations): Creature[] {
  const min = attrs.minCR === undefined ? 0 : fraction(attrs.minCR);
  let max = attrs.maxCR === undefined ? Infinity : fraction(attrs.maxCR);
  let swim = bool(attrs, 'allowSwim', true), fly = bool(attrs, 'allowFly', true);
  if (attrs.wildShapeLevel) {
    const n = level(attrs.wildShapeLevel, 2, 20);
    if (attrs.circle && !['Moon', 'moon'].includes(attrs.circle)) throw new Error('circle filter currently supports Moon only');
    max = Math.min(max, attrs.circle ? (n < 6 ? 1 : Math.floor(n / 3)) : n < 4 ? 0.25 : n < 8 ? 0.5 : 1);
    swim = swim && n >= 4; fly = fly && n >= 8;
  }
  if (min > max) throw new Error('minCR exceeds maxCR');
  const rules = attrs.summonableBy ? relations.summoning.filter(r => key(r.class) === key(attrs.summonableBy!) || r.id === attrs.summonableBy) : [];
  if (attrs.summonableBy && !rules.length) throw new Error(`summoning relationship research unavailable for ${attrs.summonableBy}`);
  const result = [...records].filter(isCreature).filter(c => {
    if (attrs.edition && c.edition !== attrs.edition || attrs.source && key(c.source.book) !== key(attrs.source)) return false;
    if (attrs.type && key(c.type.split(' (')[0]!) !== key(attrs.type)) return false;
    if (attrs.wildShapeLevel && (key(c.type) !== 'beast' || c.swarm)) return false;
    if (c.cr < min || c.cr > max || !swim && (c.speed.swim ?? 0) > 0 || !fly && (c.speed.fly ?? 0) > 0) return false;
    if (!attrs.summonableBy) return true;
    if (c.swarm) return false;
    return rules.some(r => r.ids?.includes(c.id.replace(/-srd51-2014$/, '')) ||
      r.types?.some(t => key(t) === key(c.type.split(' (')[0]!)) && c.cr <= (r.maxCR ?? Infinity));
  });
  return result.sort((a, b) => (attrs.groupBy?.toLowerCase() === 'cr' ? a.cr - b.cr : 0) || a.name.localeCompare(b.name, 'en'));
}
export function crLabel(cr: number): string { return cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr); }
