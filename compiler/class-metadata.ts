import { readFileSync } from 'node:fs';
import type { CatalogRecord } from './catalog-types.js';

interface SourceLocation { book: string; page: number }
interface ClassDefinition { key: string; name: string; selectionLevel: number; baseSources: SourceLocation[] }
interface SubclassDefinition { key: string; name: string; classKey: string; aliases: string[]; sources: SourceLocation[] }
interface ClassInventory {
  schemaVersion: 1; ruleset: '2014'; scope: string;
  classes: ClassDefinition[]; subclasses: SubclassDefinition[];
  expectedBySource: Record<string, number>;
  sources: { book: string; sourceHash: string; evidencePages: number[]; method: string }[];
}
const key = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
export const classInventory: ClassInventory = JSON.parse(readFileSync(new URL('../data/research/class-subclass-inventory.json', import.meta.url), 'utf8'));
if (classInventory.schemaVersion !== 1 || classInventory.ruleset !== '2014') throw new Error('Unsupported class metadata inventory');
const classes = new Map(classInventory.classes.map(c => [c.key, c]));
if (classes.size !== classInventory.classes.length) throw new Error('Duplicate class inventory keys');
const subclasses = new Map<string, SubclassDefinition>();
for (const entry of classInventory.subclasses) {
  if (!classes.has(entry.classKey)) throw new Error(`Unknown parent class for ${entry.name}`);
  for (const name of [entry.name, ...entry.aliases]) {
    const previous = subclasses.get(key(name));
    if (previous && previous !== entry) throw new Error(`Ambiguous subclass alias ${name}`);
    subclasses.set(key(name), entry);
  }
}
for (const [book, count] of Object.entries(classInventory.expectedBySource)) {
  if (classInventory.subclasses.filter(s => s.sources.some(source => source.book === book)).length !== count) throw new Error(`Truncated subclass inventory for ${book}`);
}
export function classDefinition(name: string) { return classInventory.classes.find(c => key(c.name) === key(name) || key(c.key) === key(name)); }
export function subclassDefinition(name: string, book?: string) {
  const result = subclasses.get(key(name)); return result && (!book || result.sources.some(s => s.book === book)) ? result : undefined;
}
export function parentClassName(record: CatalogRecord): string | undefined {
  if (record.origin !== 'official') return undefined;
  const definition = subclassDefinition(record.name, record.source.book);
  return definition && classes.get(definition.classKey)?.name;
}
export interface ClassCoverage {
  className: string; scope: string[]; classAvailable: boolean;
  expected: number | null; available: number; linked: number; complete: boolean;
  missing: { name: string; sources: SourceLocation[] }[];
  missingVersions: { name: string; source: SourceLocation }[];
  unlinked: { id: string; name: string; reason: string }[];
}
export function classCoverage(records: Map<string, CatalogRecord>, name: string, scope: string[]): ClassCoverage {
  const definition = classDefinition(name), wanted = definition?.key;
  const classAvailable = [...records.values()].some(r => r.type === 'class' && r.origin === 'official' && key(r.name) === key(definition?.name ?? name));
  const expected = definition ? classInventory.subclasses.filter(s => s.classKey === wanted && s.sources.some(source => scope.includes(source.book))) : [];
  const result: ClassCoverage = { className: definition?.name ?? name, scope, classAvailable, expected: definition ? expected.length : null,
    available: 0, linked: 0, complete: false, missing: [], missingVersions: [], unlinked: [] };
  for (const entry of expected) {
    const matches = [...records.values()].filter(r => r.type === 'subclass' && r.origin === 'official' && scope.includes(r.source.book) && subclassDefinition(r.name, r.source.book)?.key === entry.key);
    const linked = matches.filter(r => {
      if (r.type !== 'subclass' || !r.content.parentClassId) return false;
      const parent = records.get(r.content.parentClassId); return parent?.type === 'class' && classDefinition(parent.name)?.key === wanted;
    });
    if (matches.length) result.available++;
    else result.missing.push({ name: entry.name, sources: entry.sources.filter(s => scope.includes(s.book)) });
    if (linked.length) result.linked++;
    for (const record of matches.filter(r => !linked.includes(r))) result.unlinked.push({ id: record.id, name: record.name, reason: 'Transcribed subclass has no correct parent-class relationship' });
    for (const source of entry.sources.filter(s => scope.includes(s.book))) if (!matches.some(r => r.source.book === source.book)) result.missingVersions.push({ name: entry.name, source });
  }
  result.complete = definition !== undefined && classAvailable && result.missing.length === 0 && result.unlinked.length === 0 && result.missingVersions.length === 0;
  return result;
}
export function classCoverageMessage(coverage: ClassCoverage): string | undefined {
  if (coverage.expected === null) return `${coverage.className}: subclass coverage has not been inventoried.`;
  if (!coverage.missing.length && !coverage.unlinked.length && !coverage.missingVersions.length) return undefined;
  return `${coverage.className}: ${coverage.available} of ${coverage.expected} inventoried subclasses available for ${coverage.scope.join(', ')}.` +
    (coverage.missing.length ? ` Missing text: ${coverage.missing.map(s => s.name).join('; ')}.` : '') +
    (coverage.unlinked.length ? ` Metadata needs repair: ${coverage.unlinked.map(s => s.name).join('; ')}.` : '') +
    (!coverage.missing.length && coverage.missingVersions.length ? ` ${coverage.missingVersions.length} publication version(s) are not transcribed.` : '');
}
