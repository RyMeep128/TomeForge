import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadCatalog, toLegacyContent } from '../compiler/catalog-io.js';
import { Catalog, auditReferences } from '../compiler/catalog.js';
import { fingerprint } from '../compiler/catalog-enrich.js';
import { emptyContent, markUnknowns, validateCatalogRecord, type CatalogRecord } from '../compiler/catalog-schema.js';

// Source text stays in the private library. This conversion does not assert
// sourcebook review, fill missing tables, or replace reviewed transcriptions.
interface Feature { level: number | null; name: string; description: string }
interface Input {
  name: string; slug: string; bookCode: string; book: string;
  introduction: string; features: Feature[]; notes: string[];
}
const inputPath = 'private/reference/barbarian-supplied.json';
const outputDir = 'private/content/supplied-barbarian';
const input = JSON.parse(await readFile(inputPath, 'utf8')) as {
  subclasses: Input[]; barbarian: { features: (Feature & { optional: boolean; bookCode: string })[] };
};
const provider = 'User-supplied Wikidot text';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const existing = await loadCatalog({ privateRoots: ['private/content'] });
const parentId = 'barbarian-class-srd51-2014';
if (existing.get(parentId).type !== 'class') throw new Error('Missing Barbarian class');
const generated: CatalogRecord[] = [];
const reused: string[] = [];
const subclassIds: string[] = [];
const relation = (type: CatalogRecord['relationships'][number]['type'], targetId: string) =>
  ({ type, targetId, conditions: [], external: false });

function base(source: Input, id: string, name: string, type: 'subclass' | 'feature'): CatalogRecord {
  return {
    id, name, type, subtype: null, ruleset: '2014', schemaVersion: 1,
    source: { book: source.bookCode, bookCode: source.bookCode, pages: null, publisher: null, publicationYear: null },
    origin: 'official', author: null,
    license: { type: 'Proprietary; user-supplied private local transcription', redistributable: false },
    tags: ['barbarian', 'user-supplied', 'wikidot'], aliases: [], relationships: [], replaces: null, replacedBy: null,
    status: { transcribed: true, reviewed: false, verified: false }, unknowns: {},
    enrichment: { version: 1, inputHash: hash(JSON.stringify(source)), verifiedFields: [], evidence: [] },
    provenance: {
      provider, upstreamId: `barbarian${source.slug ? ':' + source.slug : ''}`,
      url: `https://dnd5e.wikidot.com/barbarian${source.slug ? ':' + source.slug : ''}`,
      revision: hash(JSON.stringify(source)), inputFile: inputPath, sourceTitle: source.book,
      license: 'Proprietary; user-supplied private local transcription', corrections: [],
      method: 'Converted supplied text; restored attachment feature headings and normalized Markdown formatting.',
      reviewNote: 'Not checked against a sourcebook. Missing tables/pages remain unextracted.', notes: source.notes
    },
    transcription: null, sections: [], tables: [], content: emptyContent(type)
  } as unknown as CatalogRecord;
}

function tables(text: string): CatalogRecord['tables'] {
  return [...text.matchAll(/^\|[^\n]+\|\n\|[ :|\-]+\|\n(?:\|[^\n]+\|(?:\n|$))+/gm)].map(match => {
    const rows = match[0].trim().split('\n').map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
    return { caption: 'Wild Magic', columns: rows[0]!, rows: rows.slice(2), markdown: match[0].trim() };
  });
}

function feature(source: Input, id: string, f: Feature, subclassId: string | null) {
  const record = base(source, id, f.name, 'feature');
  if (record.type !== 'feature') throw new Error('Invalid feature');
  Object.assign(record.content, { parentClassId: parentId, parentSubclassId: subclassId,
    requiredLevel: f.level, description: f.description });
  record.relationships = [relation('belongs_to', subclassId ?? parentId)];
  record.tables = tables(f.description);
  generated.push(record);
  return record;
}

if (input.subclasses.length !== 9 || new Set(input.subclasses.map(s => s.slug)).size !== 9) {
  throw new Error('Expected nine distinct supplied Barbarian subclasses');
}
for (const source of input.subclasses) {
  if (!source.introduction || source.features.some(f => !f.name || !f.description) ||
      ![3, 6, 10, 14].every(level => source.features.some(f => f.level === level))) {
    throw new Error(`Incomplete subclass: ${source.name}`);
  }
  const code = source.bookCode === 'PHB-2014' ? 'phb' : source.bookCode.toLowerCase();
  const id = `${slug(source.name)}-subclass-${code}-2014`;
  subclassIds.push(id);
  const previous = existing.records.get(id);
  if (previous && previous.provenance?.provider !== provider) {
    if (previous.type !== 'subclass' || !previous.status.reviewed) throw new Error(`Unreviewed conflicting record ${id}`);
    reused.push(id);
    continue;
  }
  const record = base(source, id, source.name, 'subclass');
  if (record.type !== 'subclass') throw new Error('Invalid subclass');
  const refs = source.features.map(f => {
    const featureId = `${id}-feature-${f.level ?? 'unknown'}-${slug(f.name)}`;
    feature(source, featureId, f, id);
    return { level: f.level, featureId };
  });
  record.sections = source.features.map(f => ({ heading: f.name, depth: 4, markdown: f.description }));
  record.tables = source.features.flatMap(f => tables(f.description));
  Object.assign(record.content, { parentClassId: parentId, selectionLevel: 3, features: refs,
    description: source.introduction + '\n\n' + record.sections.map(s => `#### ${s.heading}\n\n${s.markdown}`).join('\n\n') });
  record.relationships = [relation('belongs_to', parentId), ...refs.map(f => relation('grants', f.featureId))];
  generated.push(record);
}

for (const f of input.barbarian.features.filter(f => f.optional)) {
  const id = `barbarian-class-tcoe-2014-feature-${f.level}-${slug(f.name)}`;
  const previous = existing.records.get(id);
  if (previous && previous.provenance?.provider !== provider) throw new Error(`Conflicting optional feature ${id}`);
  const source: Input = { name: 'Barbarian', slug: '', bookCode: f.bookCode,
    book: "Tasha's Cauldron of Everything", introduction: '', features: [f], notes: ['Optional class feature.'] };
  const record = feature(source, id, f, null);
  record.subtype = 'optional-class-feature';
  record.tags!.push('optional');
}

const ids = new Set<string>();
for (const record of generated) {
  if (ids.has(record.id)) throw new Error(`Duplicate ID ${record.id}`);
  ids.add(record.id); markUnknowns(record); validateCatalogRecord(record, record.id); toLegacyContent(record);
  const previous = existing.records.get(record.id);
  if (previous && (previous.provenance?.provider !== provider || fingerprint(previous) !== fingerprint(record))) {
    throw new Error(`Refusing to overwrite existing or edited record ${record.id}`);
  }
}
const targets = new Map(existing.records);
for (const record of generated) targets.set(record.id, record);
const diagnostics = auditReferences(new Catalog(generated), targets);
if (diagnostics.length) throw new Error(JSON.stringify(diagnostics, null, 2));
await mkdir(outputDir, { recursive: true });
for (const record of generated) await writeFile(path.join(outputDir, `${record.id}.json`), JSON.stringify(record, null, 2) + '\n');
const loaded = await loadCatalog({ privateRoots: ['private/content'] });
for (const id of subclassIds) {
  if (!loaded.selectClass('Barbarian', id, ['SRD 5.1', 'PHB-2014']).some(r => r.id === id)) {
    throw new Error(`Subclass selection failed: ${id}`);
  }
}
const wild = generated.find(r => r.type === 'subclass' && r.name === 'Path of Wild Magic');
if (wild?.tables[0]?.rows.map(row => row[0]).join() !== '1,2,3,4,5,6,7,8') throw new Error('Incomplete Wild Magic table');
console.log(JSON.stringify({ suppliedSubclasses: subclassIds.length, reusedReviewedSubclasses: reused,
  importedSubclasses: generated.filter(r => r.type === 'subclass').length,
  features: generated.filter(r => r.type === 'feature').length, records: generated.length, outputDir,
  validation: 'Schema, references, renderer conversion, full catalog load, nine subclass selections and eight Wild Magic results passed',
  reviewStatus: 'New records transcribed; sourcebook review pending' }, null, 2));
