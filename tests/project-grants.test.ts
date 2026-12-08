import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalog } from '../compiler/catalog-io.js';
import { Catalog } from '../compiler/catalog.js';
import { createHomebrewRecord } from '../compiler/homebrew.js';
import { grantedSpells } from '../compiler/granted-spells.js';
import { newProject, resolveProject } from '../editor/project.js';
import type { BookBlock } from '../editor/types.js';
import type { Relations } from '../compiler/filters.js';

const publicCatalog = await loadCatalog();
const relations: Relations = {classCoverage:{},summoning:[],summoningResearch:''};
const feat = createHomebrewRecord({type:'feat',name:'Misty Gift',author:'Test',description:'You learn the misty step spell and one 1st-level spell of your choice.',content:{}});
const reference = createHomebrewRecord({type:'feat',name:'Spell Protection',author:'Test',description:'You are immune to the effects of the sleep spell.',content:{}});
const catalog = new Catalog([...publicCatalog.records.values(),feat,reference]);
const featBlock = ():BookBlock => ({id:'feats',type:'feats',title:'Feats',front:true,recordIds:[feat.id],chosenSpellIds:[]});
const raceBlock = ():BookBlock => ({id:'races',type:'races',title:'Races',front:true,recordIds:['tiefling-race-srd51-2014'],chosenSpellIds:[]});
const spellBlock = ():BookBlock => ({id:'spells',type:'spells',title:'Spells',front:true,filters:{class:'Druid',level:'0',groupBy:'level'},excludedIds:[]});
const spellIds = (resolved:ReturnType<typeof resolveProject>) => resolved.resolution.blocks.filter(b=>b.records.some(r=>r.type==='spell')).flatMap(b=>b.records.map(r=>r.id));

test('one feat creates a spell section without adding its whole choice pool',()=>{
  const p=newProject();p.blocks=[featBlock()];
  const result=resolveProject(p,catalog,relations);
  assert(result.resolution.valid);
  assert.deepEqual(spellIds(result),['misty-step-srd51-2014']);
  assert(result.resolution.warnings.some(w=>w.includes('choose any optional spells')));
  assert.match(result.markup,/Spells from feats and races/);
  assert.equal(p.blocks.length,1,'resolution must not mutate saved projects');
});

test('racial spells join a list before the race, bypass filters and retain exclusions',()=>{
  const p=newProject();const list=spellBlock();p.blocks=[list,raceBlock()];
  let result=resolveProject(p,catalog,relations);
  assert(result.resolution.valid);
  for(const id of ['thaumaturgy','hellish-rebuke','darkness'])assert(spellIds(result).includes(`${id}-srd51-2014`));
  if(list.type!=='spells')throw new Error('fixture');
  list.excludedIds=['darkness-srd51-2014'];
  result=resolveProject(p,catalog,relations);
  assert(!spellIds(result).includes('darkness-srd51-2014'));
  assert(result.resolution.blocks[0]!.candidates?.some(r=>r.id==='darkness-srd51-2014'));
  p.blocks=[list];
  result=resolveProject(p,catalog,relations);
  assert(!spellIds(result).includes('thaumaturgy-srd51-2014'));
});

test('duplicate grants appear once and optional spell choices are included',()=>{
  const p=newProject();const selected=featBlock();
  if(selected.type!=='feats')throw new Error('fixture');
  selected.chosenSpellIds=['misty-step-srd51-2014','detect-magic-srd51-2014'];
  p.blocks=[selected,{id:'individual',type:'entry',title:'Same feat',front:false,recordId:feat.id}];
  const result=resolveProject(p,catalog,relations);
  assert(result.resolution.valid);
  assert.deepEqual(spellIds(result).sort(),['detect-magic-srd51-2014','misty-step-srd51-2014']);
});

test('base races do not add every subrace choice or incidental spell references',()=>{
  const elf=publicCatalog.get('elf-race-srd51-2014');
  assert.deepEqual(grantedSpells(catalog,[elf,reference],[]).spells,[]);
  const p=newProject();p.blocks=[{id:'feats',type:'feats',title:'Feats',front:true,recordIds:[reference.id],chosenSpellIds:[]}];
  assert.deepEqual(spellIds(resolveProject(p,catalog,relations)),[]);
});

test('native metadata grants work without prose, and unresolved grants fail visibly',()=>{
  const linked=createHomebrewRecord({type:'feat',name:'Linked Gift',author:'Test',description:'A gift.',content:{grantedSpellIds:['light-srd51-2014']}});
  const c=new Catalog([...catalog.records.values(),linked]);
  const p=newProject();p.blocks=[{id:'gift',type:'feats',title:'Feats',front:true,recordIds:[linked.id],chosenSpellIds:[]}];
  assert.deepEqual(spellIds(resolveProject(p,c,relations)),['light-srd51-2014']);
  if(linked.type!=='feat')throw new Error('fixture');
  linked.content.grantedSpellIds=['missing-spell'];
  const result=resolveProject(p,c,relations);
  assert(!result.resolution.valid);assert.match(result.resolution.blocks[0]!.error!,/missing-spell/);
});

test('section selection types and optional spell IDs are validated',()=>{
  const p=newProject();p.blocks=[{id:'bad',type:'feats',title:'Feats',front:true,recordIds:['tiefling-race-srd51-2014'],chosenSpellIds:[]}];
  assert(!resolveProject(p,catalog,relations).resolution.valid);
  p.blocks=[{id:'bad',type:'races',title:'Races',front:true,recordIds:['tiefling-race-srd51-2014'],chosenSpellIds:[feat.id]}];
  assert.match(resolveProject(p,catalog,relations).resolution.blocks[0]!.error!,/Not a spell/);
});

test('named spell lists include each grant without treating incidental mentions as grants',()=>{
  const listed=createHomebrewRecord({type:'feat',name:'Greater Gift',author:'Test',description:'You also learn levitate and dispel magic, each of which you can cast once. When you cast fireball, you glow.',content:{}});
  const c=new Catalog([...catalog.records.values(),listed]);
  assert.deepEqual(grantedSpells(c,[listed],[]).spells.map(r=>r.name).sort(),['Dispel Magic','Levitate']);
});

test('subrace selections inherit parent grants and read structured trait links',()=>{
  const parent=createHomebrewRecord({type:'race',name:'Bright Folk',author:'Test',description:'A magical people.',content:{grantedSpellIds:['light-srd51-2014']}});
  const trait=createHomebrewRecord({type:'feature',name:'A Gift',author:'Test',description:'A magical gift.',content:{grantedSpellIds:['mage-hand-srd51-2014']}});
  const child=createHomebrewRecord({type:'subrace',name:'Bright Child',author:'Test',description:'A child lineage.',content:{parentRaceId:parent.id,traits:[{level:1,featureId:trait.id}]}});
  const c=new Catalog([...catalog.records.values(),parent,trait,child]);
  assert.deepEqual(grantedSpells(c,[child],[]).spells.map(r=>r.name).sort(),['Light','Mage Hand']);
});
