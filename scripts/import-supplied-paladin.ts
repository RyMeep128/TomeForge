import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadCatalog, toLegacyContent } from '../compiler/catalog-io.js';
import { Catalog, auditReferences } from '../compiler/catalog.js';
import { fingerprint } from '../compiler/catalog-enrich.js';
import { emptyContent, markUnknowns, validateCatalogRecord, type CatalogRecord } from '../compiler/catalog-schema.js';

// Full text is supplied by the user, stored outside version control, and never
// fetched by this importer. Publication metadata is not a claim of PDF review.
type Feature = [number, string, string, string | null];
interface Input {
  name: string; slug: string; book: string; bookCode: string;
  additionalSources?: string[]; introduction: string;
  tenetsHeading?: string; tenets?: string;
  spells: [number, string, string][];
  channelIntroduction: string;
  channelOptions: [string, string, string | null][];
  features: Feature[];
}
const inputPath = 'private/reference/paladin-subclasses-supplied.json';
const outputDir = 'private/content/supplied-paladin';
const provider = 'User-supplied Wikidot text';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const key = (s: string) => slug(s).replaceAll('-', '');
const inputText = await readFile(inputPath, 'utf8');
const inputs: Input[] = JSON.parse(inputText);
const existing = await loadCatalog({ privateRoots: ['private/content'] });
const parentId = 'paladin-class-srd51-2014';
if (existing.get(parentId).type !== 'class') throw new Error('Missing paladin class');
const generated: CatalogRecord[] = [];
const relation = (type: CatalogRecord['relationships'][number]['type'], targetId: string,
  conditions: CatalogRecord['relationships'][number]['conditions'] = []) => ({ type, targetId, conditions, external: false });

function resolveSpell(name: string): string {
  // The SRD omits the wizard's proper name; preserve the supplied table label.
  const lookupName = name === "Otiluke's Resilient Sphere" ? 'Resilient Sphere' : name;
  const candidates = [...existing.records.values()].filter(r => r.type === 'spell' &&
    [r.name, ...(r.aliases ?? [])].some(n => key(n) === key(lookupName)));
  // The project's explicit SRD/PHB equivalence can resolve named spell aliases.
  const srd = candidates.filter(r => r.source.book === 'SRD 5.1');
  if (srd.length === 1) return srd[0]!.id;
  const phb = candidates.filter(r => r.source.book === 'PHB-2014');
  if (phb.length === 1) return phb[0]!.id;
  if (candidates.length !== 1) throw new Error(`Unresolved or ambiguous spell ${name}: ${candidates.map(r => r.id)}`);
  return candidates[0]!.id;
}

function base(input: Input, id: string, name: string, type: 'subclass' | 'feature'): CatalogRecord {
  return {
    id, name, type, subtype: null, ruleset: '2014', schemaVersion: 1,
    source: { book: input.bookCode, bookCode: input.bookCode, pages: null, publisher: null, publicationYear: null },
    origin: 'official', author: null,
    license: { type: 'Proprietary; user-supplied private local transcription', redistributable: false },
    tags: ['paladin', 'user-supplied', 'wikidot'], aliases: [], relationships: [], replaces: null, replacedBy: null,
    status: { transcribed: true, reviewed: false, verified: false }, unknowns: {},
    enrichment: { version: 1, inputHash: hash(JSON.stringify(input)), verifiedFields: [], evidence: [] },
    provenance: {
      provider, upstreamId: `paladin:${input.slug}`, url: `https://dnd5e.wikidot.com/paladin:${input.slug}`,
      revision: hash(JSON.stringify(input)), inputFile: inputPath,
      license: 'Proprietary; user-supplied private local transcription', corrections: [],
      sourceTitle: input.book, additionalSourceTitles: input.additionalSources ?? [],
      method: 'Converted the text supplied in chat; Markdown headings, lists and spell tables added without changing wording.',
      reviewNote: 'Not checked against a sourcebook. Missing pages and unparsed mechanics remain unknown.'
    },
    transcription: null, sections: [], tables: [], content: emptyContent(type)
  } as unknown as CatalogRecord;
}

for (const input of inputs) {
  if (!input.name || !input.introduction || input.spells.length !== 5 ||
    input.spells.some((row, i) => row.length !== 3 || row[0] !== [3, 5, 9, 13, 17][i]) ||
    input.channelOptions.length !== 2 || input.features.map(f => f[0]).join() !== '7,15,20') {
    throw new Error(`Incomplete paladin input: ${input.name}`);
  }
  const id = `${slug(input.name)}-subclass-${input.bookCode.toLowerCase()}-2014`;
  const record = base(input, id, input.name, 'subclass');
  if (record.type !== 'subclass') throw new Error('Invalid record type');
  const refs: { level: number | null; featureId: string }[] = [];
  const sections: CatalogRecord['sections'] = [];
  function feature(level: number | null, name: string, body: string, activation: string | null = null, section = true) {
    const featureId = `${id}-feature-${level ?? 'unknown'}-${slug(name)}`;
    const f = base(input, featureId, name, 'feature');
    if (f.type !== 'feature') throw new Error('Invalid record type');
    Object.assign(f.content, { parentClassId: parentId, parentSubclassId: id, requiredLevel: level,
      activationType: activation, description: body });
    f.relationships = [relation('belongs_to', id)];
    generated.push(f);
    if (section) { refs.push({ level, featureId }); sections.push({ heading: name, depth: 4, markdown: body }); }
    return f;
  }
  if (input.tenets && input.tenetsHeading) feature(null, input.tenetsHeading, input.tenets);
  const caption = `${input.name} Spells`;
  const rows = input.spells.map(([level, ...names]) => [`${level}${level === 3 ? 'rd' : 'th'}`, names.join(', ')]);
  const markdown = `| Paladin Level | Spells |\n| --- | --- |\n${rows.map(row => `| ${row.join(' | ')} |`).join('\n')}`;
  record.tables = [{ caption, columns: ['Paladin Level', 'Spells'], rows, markdown }];
  const spellGrants = input.spells.map(([level, ...names]) => ({ level, spellIds: names.map(resolveSpell),
    alwaysPrepared: true, condition: { op: 'text' as const, text: 'Oath Spells' } }));
  const oathSpells = feature(3, 'Oath Spells', `You gain oath spells at the paladin levels listed.\n\n#### ${caption}\n\n${markdown}`);
  if (oathSpells.type === 'feature') oathSpells.content.grantedSpellIds = spellGrants.flatMap(g => g.spellIds);
  oathSpells.relationships.push(...spellGrants.flatMap(g => g.spellIds.map(spellId => relation('grants', spellId,
    [{ op: 'level', classId: parentId, minimum: g.level }]))));
  const channel = feature(3, 'Channel Divinity', input.channelIntroduction + '\n\n' +
    input.channelOptions.map(([name, body]) => `**${name}.** ${body}`).join('\n\n'));
  for (const [name, body, activation] of input.channelOptions) {
    const option = feature(3, name, body, activation, false);
    option.subtype = 'channel-divinity-option';
    if (option.type === 'feature') option.content.resource = { description: 'One use of Channel Divinity', amount: 1, ability: null, perLevel: false };
    channel.relationships.push(relation('grants', option.id));
  }
  for (const [level, name, body, activation] of input.features) feature(level, name, body, activation);
  Object.assign(record.content, { parentClassId: parentId, selectionLevel: 3, features: refs,
    spellGrants, expandedSpellList: [],
    description: input.introduction + '\n\n' + sections.map(s => `#### ${s.heading}\n\n${s.markdown}`).join('\n\n') });
  record.sections = sections;
  record.relationships = [relation('belongs_to', parentId), ...refs.map(f => relation('grants', f.featureId)),
    ...spellGrants.flatMap(g => g.spellIds.map(spellId => relation('grants', spellId,
      [{ op: 'level', classId: parentId, minimum: g.level }])))];
  generated.push(record);
}

const ids = new Set<string>();
for (const record of generated) {
  if (ids.has(record.id)) throw new Error(`Duplicate generated ID ${record.id}`);
  ids.add(record.id); markUnknowns(record); validateCatalogRecord(record, record.id);
  toLegacyContent(record);
  const previous = existing.records.get(record.id);
  if (previous && (previous.provenance?.provider !== provider || fingerprint(previous) !== fingerprint(record))) {
    throw new Error(`Refusing to overwrite an existing or edited record: ${record.id}`);
  }
}
const targets = new Map(existing.records);
for (const record of generated) targets.set(record.id, record);
const diagnostics = auditReferences(new Catalog(generated), targets);
if (diagnostics.length) throw new Error(JSON.stringify(diagnostics, null, 2));
await mkdir(outputDir, { recursive: true });
for (const record of generated) await writeFile(path.join(outputDir, `${record.id}.json`), JSON.stringify(record, null, 2) + '\n');
const loaded = await loadCatalog({ privateRoots: ['private/content'] });
for (const record of generated.filter(r => r.type === 'subclass')) {
  const selected = loaded.selectClass('Paladin', record.id, ['SRD 5.1', 'PHB-2014']);
  if (!selected.some(r => r.id === record.id)) throw new Error(`Subclass selection failed: ${record.id}`);
}
console.log(JSON.stringify({ subclasses: inputs.length, features: generated.length - inputs.length,
  spellGrants: inputs.length * 10, records: generated.length, outputDir,
  validation: 'Schema, internal references, full catalog load and Paladin selection passed',
  reviewStatus: 'Transcribed from supplied text; sourcebook review pending' }, null, 2));
