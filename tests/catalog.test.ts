import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, access, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Catalog, auditReferences, evaluatePrerequisite, wildShapeEligibility } from '../compiler/catalog.js';
import { normalizeRecord, enrichLibrary, fingerprint, parsePrerequisite } from '../compiler/catalog-enrich.js';
import { emptyContent, markUnknowns, validateCatalogRecord, catalogTypes, type CatalogRecord } from '../compiler/catalog-schema.js';
import { loadCatalog, materializeCatalog, toLegacyContent } from '../compiler/catalog-io.js';
import { createHomebrewRecord } from '../compiler/homebrew.js';
import { loadContent, readText, ROOT } from '../compiler/files.js';
import { expandTokens } from '../compiler/compile.js';
import { scanSource } from '../compiler/document.js';

const library = await loadContent();
const publicCatalog = await loadCatalog();
const template = await readText(path.join(ROOT, 'templates/spell.md'));
const source = library.get('druid-class-srd51-2014')!;
function fixture(type: CatalogRecord['type'], id: string, name = id, content: Record<string, unknown> = {}) {
  const r = createHomebrewRecord({ type, name, author: 'Test author', description: 'Test description', content, license: { type: 'CC-BY-4.0', redistributable: true } });
  r.id = id; r.origin = 'official'; r.source.book = 'SRD 5.1'; r.source.bookCode = 'SRD51'; markUnknowns(r); return r;
}
function variants(a: CatalogRecord, b: CatalogRecord) {
  a.relationships.push({ type: 'variant_of', targetId: b.id, external: false, conditions: [] });
  b.relationships.push({ type: 'variant_of', targetId: a.id, external: false, conditions: [] });
}

test('all supported catalog types validate and unknowns never become false or empty', () => {
  for (const type of catalogTypes) {
    const record = fixture(type as CatalogRecord['type'], `test-${type.replaceAll('_', '-')}`);
    assert.equal(validateCatalogRecord(record), record);
    assert.equal(record.content.description, 'Test description');
  }
  const r = fixture('feat', 'unknown-feat');
  assert(r.type === 'feat');
  assert.equal(r.content.repeatable, null);
  r.content.repeatable = false;
  assert.throws(() => validateCatalogRecord(r), /must have a null value/);
  markUnknowns(r); assert.doesNotThrow(() => validateCatalogRecord(r));
  const bad = structuredClone(r) as any; bad.content.repeatable = 'false'; assert.throws(() => validateCatalogRecord(bad), /boolean/);
  bad.content.repeatable = null; bad.ruleset = '2024'; assert.throws(() => validateCatalogRecord(bad), /constant/);
  assert.throws(() => validateCatalogRecord({ ...r, schemaVersion: 2 }), /constant/);
});

test('normalization preserves reviewed transcription and original source evidence without approving extraction', () => {
  const record = normalizeRecord(source);
  assert.deepEqual(record.transcription, source);
  assert.equal(record.enrichment.inputHash, fingerprint(source));
  assert.deepEqual(record.transcription?.reviewEvidence, source.reviewEvidence);
  assert.equal(record.status.reviewed, true); assert.equal(record.status.verified, false);
  assert.deepEqual(toLegacyContent(record), source);
});

test('entire public library retains every legacy ID and resolves derived records', () => {
  for (const id of library.keys()) assert(publicCatalog.records.has(id), id);
  assert.equal(auditReferences(publicCatalog).filter(d => d.severity === 'error').length, 0);
  for (const type of ['feature','table','subrace','weapon','armor','tool','vehicle','condition','language']) assert([...publicCatalog.records.values()].some(r => r.type === type), type);
  const druid = publicCatalog.get(source.id);
  assert.equal(druid.type, 'class');
  if (druid.type === 'class') {
    assert.equal(druid.content.progressionTable?.length, 20);
    const improvements = druid.content.features?.filter(f => publicCatalog.get(f.featureId).name === 'Ability Score Improvement');
    assert.deepEqual(improvements?.map(f => f.level), [4, 8, 12, 16, 19]);
  }
  const elf = publicCatalog.get('elf-race-srd51-2014');
  if (elf.type === 'race') {
    assert(elf.content.subraceIds?.length);
    assert(!elf.content.traits?.some(f => publicCatalog.get(f.featureId).name === 'Elf Weapon Training'), 'subrace traits are not base racial traits');
  }
});

test('queries AND fields, OR values, support aliases and report unknown exclusions', () => {
  const a = fixture('feat', 'first', 'First', { repeatable: true }), b = fixture('feat', 'second', 'Second'), c = fixture('spell', 'third', 'Third');
  a.tags = ['nature']; a.aliases = ['Alias'];
  const catalog = new Catalog([a,b,c]);
  assert.deepEqual(catalog.query({ search: 'alias' }).records.map(r => r.id), ['first']);
  assert.deepEqual(catalog.query({ filters: { type: ['feat','spell'], tags: ['nature','combat'] } }).records.map(r => r.id), ['first']);
  const result = catalog.query({ filters: { type: 'feat', 'content.repeatable': true } });
  assert.deepEqual(result.records.map(r => r.id), ['first']); assert.equal(result.diagnostics.length, 1);
  assert.equal(catalog.query({ sortBy: 'name', descending: true }).records[0]?.id, 'third');
});

test('source priority resolves explicit variants and never merges merely matching names', () => {
  const a = fixture('class', 'druid-srd', 'Druid'), b = fixture('class', 'druid-phb', 'Druid'); b.source.book = 'PHB-2014'; b.source.bookCode = 'PHB';
  variants(a,b); const catalog = new Catalog([a,b]);
  assert.throws(() => catalog.selectClass('druid'), /Ambiguous source versions/);
  assert.equal(catalog.selectClass('druid','none',['PHB'])[0]?.id, b.id);
  assert.equal(catalog.selectClass('druid','none',['SRD51'])[0]?.id, a.id);
  a.relationships = []; b.relationships = [];
  assert.throws(() => new Catalog([a,b]).selectClass('druid','none',['PHB']), /Ambiguous class/);
});

test('class selection is official-only by default with explicit homebrew opt-in', () => {
  const parent = fixture('class', 'druid', 'Druid');
  const official = fixture('subclass', 'moon', 'Circle of the Moon', { parentClassId: parent.id });
  const custom = fixture('subclass', 'custom', 'Circle of the Hearth', { parentClassId: parent.id }); custom.origin = 'homebrew';
  const catalog = new Catalog([parent,official,custom]);
  assert.deepEqual(catalog.selectClass('druid','all').map(r => r.id), ['druid','moon']);
  assert.equal(catalog.selectClass('druid','all',[],true).length, 3);
  assert.deepEqual(catalog.selectClass('druid','circle-of-the-moon').map(r => r.id), ['druid','moon']);
  assert.throws(() => catalog.selectClass('druid','custom'), /No available/);
  assert.throws(() => catalog.selectClass('wizard'), /Unknown class/);
  assert.equal(toLegacyContent(custom).kind, 'subclass');
});

test('class selection includes only chosen subclasses and resolves each choice independently', () => {
  const parent=fixture('class','druid','Druid');
  const moon=fixture('subclass','moon','Circle of the Moon',{parentClassId:parent.id});
  const stars=fixture('subclass','stars','Circle of Stars',{parentClassId:parent.id});
  const land=fixture('subclass','land','Circle of the Land',{parentClassId:parent.id});
  const custom=fixture('subclass','custom','Circle of the Hearth',{parentClassId:parent.id});custom.origin='homebrew';
  const catalog=new Catalog([parent,moon,stars,land,custom]);
  assert.deepEqual(catalog.selectClass('Druid',['moon','Circle of Stars']).map(r=>r.id),['druid','stars','moon']);
  assert.deepEqual(catalog.selectClass('Druid',[]).map(r=>r.id),['druid']);
  assert.deepEqual(catalog.selectClass('Druid',['moon','Circle of the Moon']).map(r=>r.id),['druid','moon']);
  assert.throws(()=>catalog.selectClass('Druid',['moon','missing']),/No available/);
  assert.throws(()=>catalog.selectClass('Druid',['all']),/individual subclasses/);
  assert.throws(()=>catalog.selectClass('Druid',['moon','custom']),/No available/);
  assert.deepEqual(catalog.selectClass('Druid',['custom','moon'],[],true).map(r=>r.id),['druid','custom','moon']);
});

test('class component composes entries and keeps line diagnostics and existing id form', () => {
  const catalog = new Catalog([
    fixture('class', 'druid', 'Druid'), fixture('subclass', 'moon', 'Circle of the Moon', { parentClassId: 'druid' }),
  ]);
  const result = expandTokens(scanSource('<Class class="druid" subclass="all" />', 'test.brew'), new Map(), template, { catalog });
  assert.deepEqual(result.references.map(r => r.id), ['druid','moon']); assert(result.warnings.length);
  assert.throws(() => expandTokens(scanSource('\n<Class class="wizard" />', 'test.brew'), new Map(), template, { catalog }), /test.brew:2: Unknown class/);
  assert.throws(() => expandTokens(scanSource('<Class id="druid" class="druid" />', 'test.brew'), new Map(), template, { catalog }), /cannot be combined/);
  assert.throws(() => expandTokens(scanSource('<Class class="druid" includeHomebrew="yes" />', 'test.brew'), new Map(), template, { catalog }), /must be true or false/);
});

test('reference audit catches nested broken IDs, duplicate IDs and external research gaps', () => {
  const subclass = fixture('subclass', 'subclass', 'Subclass', { parentClassId: 'missing', features: [{ level: 2, featureId: 'missing-feature' }] });
  const diagnostics = auditReferences(new Catalog([subclass])); assert.equal(diagnostics.length, 2); assert(diagnostics.every(d => d.severity === 'error'));
  subclass.relationships.push({ type: 'requires', targetId: 'missing', conditions: [], external: true });
  assert(auditReferences(new Catalog([subclass])).some(d => d.severity === 'warning'));
  assert.throws(() => new Catalog([subclass,subclass]), /duplicate id/);
});

test('prerequisites evaluate known facts while preserving unhandled clauses', () => {
  const expression = parsePrerequisite('Strength 13 or Dexterity 13');
  assert.equal(evaluatePrerequisite(expression, { abilities: { strength: 10, dexterity: 14 } }).result, 'eligible');
  assert.equal(evaluatePrerequisite(expression, { abilities: { strength: 10, dexterity: 10 } }).result, 'ineligible');
  assert.equal(evaluatePrerequisite(expression, {}).result, 'undetermined');
  assert.equal(evaluatePrerequisite(parsePrerequisite('Ability to cast at least one spell'), {}).result, 'undetermined');
  const both = parsePrerequisite('Dexterity 13 and Wisdom 13');
  assert.equal(evaluatePrerequisite(both, { abilities: { dexterity: 14, wisdom: 10 } }).result, 'ineligible');
  assert.equal(evaluatePrerequisite(both, { abilities: { dexterity: 14, wisdom: 14 } }).result, 'eligible');
});

test('Wild Shape calculates CR, Moon, movement, swarm and campaign restrictions', () => {
  const creature = fixture('creature', 'beast', 'Beast', { creatureType: 'beast', challengeRating: .5, swarm: false,
    speed: { walk: 30, swim: 30, fly: 0, climb: 0, burrow: 0 } });
  const evaluate = (level: number, moon = false) => wildShapeEligibility(creature, { level, moon, seen: true, campaignAllowed: true }).result;
  assert.equal(evaluate(2), 'ineligible'); assert.equal(evaluate(4), 'eligible');
  assert.equal(wildShapeEligibility(creature, { level: 4 }).result, 'undetermined');
  if (creature.type !== 'creature') return;
  creature.content.speed!.swim = 0; creature.content.challengeRating = 2;
  assert.equal(evaluate(4, true), 'ineligible'); assert.equal(evaluate(6, true), 'eligible');
  creature.content.speed!.fly = 40; assert.equal(evaluate(6,true), 'ineligible'); assert.equal(evaluate(8,true), 'eligible');
  creature.content.swarm = true; assert.equal(evaluate(20,true), 'ineligible');
  creature.content.swarm = null; markUnknowns(creature); assert.equal(evaluate(20,true), 'undetermined');
  assert.throws(() => evaluate(21), /1-20/);
});

test('migration dry-run, repeatability, immutable raw copies, and stale overlays', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-metadata-'));
  const directory = path.join(root, 'library/imported'); await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'druid.json'), JSON.stringify(source));
  const dry = await materializeCatalog({ root, dryRun: true }); assert(dry.entries.length > 1);
  await assert.rejects(access(path.join(root, 'library/catalog')));
  const first = await materializeCatalog({ root }); assert(first.entries.every(e => e.changed));
  const second = await materializeCatalog({ root }); assert(second.entries.every(e => !e.changed));
  const catalog = await loadCatalog({ root }); assert.equal(catalog.get(source.id).id, source.id);
  const overlayDir = path.join(root, 'data/research'); await mkdir(overlayDir, { recursive: true });
  await writeFile(path.join(overlayDir, 'metadata-overlays.json'), JSON.stringify({ [source.id]: { sourceHash: 'stale', inputHash: 'stale', content: { hitDie: 12 } } }));
  await assert.rejects(materializeCatalog({ root }), /stale metadata overlay/);
  await writeFile(path.join(overlayDir, 'metadata-overlays.json'), '{}');
  const rawFile = path.join(root, 'data/raw/transcriptions', `${source.id}-${fingerprint(source)}.json`);
  await writeFile(rawFile, '{}'); await assert.rejects(materializeCatalog({ root }), /immutable transcription/);
});

test('migration keeps private source text and all derived descendants out of public snapshots', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-private-metadata-'));
  const dir = path.join(root, 'private/content'); await mkdir(dir, { recursive: true });
  const secret = { ...source, id: 'private-druid', source: { book: 'PHB-2014', page: 64 }, provenance: { ...source.provenance, license: 'Private use only' } };
  await writeFile(path.join(dir, 'druid.json'), JSON.stringify(secret));
  const report = await materializeCatalog({ root, privateRoots: ['private/content'] });
  assert(report.entries.length > 1); assert(report.entries.every(e => e.file.startsWith('private/catalog/')));
  assert.equal((await loadCatalog({ root })).records.size, 0);
  await assert.rejects(access(path.join(root, 'data/raw/transcriptions')));
});

test('enrichment never changes source records and extracts source-backed weapon facts', () => {
  const original = library.get('weapons-equipment-srd51-2014')!, before = structuredClone(original);
  const records = enrichLibrary([normalizeRecord(original)]);
  assert.deepEqual(original, before);
  const dagger = [...records.values()].find(r => r.type === 'weapon' && r.name === 'Dagger');
  assert(dagger && dagger.type === 'weapon'); assert.equal(dagger.content.costGP, 2);
  assert.equal(dagger.content.damageDice, '1d4'); assert.equal(dagger.content.normalRange, 20);
  assert.equal(dagger.content.mastery, null); assert.equal(dagger.unknowns['content.mastery'], 'not_applicable');
});

test('public exports remain independently resolvable when private publication variants are present', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-export-graph-'));
  await mkdir(path.join(root, 'library/imported'), { recursive: true });
  await mkdir(path.join(root, 'private/content'), { recursive: true });
  await writeFile(path.join(root, 'library/imported/druid.json'), JSON.stringify(source));
  const privateClass = { ...source, id: 'druid-class-phb-2014', source: { book: 'PHB-2014', page: 64 }, provenance: { ...source.provenance, license: 'Private use only' } };
  await writeFile(path.join(root, 'private/content/druid.json'), JSON.stringify(privateClass));
  await materializeCatalog({ root, privateRoots: ['private/content'] });
  const snapshot = validateCatalogRecord(JSON.parse(await readFile(path.join(root, `library/catalog/${source.id}.json`), 'utf8')));
  assert(!snapshot.relationships.some(r => r.targetId === privateClass.id));
  assert.equal(snapshot.id, source.id);
  assert.equal(auditReferences(new Catalog([snapshot, ...[...(await loadCatalog({ root })).records.values()].filter(r => r.id !== snapshot.id)])).length, 0);
});

test('persisted ownership protects exports after output cleanup and prunes obsolete records', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-catalog-ownership-'));
  await mkdir(path.join(root, 'library/imported'), { recursive: true });
  const sourceFile = path.join(root, 'library/imported/druid.json');
  await writeFile(sourceFile, JSON.stringify(source));
  const first = await materializeCatalog({ root });
  const featureFile = first.entries.find(e => e.file.includes('-feature-'))!.file;
  const newSource = { ...source, body: 'A shorter replacement transcription.' };
  await writeFile(sourceFile, JSON.stringify(newSource));
  await rm(path.join(root, 'output/audit/metadata.json'));
  await materializeCatalog({ root });
  await assert.rejects(access(path.join(root, featureFile)));
  const snapshotPath = path.join(root, `library/catalog/${source.id}.json`);
  const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8')); snapshot.content.description = 'Manual edit';
  await writeFile(snapshotPath, JSON.stringify(snapshot));
  await rm(path.join(root, 'output/audit/metadata.json'));
  await assert.rejects(materializeCatalog({ root }), /snapshot was edited/);
});

test('metadata overlays cannot replace identity or bypass transcription corrections', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-overlay-rules-'));
  await mkdir(path.join(root, 'library/imported'), { recursive: true });
  await mkdir(path.join(root, 'data/research'), { recursive: true });
  await writeFile(path.join(root, 'library/imported/druid.json'), JSON.stringify(source));
  const overlay = { inputHash: fingerprint(source), sourceHash: source.provenance.revision, metadata: { id: 'different-id' } };
  const overlayFile = path.join(root, 'data/research/metadata-overlays.json');
  await writeFile(overlayFile, JSON.stringify({ [source.id]: overlay }));
  await assert.rejects(loadCatalog({ root }), /cannot replace identity/);
  await writeFile(overlayFile, JSON.stringify({ [source.id]: { ...overlay, metadata: {}, content: { description: 'An unreviewed rewrite' } } }));
  await assert.rejects(loadCatalog({ root }), /transcription overrides/);
});

test('reference audits reject ownership cycles and mismatched feature targets', () => {
  const parent = fixture('class', 'parent', 'Parent', { features: [{ level: 1, featureId: 'child' }] });
  const child = fixture('subclass', 'child', 'Child', { parentClassId: parent.id });
  parent.relationships.push({ type: 'belongs_to', targetId: child.id, external: false, conditions: [] });
  child.relationships.push({ type: 'belongs_to', targetId: parent.id, external: false, conditions: [] });
  const diagnostics = auditReferences(new Catalog([parent,child]));
  assert(diagnostics.some(d => /Cycle/.test(d.message)));
  assert(diagnostics.some(d => /must reference feature/.test(d.message)));
});

test('summoning queries use curated facts and retain spell restrictions', () => {
  const candidates = publicCatalog.summonCandidates('find-familiar');
  assert(candidates.records.some(r => r.name === 'Owl'));
  assert(!candidates.records.some(r => r.name === 'Brown Bear'));
  assert(candidates.conditions.length);
  assert.throws(() => publicCatalog.summonCandidates('unknown-summoning-spell'), /research unavailable/);
});

test('Druid features and circle grants retain their mechanical grouping', () => {
  const druid = publicCatalog.get(source.id);
  assert(druid.type === 'class');
  assert(druid.content.features?.some(f => publicCatalog.get(f.featureId).name === 'Beast Spells' && f.level === 18));
  assert(!druid.content.features?.some(f => publicCatalog.get(f.featureId).name === 'Druids and the Gods'));
  assert(druid.content.multiclassRequirements?.length);
  const circle = publicCatalog.get('circle-of-the-land-subclass-srd51-2014');
  assert(circle.type === 'subclass'); assert.equal(circle.content.spellGrants?.length, 28);
  assert(circle.content.features?.some(f => publicCatalog.get(f.featureId).name === 'Circle Spells' && f.level === 3));
  assert(!circle.content.features?.some(f => publicCatalog.get(f.featureId).name === 'Arctic'));
});
