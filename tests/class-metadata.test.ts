import test from 'node:test';
import assert from 'node:assert/strict';
import { classInventory, classCoverageMessage, subclassDefinition } from '../compiler/class-metadata.js';
import { loadCatalog, toLegacyContent } from '../compiler/catalog-io.js';
import { normalizeRecord, enrichLibrary, stableFeatureId } from '../compiler/catalog-enrich.js';
import { Catalog, auditReferences } from '../compiler/catalog.js';
import { loadContent } from '../compiler/files.js';
import type { MarkdownContent } from '../compiler/model.js';

const library=await loadContent();
const publicCatalog=await loadCatalog();

test('independent class inventory covers whole PHB, Xanathar and Tasha subclass lists',()=>{
  assert.equal(classInventory.classes.length,13);
  assert.equal(classInventory.subclasses.length,101);
  assert.deepEqual(classInventory.expectedBySource,{'SRD 5.1':12,'PHB-2014':40,XGtE:31,TCoE:30});
  for(const entry of classInventory.subclasses)assert(classInventory.classes.some(c=>c.key===entry.classKey));
  const paladin=classInventory.subclasses.filter(s=>s.classKey==='paladin');
  assert.deepEqual(paladin.map(s=>s.name).sort(),['Oath of Conquest','Oath of Devotion','Oath of Glory','Oath of Redemption','Oath of Vengeance','Oath of the Ancients','Oath of the Watchers'].sort());
});

test('public coverage is scoped to public sources rather than claiming private books',()=>{
  const coverage=publicCatalog.classCoverage('Paladin');
  assert.deepEqual(coverage.scope,['SRD 5.1']);assert.equal(coverage.expected,1);assert.equal(coverage.available,1);assert.equal(coverage.linked,1);assert(coverage.complete);
});

test('missing subclass text is independent of available records and metadata links',()=>{
  const parent=publicCatalog.get('paladin-class-srd51-2014'), devotion=publicCatalog.get('oath-of-devotion-subclass-srd51-2014');
  // References to feature records are irrelevant to this inventory-coverage check.
  const catalog=new Catalog([parent,devotion],[],['SRD 5.1','PHB-2014','XGtE','TCoE']);
  const coverage=catalog.classCoverage('Paladin');
  assert.equal(coverage.expected,7);assert.equal(coverage.available,1);assert.equal(coverage.linked,1);
  assert(coverage.missing.some(r=>r.name==='Oath of the Watchers'));assert(!coverage.complete);
  assert.match(classCoverageMessage(coverage)!,/1 of 7/);
  assert(!catalog.records.has('oath-of-the-watchers'),'inventory metadata does not invent content records');
});

test('every supplemental subclass identity resolves to its inventoried parent when text exists',()=>{
  const core=[...library.values()].filter(r=>r.kind==='class').map(r=>normalizeRecord(r));
  const template=library.get('circle-of-the-land-subclass-srd51-2014') as MarkdownContent;
  const samples=classInventory.subclasses.filter(s=>s.classKey!=='artificer');
  const records=enrichLibrary([...core,...samples.map(s=>normalizeRecord({
    ...template,id:`test-${s.key}`,name:s.name,source:s.sources.find(source=>source.book!=='SRD 5.1')!,
    sourcePages:undefined,body:'A transcribed subclass.',reviewStatus:'transcribed',reviewEvidence:undefined,
  }))]);
  for(const s of samples){
    const r=records.get(`test-${s.key}`)!;assert(r.type==='subclass');assert(r.content.parentClassId,s.name);
    assert.equal(records.get(r.content.parentClassId)?.name,classInventory.classes.find(c=>c.key===s.classKey)?.name);
    assert.equal(r.content.selectionLevel,classInventory.classes.find(c=>c.key===s.classKey)?.selectionLevel);
  }
});

test('canonical subclass aliases preserve original IDs, names, and transcription evidence',()=>{
  const parent=library.get('paladin-class-srd51-2014')!;
  const template=library.get('oath-of-devotion-subclass-srd51-2014') as MarkdownContent;
  const ancient:MarkdownContent={...template,id:'legacy-ancients',name:'Oath of Ancients',source:{book:'PHB-2014',page:86}};
  const original=structuredClone(ancient);
  const records=enrichLibrary([normalizeRecord(parent),normalizeRecord(ancient)]);
  const normalized=records.get(ancient.id)!;
  assert.deepEqual(normalized.transcription,original);assert.equal(normalized.name,'Oath of Ancients');
  assert(normalized.aliases?.includes('Oath of the Ancients'));
  const catalog=new Catalog(records.values());assert.equal(catalog.selectClass('Paladin','oath-of-the-ancients')[1]?.id,ancient.id);
});

test('misclassified subclass records are recovered only for exact inventoried section identity',()=>{
  const parent=library.get('paladin-class-srd51-2014')!;
  const template=library.get('oath-of-devotion-subclass-srd51-2014') as MarkdownContent;
  const original:MarkdownContent={...template,kind:'rules',id:'conquest-as-rules',name:'Oath of Conquest',source:{book:'XGtE',page:37},body:'#### Channel Divinity\n\nAt 3rd level, this oath grants its channel divinity.'};
  const record=normalizeRecord(original);assert.equal(record.type,'subclass');assert.equal(record.id,original.id);assert.deepEqual(record.transcription,original);
  assert.equal(toLegacyContent(record).kind,'subclass');assert.equal((toLegacyContent(record) as MarkdownContent).body,original.body);
  const records=enrichLibrary([normalizeRecord(parent),record]);assert.equal(new Catalog(records.values()).selectClass('Paladin','Oath of Conquest')[1]?.id,original.id);
  assert.equal(normalizeRecord({...original,source:{book:'XGtE',page:20}}).type,'rule','a prose reference is not a full subclass');
  assert.equal(normalizeRecord(original,'homebrew').type,'rule','homebrew is never reclassified by an official title');
});

test('wrong official subclass ownership is caught even when its parent ID exists',()=>{
  const r=structuredClone(publicCatalog.get('oath-of-devotion-subclass-srd51-2014'));assert(r.type==='subclass');
  r.content.parentClassId='wizard-class-srd51-2014';
  const records=new Map(publicCatalog.records);records.set(r.id,r);
  assert(auditReferences(new Catalog(records.values())).some(d=>d.recordId===r.id&&d.message.includes('not Wizard')));
  assert.equal(subclassDefinition('Oath of the Ancients','PHB-2014')?.classKey,'paladin');
});

test('explicit subclass feature level labels repair metadata without replacing old IDs',()=>{
  const template=library.get('circle-of-the-land-subclass-srd51-2014') as MarkdownContent;
  const owner='circle-of-stars-subclass-tcoe-2014', name='Star Map';
  const oldId=stableFeatureId(owner,name,null);
  const raw={...template,id:owner,name:'Circle of Stars',source:{book:'TCoE',page:38},body:'#### Star Map\n\n*2nd-level Circle of Stars feature*\n\nYour star map holds your magic.'};
  const records=enrichLibrary([normalizeRecord(library.get('druid-class-srd51-2014')!),normalizeRecord(raw)]);
  const feature=records.get(oldId);assert(feature&&feature.type==='feature');assert.equal(feature.content.requiredLevel,2);
  assert(feature.enrichment.verifiedFields.includes('content.requiredLevel'));
});
