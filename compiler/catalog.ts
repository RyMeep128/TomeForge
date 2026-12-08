import { validateCatalogRecord, type CatalogRecord, type Expression } from './catalog-schema.js';
import { key } from './catalog-enrich.js';
import { classCoverage, classInventory, subclassDefinition, classDefinition } from './class-metadata.js';
export type Diagnostic = { recordId: string; field: string; message: string; severity: 'error' | 'warning' };
export type Eligibility = { result: 'eligible' | 'ineligible' | 'undetermined'; conditions: string[] };
export interface Query {
  search?: string;
  filters?: Record<string, string | number | boolean | (string | number | boolean)[]>;
  sortBy?: string;
  descending?: boolean;
}
export interface SummoningRule { id: string; name: string; class: string; types?: string[]; maxCR?: number; ids?: string[]; note?: string }
const fieldValue = (r: CatalogRecord, path: string): any => path.split('.').reduce((value: any, key) => value?.[key], r);
export class Catalog {
  readonly records = new Map<string, CatalogRecord>();
  readonly coverageSources: string[];
  constructor(records: Iterable<CatalogRecord>, readonly summoningRules: SummoningRule[] = [], coverageSources?: string[]) {
    for (const r of records) {
      validateCatalogRecord(r, r.id);
      if (this.records.has(r.id)) throw new Error(`duplicate id ${r.id}`);
      this.records.set(r.id, r);
    }
    this.coverageSources = [...new Set(coverageSources ?? [...this.records.values()].filter(r => r.origin === 'official').map(r => r.source.book))].filter(book => book in classInventory.expectedBySource);
  }
  classCoverage(name: string) { return classCoverage(this.records, name, this.coverageSources); }
  inventoryCoverage() {
    const classes = classInventory.classes.filter(c => c.baseSources.some(s => this.coverageSources.includes(s.book)) || classInventory.subclasses.some(s => s.classKey === c.key && s.sources.some(source => this.coverageSources.includes(source.book))))
      .map(c => this.classCoverage(c.name));
    const unclassified = [...this.records.values()].filter(r => r.type === 'subclass' && r.origin === 'official' && !r.content.parentClassId).map(r => ({ id: r.id, name: r.name, source: r.source.book }));
    return { scope: this.coverageSources, classes, unclassified, expected: classes.reduce((n,c) => n + (c.expected ?? 0),0), available: classes.reduce((n,c) => n+c.available,0),
      complete: classes.length > 0 && classes.every(c => c.complete) && !unclassified.length };
  }
  summonCandidates(selector: string): { records: CatalogRecord[]; diagnostics: Diagnostic[]; conditions: string[] } {
    const selected = this.records.get(selector), wanted = selected?.name ?? selector;
    const rules = this.summoningRules.filter(r => key(r.id) === key(wanted) || key(r.name) === key(wanted) || key(r.class) === key(wanted));
    if (!rules.length) throw new Error(`Summoning relationship research unavailable for ${selector}`);
    const records: CatalogRecord[] = [], diagnostics: Diagnostic[] = [];
    for (const r of this.records.values()) {
      if (r.type !== 'creature' || r.content.swarm === true) continue;
      const c = r.content;
      const named = rules.some(rule => rule.ids?.some(id => r.id === id || r.id.replace(/-srd51-2014$/, '') === id || key(r.name) === key(id)));
      if (named) { records.push(r); continue; }
      const typed = rules.filter(rule => rule.types?.some(type => c.creatureType !== null && key(type) === key(c.creatureType)));
      if (!typed.length && c.creatureType !== null) continue;
      if (c.creatureType === null || c.challengeRating === null || c.swarm === null) {
        diagnostics.push({ recordId: r.id, field: 'content', severity: 'warning', message: 'Unknown creature facts; summoning candidate excluded' }); continue;
      }
      if (typed.some(rule => c.challengeRating! <= (rule.maxCR ?? Infinity))) records.push(r);
    }
    return { records: records.sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), diagnostics,
      conditions: [...new Set(['Candidates do not waive spell, slot-level, or campaign restrictions.', ...rules.map(r => r.note).filter((v): v is string => !!v)])] };
  }
  get(id: string): CatalogRecord {
    const record = this.records.get(id); if (!record) throw new Error(`unresolved record ${id}`); return record;
  }
  query(query: Query = {}): { records: CatalogRecord[]; diagnostics: Diagnostic[] } {
    const diagnostics: Diagnostic[] = [];
    const records = [...this.records.values()].filter(record => {
      if (query.search && ![record.name, ...(record.aliases ?? []), record.content.description].some(s => s.toLowerCase().includes(query.search!.toLowerCase()))) return false;
      return Object.entries(query.filters ?? {}).every(([field, wanted]) => {
        const actual = fieldValue(record, field);
        if (actual === null || actual === undefined) { diagnostics.push({ recordId: record.id, field, message: 'Unknown filter value; record excluded', severity: 'warning' }); return false; }
        const options = Array.isArray(wanted) ? wanted : [wanted], actuals = Array.isArray(actual) ? actual : [actual];
        return actuals.some(v => options.some(o => typeof o === 'string' && typeof v === 'string' ? o.toLowerCase() === v.toLowerCase() : o === v));
      });
    });
    const sort = query.sortBy ?? 'name';
    records.sort((a, b) => {
      const av = fieldValue(a, sort), bv = fieldValue(b, sort);
      if (av == null || bv == null) return av == null && bv == null ? a.id.localeCompare(b.id) : av == null ? 1 : -1;
      return ((typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'en')) * (query.descending ? -1 : 1)) || a.id.localeCompare(b.id);
    });
    return { records, diagnostics };
  }
  related(id: string, type?: CatalogRecord['relationships'][number]['type'], recursive = false): { records: CatalogRecord[]; diagnostics: Diagnostic[] } {
    const visited = new Set([id]), records: CatalogRecord[] = [], diagnostics: Diagnostic[] = [];
    const visit = (current: CatalogRecord) => {
      for (const relation of current.relationships.filter(r => !type || r.type === type)) {
        const target = this.records.get(relation.targetId);
        if (!target) { diagnostics.push({ recordId: current.id, field: 'relationships', message: `Unresolved ${relation.external ? 'external' : 'internal'} target ${relation.targetId}`, severity: relation.external ? 'warning' : 'error' }); continue; }
        if (visited.has(target.id)) continue;
        visited.add(target.id); records.push(target); if (recursive) visit(target);
      }
    };
    visit(this.get(id)); return { records, diagnostics };
  }
  variants(id: string): Set<string> {
    const result = new Set([id]), pending = [id];
    while (pending.length) {
      const next = pending.pop()!;
      for (const r of this.records.values()) for (const relation of r.relationships) {
        if (relation.type !== 'variant_of' || relation.external) continue;
        const other = r.id === next ? relation.targetId : relation.targetId === next ? r.id : undefined;
        if (other && this.records.has(other) && !result.has(other)) { result.add(other); pending.push(other); }
      }
    }
    return result;
  }
  resolveVersions(matches: CatalogRecord[], sourcePriority: string[] = []): CatalogRecord[] {
    if (!Array.isArray(sourcePriority) || sourcePriority.some(s => typeof s !== 'string' || !s.trim())) throw new Error('sourcePriority must be an array of nonempty publication names or codes');
    const remaining = new Map(matches.map(r => [r.id, r])), result: CatalogRecord[] = [];
    while (remaining.size) {
      const first = remaining.values().next().value!, variants = this.variants(first.id);
      // Equal display names alone never establish equivalence.
      const group = matches.filter(r => variants.has(r.id)); group.forEach(r => remaining.delete(r.id));
      if (group.length === 1) { result.push(first); continue; }
      const rank = (r: CatalogRecord) => { const n = sourcePriority.findIndex(s => s === r.source.book || s === r.source.bookCode); return n < 0 ? Infinity : n; };
      group.sort((a, b) => rank(a) - rank(b));
      if (rank(group[0]!) === Infinity || rank(group[0]!) === rank(group[1]!)) throw new Error(`Ambiguous source versions: ${group.map(r => r.id).join(', ')}; set sourcePriority or select an explicit id`);
      result.push(group[0]!);
    }
    return result;
  }
  selectClass(name: string, subclass: string | string[] = 'none', sourcePriority: string[] = [], includeHomebrew = false): CatalogRecord[] {
    if (Array.isArray(subclass)) {
      const parent = this.selectClass(name, 'none', sourcePriority, includeHomebrew)[0]!;
      const children = new Map<string, CatalogRecord>();
      for (const choice of subclass) {
        if (!choice.trim() || choice === 'all' || choice === 'none') throw new Error('Select individual subclasses by name or id');
        for (const child of this.selectClass(name, choice, sourcePriority, includeHomebrew).slice(1)) children.set(child.id, child);
      }
      return [parent, ...[...children.values()].sort((a,b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id))];
    }
    const classes = [...this.records.values()].filter(r => r.type === 'class' && r.origin === 'official' && (key(r.name) === key(name) || r.id === name || r.aliases?.some(a => key(a) === key(name))));
    if (!classes.length) throw new Error(`Unknown class ${name}`);
    const resolved = this.resolveVersions(classes, sourcePriority);
    if (resolved.length !== 1) throw new Error(`Ambiguous class ${name}: ${resolved.map(r => r.id).join(', ')}`);
    const parent = resolved[0]!, parentIds = this.variants(parent.id);
    if (subclass === 'none') return [parent];
    const candidates = [...this.records.values()].filter(r => r.type === 'subclass' && r.content.parentClassId && parentIds.has(r.content.parentClassId) &&
      (r.origin === 'official' || includeHomebrew && r.origin === 'homebrew') && (subclass === 'all' || r.id === subclass || key(r.name) === key(subclass) || r.aliases?.some(a => key(a) === key(subclass))));
    if (!candidates.length) throw new Error(`No available ${name} subclass matches ${subclass}`);
    const children = this.resolveVersions(candidates, sourcePriority).sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
    if (subclass !== 'all' && children.length !== 1) throw new Error(`Ambiguous subclass ${subclass}: ${children.map(r => r.id).join(', ')}`);
    for (const child of children) {
      const missing = auditReferences(new Catalog([child]), this.records).filter(d => d.severity === 'error');
      if (missing.length) throw new Error(missing.map(d => d.message).join('; '));
    }
    return [parent, ...children];
  }
}

export function auditReferences(catalog: Catalog, targets = catalog.records): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const r of catalog.records.values()) {
    if (r.type === 'subclass' && r.origin === 'official' && r.content.parentClassId) {
      const expected = subclassDefinition(r.name,r.source.book), parent = targets.get(r.content.parentClassId);
      if (expected && parent?.type === 'class' && classDefinition(parent.name)?.key !== expected.classKey) diagnostics.push({recordId:r.id,field:'content.parentClassId',severity:'error',message:`Source inventory assigns ${r.name} to ${expected.classKey}, not ${parent.name}`});
    }
    const external = new Set(r.relationships.filter(x => x.external).map(x => x.targetId));
    const check = (id: string, field: string) => {
      if (!targets.has(id)) diagnostics.push({ recordId: r.id, field, severity: external.has(id) ? 'warning' : 'error', message: `Unresolved ${external.has(id) ? 'external' : 'internal'} target ${id}` });
    };
    const walk = (v: any, path: string) => {
      if (!v || typeof v !== 'object') return;
      for (const [k, value] of Object.entries(v)) {
        if (typeof value === 'string' && /(?:Id)$/.test(k)) check(value, `${path}.${k}`);
        else if (Array.isArray(value) && /Ids$/.test(k)) for (const id of value) check(id as string, `${path}.${k}`);
        else walk(value, `${path}.${k}`);
      }
    };
    walk(r.content, 'content'); walk(r.relationships, 'relationships');
    for (const field of ['replaces', 'replacedBy'] as const) for (const id of r[field] ?? []) check(id, field);
    for (const relation of r.relationships) {
      const target = targets.get(relation.targetId);
      if (relation.type === 'belongs_to' && r.type === 'subclass' && target && target.type !== 'class') diagnostics.push({ recordId: r.id, field: 'relationships', severity: 'error', message: 'Subclass parent must be a class' });
    }
    const expected: Record<string, string[]> = { parentClassId: ['class'], parentSubclassId: ['subclass'], parentRaceId: ['race'], subclassIds: ['subclass'], subraceIds: ['subrace'], featureId: ['feature'], spellIds: ['spell'], grantedSpellIds: ['spell'], relatedCreatureIds: ['creature'], classIds: ['class'] };
    const checkTypes = (v: any, prefix: string) => {
      if (!v || typeof v !== 'object') return;
      for (const [field, value] of Object.entries(v)) {
        const types = expected[field];
        if (types) for (const id of Array.isArray(value) ? value : value ? [value] : []) {
          const target = targets.get(id as string);
          if (target && !types.includes(target.type)) diagnostics.push({ recordId: r.id, field: `${prefix}.${field}`, severity: 'error', message: `${field} must reference ${types.join('/')}, received ${target.type}` });
        }
        checkTypes(value, `${prefix}.${field}`);
      }
    };
    checkTypes(r.content, 'content');
  }
  const done = new Set<string>(), active = new Set<string>();
  const visit = (id: string) => {
    if (active.has(id)) { diagnostics.push({ recordId: id, field: 'relationships', severity: 'error', message: 'Cycle in belongs_to relationships' }); return; }
    if (done.has(id)) return;
    active.add(id);
    for (const edge of targets.get(id)?.relationships ?? []) if (edge.type === 'belongs_to' && !edge.external) visit(edge.targetId);
    active.delete(id); done.add(id);
  };
  for (const id of catalog.records.keys()) visit(id);
  return diagnostics;
}
export interface CharacterContext { level?: number; classLevels?: Record<string, number>; abilities?: Record<string, number>; recordIds?: string[] }
export function evaluatePrerequisite(expression: Expression, context: CharacterContext): Eligibility {
  const result = (state: Eligibility['result'], conditions: string[] = []): Eligibility => ({ result: state, conditions });
  if (expression.op === 'text') return result('undetermined', [expression.text]);
  if (expression.op === 'all' || expression.op === 'any') {
    const children = expression.conditions.map(e => evaluatePrerequisite(e, context));
    const states = children.map(c => c.result), all = expression.op === 'all';
    return result(all ? states.includes('ineligible') ? 'ineligible' : states.includes('undetermined') ? 'undetermined' : 'eligible'
      : states.includes('eligible') ? 'eligible' : states.includes('undetermined') ? 'undetermined' : 'ineligible', children.flatMap(c => c.conditions));
  }
  if (expression.op === 'record') return context.recordIds ? result(context.recordIds.includes(expression.targetId) ? 'eligible' : 'ineligible') : result('undetermined', [`Requires ${expression.targetId}`]);
  if (expression.op !== 'level' && expression.op !== 'ability') throw new Error('Unsupported prerequisite expression');
  const actual = expression.op === 'ability' ? context.abilities?.[expression.ability] : expression.classId ? context.classLevels?.[expression.classId] : context.level;
  return actual === undefined ? result('undetermined', ['Required character information is unknown']) : result(actual >= expression.minimum ? 'eligible' : 'ineligible');
}
export function wildShapeEligibility(record: CatalogRecord, options: { level: number; moon?: boolean; seen?: boolean; campaignAllowed?: boolean }): Eligibility {
  if (!Number.isInteger(options.level) || options.level < 1 || options.level > 20) throw new Error('Druid level must be 1-20');
  if (record.type !== 'creature') throw new Error(`${record.id}: Wild Shape requires a creature`);
  if (options.level < 2) return { result: 'ineligible', conditions: [] };
  const c = record.content, max = options.moon ? options.level < 6 ? 1 : Math.floor(options.level / 3) : options.level < 4 ? .25 : options.level < 8 ? .5 : 1;
  if (c.creatureType !== null && key(c.creatureType) !== 'beast' || c.swarm === true || c.challengeRating !== null && c.challengeRating > max ||
    options.level < 4 && c.speed?.swim != null && c.speed.swim > 0 || options.level < 8 && c.speed?.fly != null && c.speed.fly > 0 || options.seen === false || options.campaignAllowed === false) return { result: 'ineligible', conditions: [] };
  const conditions: string[] = [];
  if (c.creatureType === null || c.challengeRating === null || c.swarm === null || options.level < 4 && c.speed?.swim == null || options.level < 8 && c.speed?.fly == null) conditions.push('Required creature facts are unknown');
  if (options.seen === undefined) conditions.push('Druid must have seen this creature');
  if (options.campaignAllowed === undefined) conditions.push('Campaign approval is required');
  return { result: conditions.length ? 'undetermined' : 'eligible', conditions };
}
