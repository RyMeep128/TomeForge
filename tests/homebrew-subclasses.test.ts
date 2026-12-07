import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadCatalog, toLegacyContent } from '../compiler/catalog-io.js';
import { HomebrewSubclassStore, bundleDraft, templateDraft } from '../compiler/homebrew-subclasses.js';
import type { SubclassDraft } from '../compiler/homebrew-subclass-types.js';

test('homebrew subclasses preserve identities, validate facts, resolve relationships and render reusable content',async()=>{
 const base=await loadCatalog(),parent=[...base.records.values()].find(r=>r.type==='class'&&r.name==='Druid')!;
 const spell=[...base.records.values()].find(r=>r.type==='spell'&&r.name==='Guidance')!;
 const directory=await mkdtemp(path.join(os.tmpdir(),'tomeforge-homebrew-')),store=new HomebrewSubclassStore(directory);
 const draft:SubclassDraft={revision:0,name:'Circle of Lanterns',author:'Test author',parentClassId:parent.id,selectionLevel:2,description:'Keep the woodland lights.',tags:['woodland'],features:[{name:'Lantern Light',level:2,description:'You kindle a tiny light.'},{name:'Forest Beacon',level:6,description:'You guide your companions.'}],spellGrants:[{level:2,spellIds:[spell.id],alwaysPrepared:true,condition:''}],expandedSpellList:[]};
 const first=await store.save(draft,base.records);assert.equal(first.subclass.origin,'homebrew');assert.equal(first.features.length,2);
 const edited=bundleDraft(first);edited.features[0]!.description='You kindle a brilliant light.';
 const second=await store.save(edited,base.records);assert.equal(second.subclass.id,first.subclass.id);assert.equal(second.features[0]!.id,first.features[0]!.id);assert.equal(second.revision,1);
 await assert.rejects(store.save(edited,base.records),/changed in another tab/);
 await assert.rejects(store.save({...draft,parentClassId:'missing'},base.records),/parent class/);
 const exception=await store.save({...draft,features:[{name:'Early homebrew feature',level:1,description:'Text'}]},base.records);assert.equal(exception.features[0]!.content.requiredLevel,1);
 await assert.rejects(store.save({...draft,description:'<Include file="secret" />'},base.records),/publishing components/);
 const catalog=await loadCatalog({privateRoots:['private/content'],homebrewDirectory:directory});
 assert(catalog.records.has(first.subclass.id));assert(!base.records.has(first.subclass.id));
 assert(!catalog.selectClass('Druid','all',['PHB','SRD51'],false).some(r=>r.id===first.subclass.id));
 assert(catalog.selectClass('Druid','all',['PHB','SRD51'],true).some(r=>r.id===first.subclass.id));
 const rendered=JSON.stringify(toLegacyContent(second.subclass,catalog.records));assert.match(rendered,/brilliant light/);assert.match(rendered,/Forest Beacon/);assert.match(rendered,/Guidance/);
 const copied=templateDraft(second.subclass,catalog.records);copied.author='Another author';
 const third=await store.save(copied,catalog.records);assert.notEqual(third.subclass.id,second.subclass.id);assert.notEqual(third.features[0]!.id,second.features[0]!.id);
 assert.equal((await store.get(second.subclass.id)).features[0]!.content.description,'You kindle a brilliant light.');
});

test('visual blocks round trip through canonical catalog features and private spell selection',async()=>{
 const base=await loadCatalog(),records=base.records;
 const parent=[...records.values()].find(r=>r.type==='class'&&r.name==='Druid')!;
 const spell=[...records.values()].find(r=>r.type==='spell'&&r.name==='Magic Missile')!;
 const directory=await mkdtemp(path.join(os.tmpdir(),'tomeforge-visual-')),store=new HomebrewSubclassStore(directory);
 const legacy='{{note\nKeep this *exactly*.\n}}\n\n<div class="wide">Legacy</div>';
 const draft:SubclassDraft={revision:0,name:'Visual Circle',author:'Local author',parentClassId:parent.id,selectionLevel:2,description:legacy,tags:[],collection:'Lantern Collection',features:[{name:'Light',level:2,description:'**Bright** woods.',blocks:[{type:'paragraph',text:'More text.'},{type:'table',headers:['Roll','Result'],rows:[['1','Light']],align:['left','center']},{type:'reference',targetId:spell.id,pageReference:false},{type:'spells',grantIndex:0}]}],spellGrants:[{level:2,spellIds:[spell.id],alwaysPrepared:false,condition:'At dawn',behavior:'known-free'}],expandedSpellList:[]};
 const bundle=await store.save(draft,records),reopened=bundleDraft(bundle);assert.equal(reopened.description,legacy);assert.deepEqual(reopened.features[0]!.blocks,draft.features[0]!.blocks);assert.equal(reopened.features[0]!.description,'**Bright** woods.');assert.deepEqual(reopened.spellGrants,draft.spellGrants);assert.equal(bundle.subclass.source.book,'Lantern Collection');assert.match(bundle.features[0]!.content.description,/\| Roll \| Result \|/);assert(bundle.features[0]!.relationships.some(r=>r.type==='references'&&r.targetId===spell.id));
 const preparation=structuredClone(draft);preparation.spellGrants[0]!.behavior='prepared-free';assert.equal((await store.preview(preparation,records)).subclass.content.spellGrants![0]!.alwaysPrepared,true);
 const edited=await store.save(reopened,records);assert.equal(edited.features[0]!.id,bundle.features[0]!.id);assert.equal(edited.features[0]!.content.description,bundle.features[0]!.content.description);
 const privateRecords=new Map(records);privateRecords.set(bundle.subclass.id,bundle.subclass);
 const publicSpell=toLegacyContent(spell,records) as import('../compiler/model.js').Spell;
 const privateSpell=toLegacyContent(spell,privateRecords) as import('../compiler/model.js').Spell;
 assert(!publicSpell.availability?.some(a=>a.grant==='Visual Circle'));assert(privateSpell.availability?.some(a=>a.class==='Druid'&&a.kind==='subclass'&&a.grant==='Visual Circle'));
 const {selectSpells}=await import('../compiler/filters.js');const relations={classCoverage:{Druid:{subclass:'verified',optional:''}},summoning:[],summoningResearch:''};
 assert.equal(selectSpells([privateSpell],{class:'Druid'},relations).length,0);assert.equal(selectSpells([privateSpell],{class:'Druid',includeSubclasses:'true'},relations).length,1);

 const {expandTokens}=await import('../compiler/compile.js'),{scanSource}=await import('../compiler/document.js'),{ROOT,readText}=await import('../compiler/files.js');
 const linked=structuredClone(draft);linked.features[0]!.description+=` [Spell mention](tomeforge:${spell.id})`;linked.features[0]!.blocks!.push({type:'reference',targetId:spell.id,pageReference:true});const linkedBundle=await store.preview(linked,records);const linkedRecords=new Map(records);for(const r of [linkedBundle.subclass,...linkedBundle.features])linkedRecords.set(r.id,r);
 const library=new Map([[linkedBundle.subclass.id,toLegacyContent(linkedBundle.subclass,linkedRecords)],[spell.id,toLegacyContent(spell,linkedRecords)]]),template=await readText(path.join(ROOT,'templates/spell.md'));
 const entry=`<Entry id="${linkedBundle.subclass.id}" />`;assert.throws(()=>expandTokens(scanSource(entry,'homebrew test'),library,template),/no full entry/);const compiled=expandTokens(scanSource(entry+`\n<Spell id="${spell.id}" />`,'homebrew test'),library,template);assert.match(compiled.markdown,/data-page-ref=/);assert.match(compiled.markdown,/data-catalog-id=/);assert(compiled.references.some(r=>r.id===spell.id));
 await assert.rejects(store.save({...draft,features:[{...draft.features[0]!,blocks:[{type:'reference',targetId:'missing',pageReference:false}]}]},records),/Unresolved/);

 const cliRoot=await mkdtemp(path.join(os.tmpdir(),'tomeforge-cli-grants-')),{mkdir,writeFile}=await import('node:fs/promises');await mkdir(path.join(cliRoot,'library/custom'),{recursive:true});await writeFile(path.join(cliRoot,'library/custom/parent.json'),JSON.stringify(parent));await writeFile(path.join(cliRoot,'library/custom/spell.json'),JSON.stringify(spell));await new HomebrewSubclassStore(path.join(cliRoot,'private/homebrew/subclasses')).save(draft,records);
 const {loadContent}=await import('../compiler/files.js');const cliLibrary=await loadContent(cliRoot,[path.join(cliRoot,'private/content')]);assert.equal(selectSpells(cliLibrary.values(),{class:'Druid',includeSubclasses:'true'},relations).length,1);assert.equal(selectSpells(cliLibrary.values(),{class:'Druid'},relations).length,0);
 await assert.rejects(store.save({...draft,artwork:'https://example.com/tracking.png'},records),/local/);
});


test('scoped private imports do not load unrelated homebrew bundles',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'tomeforge-scope-'));
 const {mkdir,writeFile}=await import('node:fs/promises');
 await mkdir(path.join(root,'private/homebrew/subclasses'),{recursive:true});
 await writeFile(path.join(root,'private/homebrew/subclasses/homebrew-unrelated.json'),'{}');
 const {loadContent}=await import('../compiler/files.js');
 assert.equal((await loadContent(root,[path.join(root,'private/content/magic-items')])).size,0);
 assert.equal((await loadCatalog({root,privateRoots:['private/content/magic-items']})).records.size,0);
 await assert.rejects(loadContent(root,[path.join(root,'private/content')]),/invalid homebrew/);
 await assert.rejects(loadCatalog({root,privateRoots:['private/content']}),/invalid homebrew/);
});


test('template extraction preserves lore headings, ancillary tables and visual block metadata',async()=>{
 const catalog=await loadCatalog();const source=catalog.records.get('circle-of-the-land-subclass-srd51-2014')!;
 const template=templateDraft(source,catalog.records);const spellFeature=template.features.find(f=>f.name==='Circle Spells')!;assert.match(spellFeature.description,/#### Arctic/);assert.match(spellFeature.description,/Druid Level/);assert.match(spellFeature.description,/#### Swamp/);
 const modified=structuredClone(source);modified.content.description='##### Lore heading\n\nLore survives.\n\n'+modified.content.description;
 assert.match(templateDraft(modified,catalog.records).description,/Lore survives/);
});
