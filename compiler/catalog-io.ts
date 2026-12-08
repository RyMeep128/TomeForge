import path from 'node:path';
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { ROOT, jsonFiles, readJson } from './files.js';
import { validateContent, type Content } from './model.js';
import { applySourceReview, loadSourceReviews } from './review.js';
import { normalizeRecord, enrichLibrary, fingerprint } from './catalog-enrich.js';
import { markUnknowns, validateCatalogRecord, type CatalogRecord } from './catalog-schema.js';
import { Catalog, auditReferences, type SummoningRule } from './catalog.js';
import { classInventory } from './class-metadata.js';
import { readSubclassBundles, renderHomebrewSubclass } from './homebrew-subclasses.js';

export interface CatalogOptions { root?: string; privateRoots?: string[]; homebrewDirectory?:string }
interface SourceRecord { record: CatalogRecord; raw: unknown; file: string; private: boolean }
async function optionalFiles(dir: string) {
  try { return await jsonFiles(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
}
async function sourceRecords(options: CatalogOptions): Promise<SourceRecord[]> {
  const root = options.root ?? ROOT, reviews = await loadSourceReviews(root, !!options.privateRoots?.length), result: SourceRecord[] = [];
  for (const [directory, origin, isPrivate] of [
    ['library/imported', 'official', false], ['library/custom', 'homebrew', false], ['library/homebrew', 'homebrew', false],
    ...(options.privateRoots ?? []).map(dir => [dir, 'official', true]),
  ] as [string, CatalogRecord['origin'], boolean][]) {
    for (const file of await optionalFiles(path.resolve(root, directory))) {
      const raw: any = await readJson(file);
      const record = raw.schemaVersion === undefined
        ? normalizeRecord(validateContent(applySourceReview(validateContent(raw, file), reviews), file), origin)
        : validateCatalogRecord(raw, file);
      if (!isPrivate && record.license.redistributable === false) throw new Error(`${file}: nonredistributable content must use a private root`);
      result.push({ record, raw, file, private: isPrivate });
    }
  }
  if(options.privateRoots?.length&&(options.homebrewDirectory||options.privateRoots.some(dir=>path.resolve(root,dir)===path.resolve(root,'private/content')))){
    const directory=options.homebrewDirectory??path.join(root,'private/homebrew/subclasses');
    for(const bundle of await readSubclassBundles(directory))for(const record of [bundle.subclass,...bundle.features])result.push({record,raw:record,file:path.join(directory,`${bundle.subclass.id}.json`),private:true});
  }
  return result;
}
export interface EnrichmentOverlay {
  sourceHash: string;
  inputHash: string;
  content?: Record<string, unknown>;
  metadata?: Partial<Pick<CatalogRecord, 'aliases' | 'tags' | 'relationships' | 'replaces' | 'replacedBy' | 'origin' | 'author'>>;
  unknowns?: CatalogRecord['unknowns'];
  evidence?: CatalogRecord['enrichment']['evidence'];
}
async function applyOverlays(records: Map<string, CatalogRecord>, options: CatalogOptions) {
  const root = options.root ?? ROOT, seen = new Set<string>();
  for (const file of ['data/research/metadata-overlays.json', ...(options.privateRoots?.length ? ['private/reference/metadata-overlays.json'] : [])]) {
    let overlays: Record<string, EnrichmentOverlay>;
    try { overlays = await readJson(path.join(root, file)); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; throw e; }
    for (const [id, overlay] of Object.entries(overlays)) {
      if (!overlay || typeof overlay !== 'object' || Array.isArray(overlay) || Object.keys(overlay).some(k => !['sourceHash','inputHash','content','metadata','unknowns','evidence'].includes(k))) throw new Error(`${file}: invalid metadata overlay for ${id}`);
      if (overlay.metadata && Object.keys(overlay.metadata).some(k => !['aliases','tags','relationships','replaces','replacedBy','origin','author'].includes(k))) throw new Error(`${id}: overlay cannot replace identity, source, or review state`);
      if (seen.has(id)) throw new Error(`duplicate metadata overlay ${id}`); seen.add(id);
      const record = records.get(id); if (!record) throw new Error(`${file}: unknown metadata overlay record ${id}`);
      if (record.enrichment.inputHash !== overlay.inputHash || record.provenance?.revision !== overlay.sourceHash) throw new Error(`${id}: stale metadata overlay; source or transcription changed`);
      Object.assign(record.content, overlay.content); Object.assign(record, overlay.metadata);
      if (record.transcription && record.content.description !== (record.transcription.body ?? record.transcription.description ?? '')) throw new Error(`${id}: prose corrections must use transcription overrides, not metadata overlays`);
      Object.assign(record.unknowns, overlay.unknowns); markUnknowns(record);
      for (const evidence of overlay.evidence ?? []) {
        if (evidence.sourceHash !== overlay.sourceHash) throw new Error(`${id}: metadata evidence source mismatch`);
        record.enrichment.evidence.push(evidence); record.enrichment.verifiedFields.push(evidence.field);
      }
      record.status.verified = !Object.values(record.unknowns).includes('not_extracted') &&
        ['content','source','origin','license'].every(field => record.enrichment.verifiedFields.includes(field));
      validateCatalogRecord(record, id);
    }
  }
}
async function buildCatalog(options: CatalogOptions) {
  const sources = await sourceRecords(options);
  // Native v1 records already contain authored features; enrich only legacy records.
  const legacy = sources.filter(s => (s.raw as any).schemaVersion === undefined);
  const records = enrichLibrary(legacy.map(s => s.record));
  for (const s of sources.filter(s => (s.raw as any).schemaVersion !== undefined)) {
    if (records.has(s.record.id)) throw new Error(`duplicate id ${s.record.id}`); records.set(s.record.id, s.record);
  }
  await applyOverlays(records, options);
  let summoning: SummoningRule[] = [];
  try { summoning = (await readJson<{ summoning: SummoningRule[] }>(path.join(options.root ?? ROOT, 'data/research/druid-relations.json'))).summoning ?? []; }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  let scope: string[] | undefined;
  if (options.privateRoots?.length) {
    try {
      const registry = await readJson<Record<string, unknown>>(path.join(options.root ?? ROOT, 'sourcebooks/registry.local.json'));
      scope = ['SRD 5.1', ...Object.keys(registry)].filter(book => book in classInventory.expectedBySource);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  }
  const catalog = new Catalog(records.values(), summoning, scope), diagnostics = auditReferences(catalog);
  const errors = diagnostics.filter(d => d.severity === 'error');
  if (errors.length) throw new Error(errors.map(e => `${e.recordId}: ${e.message}`).join('\n'));
  return { catalog, sources };
}
/** Build a fresh catalog from source records and hash-bound metadata overlays.
 * Materialized snapshots are exports, never a stale cache used by queries. */
export async function loadCatalog(options: CatalogOptions = {}): Promise<Catalog> { return (await buildCatalog(options)).catalog; }

export function metadataReport(catalog: Catalog) {
  const groups: Record<string, { records: number; transcribed: number; reviewed: number; verified: number; unextractedFields: number; unknownFields: number }> = {};
  const unextracted: Record<string, { count: number; exampleIds: string[] }> = {};
  for (const r of catalog.records.values()) {
    const group = groups[`${r.source.book}/${r.type}`] ??= { records: 0, transcribed: 0, reviewed: 0, verified: 0, unextractedFields: 0, unknownFields: 0 };
    group.records++; group.transcribed += Number(r.status.transcribed); group.reviewed += Number(r.status.reviewed); group.verified += Number(r.status.verified);
    group.unextractedFields += Object.values(r.unknowns).filter(v => v === 'not_extracted').length; group.unknownFields += Object.keys(r.unknowns).length;
    for (const [field, reason] of Object.entries(r.unknowns)) if (reason === 'not_extracted') {
      const entry = unextracted[`${r.type}/${field}`] ??= { count: 0, exampleIds: [] };
      entry.count++; if (entry.exampleIds.length < 3) entry.exampleIds.push(r.id);
    }
  }
  const diagnostics = auditReferences(catalog);
  const subclassCoverage = catalog.inventoryCoverage();
  return { schemaVersion: 1, records: catalog.records.size, groups, diagnostics,
    subclassCoverage,
    extractionBacklog: Object.fromEntries(Object.entries(unextracted).sort((a,b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))),
    complete: [...catalog.records.values()].every(r => r.status.reviewed && r.status.verified) && !diagnostics.length && subclassCoverage.complete };
}
export async function materializeCatalog(options: CatalogOptions & { dryRun?: boolean } = {}) {
  const root = options.root ?? ROOT, { catalog, sources } = await buildCatalog(options);
  const publicCatalog = options.privateRoots?.length ? (await buildCatalog({ root })).catalog : catalog;
  const previousEntries = new Map<string, { file: string; outputHash: string }>();
  for (const file of ['output/audit/metadata.json', 'output/audit/metadata-private.json', 'library/catalog.manifest.json', 'private/catalog.manifest.json']) {
    try {
      const manifest = await readJson<{ entries: { file: string; outputHash: string }[] }>(path.join(root, file));
      for (const entry of manifest.entries) previousEntries.set(entry.file, entry);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  }
  const privateIds = new Set(sources.filter(s => s.private).map(s => s.record.id));
  const publicIds = new Set(sources.filter(s => !s.private).map(s => s.record.id));
  const privateRecord = (record: CatalogRecord, visited = new Set<string>()): boolean => {
    if (privateIds.has(record.id)) return true;
    if (publicIds.has(record.id)) return false;
    if (visited.has(record.id)) return false; visited.add(record.id);
    return record.relationships.filter(r => r.type === 'belongs_to').some(r => {
      const parent = catalog.records.get(r.targetId); return parent ? privateRecord(parent, visited) : false;
    });
  };
  const entries: { file: string; inputHash: string | null; outputHash: string; changed: boolean }[] = [];
  const writes: { file: string; text: string; immutable?: boolean }[] = [];
  for (const combinedRecord of catalog.records.values()) {
    const isPrivate = privateRecord(combinedRecord);
    // A public-only graph must not depend on having private publications installed.
    const record = isPrivate ? combinedRecord : publicCatalog.get(combinedRecord.id);
    if (!isPrivate && record.license.redistributable !== true) {
      // Unconfirmed permission is not publication permission.
      throw new Error(`${record.id}: public catalog export requires confirmed redistribution permission`);
    }
    const file = path.join(root, isPrivate ? 'private/catalog' : 'library/catalog', `${record.id}.json`);
    const text = JSON.stringify(record, null, 2) + '\n';
    const previous = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e; });
    const relative = path.relative(root, file).replaceAll('\\', '/'), oldEntry = previousEntries.get(relative);
    if (previous && previous !== text && (!oldEntry || fingerprint(JSON.parse(previous)) !== oldEntry.outputHash)) throw new Error(`${relative}: generated snapshot was edited or has no ownership manifest; move corrections into metadata overlays`);
    entries.push({ file: path.relative(root, file).replaceAll('\\', '/'), inputHash: record.enrichment.inputHash, outputHash: fingerprint(record), changed: previous !== text });
    if (previous !== text) writes.push({ file, text });
  }
  for (const source of sources) {
    const hash = fingerprint(source.raw), rawFile = path.join(root, source.private ? 'private/raw/transcriptions' : 'data/raw/transcriptions', `${source.record.id}-${hash}.json`);
    try {
      const saved = JSON.parse(await readFile(rawFile, 'utf8'));
      if (fingerprint(saved) !== hash) throw new Error(`${rawFile}: immutable transcription snapshot was modified`);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; writes.push({ file: rawFile, text: JSON.stringify(source.raw, null, 2) + '\n', immutable: true }); }
  }
  const report = metadataReport(catalog), manifest = { schemaVersion: 1, entries, report };
  const outputs = new Set(entries.map(e => e.file)), obsolete: string[] = [];
  for (const entry of previousEntries.values()) {
    if (outputs.has(entry.file) || !options.privateRoots?.length && entry.file.startsWith('private/')) continue;
    const absolute = path.resolve(root, entry.file), relative = path.relative(root, absolute).replaceAll('\\', '/');
    if (!/^(library|private)\/catalog\/[a-z0-9-]+\.json$/.test(relative)) throw new Error(`unsafe generated snapshot path ${entry.file}`);
    try {
      const saved = await readJson(absolute);
      if (fingerprint(saved) !== entry.outputHash) throw new Error(`${entry.file}: obsolete generated snapshot was edited`);
      obsolete.push(absolute);
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  }
  if (!options.dryRun) {
    // Validate the entire library before staging any output. Per-file replacement is atomic.
    const staged: { temp: string; file: string }[] = [];
    try {
      for (const write of writes) {
        await mkdir(path.dirname(write.file), { recursive: true });
        const temp = `${write.file}.${process.pid}.stage`; await writeFile(temp, write.text); staged.push({ temp, file: write.file });
      }
      for (const { temp, file } of staged) await rename(temp, file);
      for (const file of obsolete) await rm(file);
    } finally { for (const { temp } of staged) await rm(temp, { force: true }); }
    const output = path.join(root, 'output/audit'); await mkdir(output, { recursive: true });
    await writeFile(path.join(output, options.privateRoots?.length ? 'metadata-private.json' : 'metadata.json'), JSON.stringify(manifest, null, 2) + '\n');
    // Persist ownership outside ignored output/, so a fresh checkout can safely migrate.
    await mkdir(path.join(root, 'library'), { recursive: true });
    await writeFile(path.join(root, 'library/catalog.manifest.json'), JSON.stringify({ schemaVersion: 1, entries: entries.filter(e => e.file.startsWith('library/')) }, null, 2) + '\n');
    if (options.privateRoots?.length) {
      await mkdir(path.join(root, 'private'), { recursive: true });
      await writeFile(path.join(root, 'private/catalog.manifest.json'), JSON.stringify({ schemaVersion: 1, entries: entries.filter(e => e.file.startsWith('private/')) }, null, 2) + '\n');
    }
  }
  return manifest;
}

/** Bridge existing publishing components to the new catalog without changing IDs. */
function legacyContent(record: CatalogRecord, related?:ReadonlyMap<string,CatalogRecord>): Content {
  if (record.transcription) {
    const original = validateContent(record.transcription, record.id);
    if (record.type === 'subclass' && original.kind === 'rules') return validateContent({ ...original, kind: 'subclass' }, record.id);
    return original;
  }
  const c: any = record.content;
  const kind = ({ rule: 'rules', introduction: 'rules', condition: 'rules', language: 'rules', subrace: 'race', species: 'race', tool: 'equipment', vehicle: 'equipment', weapon: 'equipment', armor: 'equipment', table: 'rules', feature: 'rules', magic_item: 'magic-item' } as Record<string, string>)[record.type] ?? record.type;
  const legacy: any = { id: record.id, name: record.name, edition: '2014', kind, body: record.content.description,
    source: { book: record.source.book || 'Homebrew', ...(record.source.pages?.length ? { page: record.source.pages[0] } : {}) },
    reviewStatus: record.status.reviewed ? 'reviewed' : 'transcribed', provenance: {
      provider: record.author ?? 'Homebrew', upstreamId: record.id, url: 'local:homebrew', revision: fingerprint(record.content), license: record.license.type ?? 'Unspecified', corrections: [], ...record.provenance,
    } };
  if(record.type==='subclass'&&record.origin==='homebrew'&&related)legacy.body=renderHomebrewSubclass(record,related);
  if (record.type === 'spell') Object.assign(legacy, { ...c, description: c.description, classes: [], higherLevel: c.higherLevelDescription ?? '',
    components: { verbal: c.components?.verbal, somatic: c.components?.somatic, material: c.components?.material, description: c.components?.materialDescription ?? '' } });
  if (record.type === 'creature') Object.assign(legacy, { size: c.size, type: c.creatureType, alignment: c.alignment, cr: c.challengeRating,
    armorClass: c.armorClass?.value, armorDetail: c.armorClass?.description, hitPoints: c.hitPoints?.average, hitDice: c.hitPoints?.dice,
    speed: Object.fromEntries(Object.entries(c.speed ?? {}).filter(([, v]) => v !== null)), hover: c.hover ?? false,
    abilities: c.abilityScores, saves: c.savingThrows ?? {}, skills: c.skills ?? {}, defenses: [], senses: c.senses?.description ?? '', languages: c.languages?.join(', ') ?? '', description: c.description,
    legendaryDescription: '', traits: c.traits ?? [], actions: Object.entries({ actions: 'ACTION', bonusActions: 'BONUS_ACTION', reactions: 'REACTION', legendaryActions: 'LEGENDARY_ACTION', lairActions: 'LAIR_ACTION' })
      .flatMap(([field, section]) => (c[field] ?? []).map((a: any, order: number) => ({ ...a, section, order, attacks: [] }))) });
  if (record.type === 'magic_item') Object.assign(legacy, { category: c.itemType, rarity: c.rarity,
    attunement: { required: c.requiresAttunement, requirement: c.attunementRequirements?.map((e: any) => e.op === 'text' ? e.text : JSON.stringify(e)).join('; ') ?? '' },
    aliases: record.aliases ?? [], reprints: [], srd51Status: 'NON-SRD' });
  return validateContent(legacy, record.id);
}

/** Derive homebrew spell access from the catalog visible to this caller. */
export function toLegacyContent(record:CatalogRecord,related?:ReadonlyMap<string,CatalogRecord>):Content{
 const content={...legacyContent(record,related)};
 if(record.pageReferences)content.pageReferences=record.pageReferences as unknown as import('./references.js').PageReference[];
 if(record.type!=='spell'||!related||!('classes' in content))return content;
 const spell=content as import('./model.js').Spell;
 const availability=[...(spell.availability??spell.classes.map(className=>({class:className,kind:'base' as const})))];
 for(const subclass of related.values()){
   if(subclass.type!=='subclass'||subclass.origin!=='homebrew')continue;
   if(!subclass.content.spellGrants?.some(g=>g.spellIds.includes(record.id))&&!subclass.content.expandedSpellList?.includes(record.id))continue;
   const parent=related.get(subclass.content.parentClassId??'');if(parent?.type!=='class')continue;
   if(availability.some(a=>a.class===parent.name&&a.kind==='base'))continue;
   if(!availability.some(a=>a.class===parent.name&&a.kind==='subclass'&&a.grant===subclass.name))availability.push({class:parent.name,kind:'subclass',grant:subclass.name});
 }
 return {...spell,availability};
}
