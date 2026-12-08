import {buildSync} from 'esbuild';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { ROOT, readJson } from '../compiler/files.js';
import { loadCatalog } from '../compiler/catalog-io.js';
import { newProject, ProjectStore, resolveProject, validateProject } from '../editor/project.js';
import { startGui } from '../editor/server.js';
import type { BookProject, BuildJob, Resolution } from '../editor/types.js';
import type { Relations } from '../compiler/filters.js';
import { coverImageInfo } from '../editor/covers.js';

const temporary = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-gui-'));
const catalog = await loadCatalog();
const relations = await readJson<Relations>(path.join(ROOT, 'data/research/druid-relations.json'));
const compiled = spawnSync(process.execPath, [path.join(ROOT,'node_modules/typescript/bin/tsc'), '-p', path.join(ROOT,'editor/tsconfig.json')], { encoding:'utf8', windowsHide:true });
assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
buildSync({entryPoints:[path.join(ROOT,'editor/app.ts')],bundle:true,format:'esm',target:'es2023',outfile:path.join(ROOT,'output/gui-app/app.js')});
const gui = await startGui({ homebrewDirectory:path.join(temporary,'homebrew'), projectDirectory: path.join(temporary,'projects') });
after(async()=>{await gui.close();});
const home = await fetch(gui.url), cookie = home.headers.get('set-cookie')!.split(';')[0]!;
async function request(route: string, data?: unknown, method?: string) {
  const response = await fetch(gui.url+route,{method:method??(data===undefined?'GET':'POST'),headers:{Cookie:cookie,Origin:gui.url,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  return { status:response.status, value:await response.json() };
}

test('GUI feat and race sections save individual selections and automatically maintain spells',{timeout:60000},async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(gui.url);await page.waitForSelector('.library-row');
    await page.locator('#new-project').click();
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#block-type').selectOption('feats');await page.locator('#add-block').click();
    await page.locator('[data-selection-search]').fill('grappler');
    await page.locator('[data-section-record="grappler-feat-srd51-2014"]').check();
    await page.locator('#block-type').selectOption('races');await page.locator('#add-block').click();
    const raceId=await page.locator('.block-card[data-block]').last().getAttribute('data-block');
    await page.locator('[data-section-record="tiefling-race-srd51-2014"]').check();
    await page.waitForFunction(()=>document.querySelector('#customize-granted-spells')?.closest('article')?.textContent?.includes('3 spells'));
    await page.locator('#customize-granted-spells').click();
    assert(await page.locator('[data-field="filter:grantedOnly"]').isChecked());
    await page.locator('[data-exclude="darkness-srd51-2014"]').uncheck();
    await page.waitForFunction(()=>document.querySelector('#inspector-content')?.textContent?.includes('2 included · 3 matching'));
    await page.locator(`[data-block="${raceId}"]`).click();
    await page.locator('[data-section-record="tiefling-race-srd51-2014"]').uncheck();
    await page.locator('[data-section-record="elf-race-srd51-2014-subrace-high-elf"]').check();
    await page.locator('summary').filter({hasText:'Choose optional spells'}).click();
    await page.locator('[data-spell-choice-search]').fill('light');
    await page.locator('[data-chosen-spell="light-srd51-2014"]').check();
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    const projectId=await page.evaluate(()=>localStorage.getItem('tomeforge-project'));
    const saved=(await request(`/api/projects/${projectId}`)).value;
    assert.deepEqual(saved.blocks[0].recordIds,['grappler-feat-srd51-2014']);
    assert.deepEqual(saved.blocks[1].recordIds,['elf-race-srd51-2014-subrace-high-elf']);
    assert.deepEqual(saved.blocks[1].chosenSpellIds,['light-srd51-2014']);
    const resolved=(await request('/api/resolve',saved)).value;
    assert(resolved.valid);
    assert.deepEqual(resolved.blocks[2].records.map((r:any)=>r.id),['light-srd51-2014']);
    await page.reload();await page.waitForSelector('.block-card[data-block]');
    await page.locator(`[data-block="${raceId}"]`).click();
    assert(await page.locator('[data-section-record="elf-race-srd51-2014-subrace-high-elf"]').isChecked());
    await page.locator('summary').filter({hasText:'Choose optional spells'}).click();
    assert(await page.locator('[data-chosen-spell="light-srd51-2014"]').isChecked());
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});

test('GUI projects validate, persist atomically, and reject concurrent stale saves',async()=>{
  const store = new ProjectStore(path.join(temporary,'store'));
  const p=await store.create();
  const saves=await Promise.allSettled([store.save({...p,title:'First'}),store.save({...p,title:'Second'})]);
  assert.equal(saves.filter(s=>s.status==='fulfilled').length,1);
  assert.equal((await store.get(p.id)).revision,1);
  assert.throws(()=>validateProject({...p,ruleset:'2024'}));
  await assert.rejects(store.get('../../package'),/Invalid project/);
  assert.throws(()=>validateProject({...p,blocks:[{id:'same',type:'notes',title:'One',front:false,markdown:'A'},{id:'same',type:'notes',title:'Two',front:false,markdown:'B'}]}),/unique/);
});

test('one project resolver applies class/spell/creature filters, exclusions, and actionable errors',()=>{
  const p=newProject('Druid test');p.settings.includePrivate=false;
  p.blocks=[
    {id:'intro',type:'intro',title:'Introduction',front:true,guideId:'general'},
    {id:'class',type:'class',title:'Druid',front:true,className:'Druid',subclass:'all',includeHomebrew:false},
    {id:'spells',type:'spells',title:'Cantrips',front:true,filters:{class:'Druid',level:'0',groupBy:'level'},excludedIds:['guidance-srd51-2014']},
    {id:'beasts',type:'bestiary',title:'Forms',front:true,filters:{wildShapeLevel:'2',maxCR:'1/4'},excludedIds:[]},
  ];
  const resolved=resolveProject(p,catalog,relations);
  assert.equal(resolved.resolution.valid,true);
  assert(resolved.resolution.blocks[1]!.records.some(r=>r.type==='subclass'));
  assert(!resolved.resolution.blocks[2]!.records.some(r=>r.id==='guidance-srd51-2014'));
  assert(resolved.resolution.blocks[3]!.records.length>0);
  assert(resolved.markup.includes('<Entry'));
  p.blocks.push({id:'bad',type:'notes',title:'Unsafe',front:false,markdown:'<Include file="../../sourcebooks/PHB-2014.pdf" />'});
  const bad=resolveProject(p,catalog,relations);assert(!bad.resolution.valid);assert.match(bad.resolution.blocks.at(-1)!.error!,/not publishing components/);
});

test('local GUI API rejects remote origins, arbitrary files and original PDFs',async()=>{
  assert.equal((await fetch(gui.url+'/api/projects')).status,403);
  assert.equal((await fetch(gui.url+'/api/projects',{method:'POST',headers:{Cookie:cookie,Origin:'https://example.invalid','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal((await request('/sourcebooks/PHB-2014.pdf')).status,404);
  assert.equal((await request('/private/reference/source-reviews.json')).status,404);
  assert.equal((await request('/api/projects/..%2F..%2Fpackage')).status,400);
  const data=await request('/api/library?type=spell&search=guidance&private=false');
  assert.equal(data.status,200);assert(data.value.records.some((r:any)=>r.name==='Guidance'));assert(data.value.records.length<=50);
});

test('project API creates, duplicates and detects conflicting revisions',async()=>{
  const p=(await request('/api/projects',{title:'API test'})).value as BookProject;
  const saved=await request(`/api/projects/${p.id}`,{...p,title:'Updated'},'PUT');assert.equal(saved.status,200);
  const conflict=await request(`/api/projects/${p.id}`,p,'PUT');assert.equal(conflict.status,409);
  const copy=await request('/api/projects',{copy:saved.value});assert.equal(copy.status,201);assert.notEqual(copy.value.id,p.id);assert.equal(copy.value.blocks.length,p.blocks.length);
});

test('cover upload accepts raster artwork and rejects PDFs, invalid images and unsafe IDs',async()=>{
  const bytes=await readFile(path.join(ROOT,'assets/covers/druid-woodland.png'));
  const info=coverImageInfo(bytes);assert.equal(info.extension,'png');assert(info.width>0&&info.height>0);
  const invalid=await fetch(gui.url+'/api/covers',{method:'POST',headers:{Cookie:cookie,Origin:gui.url},body:Buffer.from('%PDF-1.7 not an image')});assert.equal(invalid.status,400);
  const corrupt=await fetch(gui.url+'/api/covers',{method:'POST',headers:{Cookie:cookie,Origin:gui.url},body:bytes.subarray(0,24)});assert.equal(corrupt.status,400);
  assert.throws(()=>validateProject({...newProject(),settings:{...newProject().settings,cover:{imageId:'../../secret.png',title:'Druid',subtitle:''}}}));
});

test('browser creates a book, edits filters, reorders, saves, reopens, previews and downloads a generated PDF',{timeout:180000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}), page=await context.newPage();
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(gui.url);await page.waitForSelector('.library-row');
    await page.getByRole('button',{name:'New',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#book-title')?.getAttribute('value')!==null&&document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#book-title').fill('Browser acceptance book');
    await page.locator('#settings').click();
    await page.locator('#cover-image').setInputFiles(path.join(ROOT,'assets/covers/druid-woodland.png'));
    await page.waitForFunction(()=>document.querySelector('#cover-upload-status')?.textContent?.includes('Ready to use'));
    await page.locator('#cover-title').fill('DRUID');
    await page.locator('#cover-subtitle').fill('Spells, wild shape & the ancient ways');
    assert(await page.locator('#cover-thumbnail').isVisible());
    await page.screenshot({path:path.join(ROOT,'output/gui-cover-settings.png'),fullPage:true});
    await page.locator('#save-settings').click();
    await page.getByRole('button',{name:'Start a Druid handbook',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.block-card').length===4);
    await page.waitForFunction(()=>!document.querySelector('#book-count')?.textContent?.includes('…'));
    await page.locator('.block-card').filter({has:page.locator('.card-title',{hasText:'Spells'})}).click();
    await page.locator('[data-field="filter:maxLevel"]').selectOption('0');
    await page.waitForFunction(()=>document.querySelector('#inspector-content h3')?.textContent?.includes('matching entries'));
    const exclude=page.locator('[data-exclude="guidance-srd51-2014"]');await exclude.uncheck();
    await page.waitForSelector('#reset-exclusions');
    await page.locator('.block-card').filter({has:page.locator('.card-title',{hasText:'Creatures'})}).click();
    await page.locator('[data-field="filter:maxCR"]').fill('0');
    await page.locator('[data-field="filter:maxCR"]').blur();
    await page.locator('.block-card').last().getByRole('button',{name:/Move .* up/}).click();
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    const id=await page.evaluate(()=>localStorage.getItem('tomeforge-project'));
    const saved=(await request(`/api/projects/${id}`)).value as BookProject;
    assert.equal(saved.title,'Browser acceptance book');assert.equal(saved.blocks[2]!.type,'bestiary');
    assert(saved.settings.cover?.imageId.endsWith('.png'));assert.equal(saved.settings.cover?.title,'DRUID');
    await page.reload();await page.waitForSelector('.block-card');assert.equal(await page.locator('.block-card').count(),4);
    assert.equal(await page.locator('#book-title').inputValue(),'Browser acceptance book');
    // This deliberately tiny, filtered handbook retains source citations instead
    // of silently adding the class's referenced chapters and optional rules.
    await page.locator('#settings').click();await page.locator('#reference-integrity').click();await page.locator('#reference-save').waitFor();
    const reviews=page.locator('.reference-review');assert(await reviews.count()>0);
    for(let i=0;i<await reviews.count();i++){
      const card=reviews.nth(i);await card.locator('[data-external]').click();await card.locator('[data-status]').filter({hasText:'Resolution saved'}).waitFor();
    }
    await page.locator('#reference-save').click();await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#generate').click();
    await page.waitForFunction(()=>document.querySelector('#download')?.getAttribute('href'),{},{timeout:140000});
    const href=await page.locator('#download').getAttribute('href');assert(href);
    const pdf=await context.request.get(gui.url+href);assert.equal(pdf.status(),200);assert.equal((await pdf.body()).subarray(0,4).toString(),'%PDF');
    const html=await context.request.get(gui.url+href.replace('.pdf','.html'));assert.equal(html.status(),200);
    const manifest=await context.request.get(gui.url+href.replace('.pdf','.manifest.json'));
    const auditHref=await page.locator('#reference-report').getAttribute('href');assert(auditHref);const audit=await context.request.get(gui.url+auditHref);assert.equal(audit.status(),200);assert.match(await audit.text(),/Result: PASS/);
    const data=await manifest.json();assert.deepEqual(data.official,[]);assert(data.selectionSnapshotHash);
    assert(data.references.some((r:any)=>r.type==='creature'));assert(data.references.some((r:any)=>r.type==='spell'));assert(data.references.some((r:any)=>r.type==='subclass'));
    assert(!data.references.some((r:any)=>r.id==='guidance-srd51-2014'&&r.file.includes('book.brew')),'excluded spell stays excluded');
    assert(!Object.keys(data.inputHashes).some(file=>file.endsWith('.pdf')));
    await page.waitForFunction(()=>document.querySelector('#build-status')?.textContent?.includes('pages'));
    await page.screenshot({path:path.join(ROOT,'output/gui-acceptance.png'),fullPage:true});
    const frame=page.frameLocator('#book-preview');await frame.locator('#pages > .page').first().waitFor();
    assert(await frame.locator('#pages > .page').first().evaluate(el=>el.classList.contains('cover-page')));
    assert.equal(await frame.locator('#pages .cover-imprint').innerText(),'TOMEFORGE');
    assert.equal(await frame.locator('#pages .custom-cover h1').innerText(),'DRUID');
    assert.equal(await frame.locator('#pages > .page').count(),data.layout.pages);
    const assetStatus=await frame.locator('#pages').evaluate(async()=>{await document.fonts.ready;return [...document.images].every(i=>i.complete&&i.naturalWidth>0);});
    assert(assetStatus,'preview images load through the approved asset routes');
    await page.locator('#book-title').fill('Changed after preview');
    await page.waitForFunction(()=>document.querySelector('#build-status')?.textContent?.includes('out of date'));
    assert.deepEqual(errors,[]);
    await context.close();
  }finally{await browser.close();}
});

test('generic Entry compiles catalog-only features with review provenance',{timeout:60000},async()=>{
  const entry=[...catalog.records.values()].find(r=>r.type==='feature')!;
  const p=newProject('Feature test');p.settings.includePrivate=false;p.blocks=[{id:'feature',type:'entry',title:entry.name,front:false,recordId:entry.id}];
  const resolved=resolveProject(p,catalog,relations);assert(resolved.resolution.valid);assert.equal(resolved.selected[0]!.id,entry.id);
  const {compileFile}=await import('../compiler/compile.js');const {writeComposition}=await import('../editor/project.js');
  const directory=path.join(temporary,'feature');const input=await writeComposition(p,resolved,directory,ROOT);
  const compiled=await compileFile(input,ROOT,undefined,resolved.selected);
  assert.equal(compiled.references[0]!.id,entry.id);assert(compiled.contentRecords?.[0]?.provenance);
});

test('browser renders library details and supports both library and outline dragging',{timeout:45000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(gui.url);await page.waitForSelector('.library-row');
    await page.locator('#new-project').click();await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#block-type').selectOption('notes');await page.locator('#add-block').click();
    await page.locator('[data-field="title"]').fill('First note');await page.locator('[data-field="markdown"]').fill('An opening note.');
    const first=await page.locator('.block-card').first().getAttribute('data-block');
    await page.locator('#add-block').click();await page.locator('[data-field="title"]').fill('Second note');
    const second=await page.locator('.block-card').last().getAttribute('data-block');
    await page.locator(`[data-block="${second}"]`).dragTo(page.locator(`[data-block="${first}"]`));
    assert.equal(await page.locator('.block-card').first().getAttribute('data-block'),second);
    await page.locator('#library-type').selectOption('spell');await page.locator('#search').fill('Guidance');
    const guidance=page.locator('[data-record="guidance-srd51-2014"]');await guidance.waitFor();
    await guidance.locator('button').click();
    const detail=page.frameLocator('#record-preview');await detail.getByRole('heading',{name:'Guidance',exact:true}).waitFor();
    assert.match(await detail.locator('body').evaluate(el=>getComputedStyle(el).fontFamily),/Georgia/);
    await guidance.dragTo(page.locator('#outline'));
    await page.waitForFunction(()=>document.querySelectorAll('.block-card').length===3);
    assert(await page.locator('.card-title').allTextContents().then(t=>t.includes('Guidance')));
    await page.locator('#book-title').fill('Drag and drop book');
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#duplicate-project').click();
    await page.waitForFunction(()=>(document.querySelector('#book-title') as HTMLInputElement)?.value==='Drag and drop book — copy');
    assert.equal(await page.locator('.block-card').count(),3);
  }finally{await browser.close();}
});

test('successful builds survive a fresh GUI server session',{timeout:30000},async()=>{
  const history=JSON.parse(await readFile(path.join(temporary,'jobs.json'),'utf8')) as BuildJob[];
  const success=history.find(j=>j.state==='succeeded');assert(success);
  const restarted=await startGui({homebrewDirectory:path.join(temporary,'homebrew'),projectDirectory:path.join(temporary,'projects')});
  try{
    const home=await fetch(restarted.url),session=home.headers.get('set-cookie')!.split(';')[0]!;
    const response=await fetch(`${restarted.url}/api/project-builds/${success.projectId}`,{headers:{Cookie:session}});
    assert((await response.json()).some((j:BuildJob)=>j.id===success.id));
    const pdf=await fetch(`${restarted.url}/artifacts/${success.projectId}/${success.id}/book.pdf`,{headers:{Cookie:session}});assert.equal(pdf.status,200);
  }finally{await restarted.close();}
});

test('GUI subclass checkboxes persist selections and toggle official and homebrew independently',{timeout:45000},async()=>{
  const options=(await request('/api/homebrew/options')).value;
  const parent=options.classes.find((c:any)=>c.name==='Paladin');
  const homebrewIds:string[]=[];
  for(const name of ['Oath of Embers','Oath of Lanterns']) {
    const saved=await request('/api/homebrew/subclasses',{revision:0,name,author:'Test author',parentClassId:parent.id,selectionLevel:3,description:'A custom oath.',tags:[],features:[{name:'Oath Light',level:3,description:'You kindle a light.'}],spellGrants:[],expandedSpellList:[]});
    assert.equal(saved.status,201);homebrewIds.push(saved.value.record.id);
  }
  const bootstrap=(await request('/api/bootstrap')).value;
  const coverage=bootstrap.classCoverage.find((c:any)=>c.className==='Paladin');
  assert(coverage);assert.equal(coverage.expected,7);
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(gui.url);await page.waitForSelector('.library-row');
    await page.locator('#new-project').click();await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#block-type').selectOption('class');await page.locator('#add-block').click();
    await page.locator('[data-field="className"]').selectOption('Paladin');
    assert.equal(await page.locator('[data-field="subclass"]').count(),0);
    const official=page.locator('[data-subclass-all="official"]'),homebrew=page.locator('[data-subclass-all="homebrew"]');
    assert(await official.isChecked());assert(!await homebrew.isChecked());
    for(const missing of coverage.missing)assert(await page.locator(`[data-subclass-choice="${missing.name}"]`).isDisabled());
    await homebrew.check();
    for(const id of homebrewIds)assert(await page.locator(`[data-subclass-choice="${id}"]`).isChecked());
    await official.uncheck();
    assert.equal(await page.locator('[data-subclass-group="official"]:checked').count(),0);
    for(const id of homebrewIds)assert(await page.locator(`[data-subclass-choice="${id}"]`).isChecked());
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    const onlyCustomId=await page.evaluate(()=>localStorage.getItem('tomeforge-project'));
    const onlyCustom=(await request(`/api/projects/${onlyCustomId}`)).value;
    assert.equal(onlyCustom.blocks[0].includeHomebrew,true);
    const onlyCustomResolved=(await request('/api/resolve',onlyCustom)).value;
    assert.deepEqual(onlyCustomResolved.blocks[0].records.filter((r:any)=>r.type==='subclass').map((r:any)=>r.id).sort(),homebrewIds.toSorted());
    await official.check();
    await homebrew.uncheck();
    assert(await official.isChecked());
    for(const id of homebrewIds)assert(!await page.locator(`[data-subclass-choice="${id}"]`).isChecked());
    await official.uncheck();
    const selected=['Oath of the Ancients','Oath of Devotion'];
    for(const name of selected)await page.locator(`[data-subclass-choice="${name}"]`).check();
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    const projectId=await page.evaluate(()=>localStorage.getItem('tomeforge-project'));
    const saved=(await request(`/api/projects/${projectId}`)).value;
    assert.deepEqual(saved.blocks[0].subclass.toSorted(),selected.toSorted());
    assert.equal(saved.blocks[0].includeHomebrew,false);
    assert(await official.evaluate((el:HTMLInputElement)=>el.indeterminate));
    const resolved=(await request('/api/resolve',saved)).value;
    assert.deepEqual(resolved.blocks[0].records.filter((r:any)=>r.type==='subclass').map((r:any)=>bootstrap.subclasses.find((s:any)=>s.id===r.id).canonicalName).sort(),selected.toSorted());
    await page.reload();await page.waitForSelector('.block-card');
    await page.locator('.block-card').first().click();
    for(const name of selected)assert(await page.locator(`[data-subclass-choice="${name}"]`).isChecked());
    await page.locator('[data-subclass-choice="Oath of Devotion"]').uncheck();
    await page.locator('[data-subclass-choice="Oath of the Ancients"]').uncheck();
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    const core=(await request(`/api/projects/${projectId}`)).value;
    const coreResolved=(await request('/api/resolve',core)).value;
    assert.deepEqual(coreResolved.blocks[0].records.map((r:any)=>r.type),['class']);
    await page.screenshot({path:path.join(ROOT,'output/gui-paladin-coverage.png'),fullPage:true});
    const pub=(await request('/api/bootstrap?private=false')).value;
    assert.equal(pub.classCoverage.find((c:any)=>c.className==='Paladin').expected,1);
  }finally{await browser.close();}
});

test('browser authors, previews, saves and adds a homebrew subclass',{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(gui.url);await page.waitForSelector('.library-row');await page.locator('#new-project').click();await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');await page.locator('#homebrew-open').click();
  await page.locator('#hb-name').fill('Circle of Lanterns');await page.locator('#hb-author').fill('Woodland author');await page.locator('#hb-description .tiptap').fill('Protect the lights of the ancient woods.');
  await page.locator('#hb-navigation [data-section=features]').click();if(!await page.locator('.homebrew-feature [data-name]').first().isVisible())await page.locator('.homebrew-feature > summary').first().click();
  await page.locator('.homebrew-feature [data-name]').nth(0).fill('Lantern Light');await page.locator('.homebrew-feature [data-description] .tiptap').nth(0).fill('You kindle a brilliant lantern.');
  await page.locator('#hb-add-feature').click();await page.locator('.homebrew-feature [data-name]').nth(1).fill('Forest Beacon');await page.locator('.homebrew-feature [data-description] .tiptap').nth(1).fill('You guide companions through the trees.');
  await page.locator('#hb-navigation [data-section=spells]').click();await page.locator('#hb-add-grant').click();await page.locator('.homebrew-grant [aria-label="Find spells"]').fill('Guidance');
  await page.locator('.homebrew-grant [data-spell-id]').first().check();
  await page.locator('#homebrew-preview').click();await page.frameLocator('#homebrew-preview-frame').getByText('You kindle a brilliant lantern.').waitFor();
  await page.locator('#homebrew-edit-tab').click();await page.screenshot({path:path.join(ROOT,'output/gui-homebrew-editor.png'),fullPage:true});
  await page.locator('#homebrew-save').click();await page.locator('#homebrew-status').filter({hasText:'Saved to library'}).waitFor();
  const saved=(await request('/api/homebrew/subclasses')).value.find((r:any)=>r.name==='Circle of Lanterns');assert(saved);
  const original=(await request(`/api/homebrew/subclasses/${saved.id}`)).value;
  await page.locator('#hb-navigation [data-section=features]').click();if(!await page.locator('.homebrew-feature [data-description] .tiptap').nth(0).isVisible())await page.locator('.homebrew-feature > summary').first().click();await page.locator('.homebrew-feature [data-description] .tiptap').nth(0).fill('You kindle a silver lantern.');await page.locator('#homebrew-save').click();await page.locator('#homebrew-status').filter({hasText:'Saved to library'}).waitFor();
  const updated=(await request(`/api/homebrew/subclasses/${saved.id}`)).value;assert.equal(updated.features[0].id,original.features[0].id);
  await page.locator('#homebrew-add-book').click();await page.locator('#homebrew-dialog').waitFor({state:'hidden'});await page.locator('.card-title').filter({hasText:'Circle of Lanterns'}).waitFor();
  const detail=await request(`/api/records/${saved.id}?private=true`);assert.equal(detail.status,200);
  await page.locator('#generate').click();
  await page.waitForFunction(()=>document.querySelector('#download')?.hasAttribute('href'),undefined,{timeout:60000});
  const href=await page.locator('#download').getAttribute('href');
  const html=await page.request.get(gui.url+href!.replace('.pdf','.html'));assert.match(await html.text(),/You kindle a silver lantern/);assert.match(await html.text(),/Forest Beacon/);
  const manifest=await page.request.get(gui.url+href!.replace('.pdf','.manifest.json'));const built=await manifest.json();assert(built.references.some((r:any)=>r.id===saved.id));
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

test('visual editor preserves formatting, tables, feature copies, legacy content and recovered drafts',{timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});await page.goto(gui.url);await page.waitForSelector('.library-row');await page.locator('#homebrew-open').click();
 await page.locator('#hb-name').fill('Circle of Visual Tests');await page.locator('#hb-author').fill('Visual author');await page.locator('#hb-description .tiptap').fill('A formatted introduction.');
 await page.locator('#hb-navigation [data-section=features]').click();if(!await page.locator('.homebrew-feature [data-name]').first().isVisible())await page.locator('.homebrew-feature > summary').first().click();
 const first=page.locator('.homebrew-feature').first();await first.locator('[data-name]').fill('Guardian');
 const body=first.locator('[data-description] .tiptap');await body.click();await page.keyboard.press('Control+b');await page.keyboard.type('Bright guardian');await page.keyboard.press('Control+b');await page.keyboard.type(' protects the wood.');
 await first.locator('[data-description] .hb-menu > summary').click();await first.getByRole('button',{name:'Insert reference',exact:true}).click({force:true});await first.getByRole('searchbox',{name:'Find inline reference'}).fill('Guidance');await first.locator('.reference-results button').first().click();
 await first.locator('.block-insert > summary').click();await first.locator('.block-insert').getByRole('button',{name:'Table',exact:true}).click();await first.getByRole('textbox',{name:'Row 1 column 1',exact:true}).fill('2');await first.getByRole('textbox',{name:'Row 1 column 2',exact:true}).fill('Radiant light');
 await first.getByLabel('Feature actions',{exact:true}).click();await first.getByRole('button',{name:'Duplicate feature',exact:true}).click();await page.locator('.homebrew-feature [data-name]').nth(1).fill('Second guardian');
 await page.reload();await page.waitForSelector('.library-row');await page.locator('#homebrew-open').click();await page.locator('#hb-name').waitFor();if(await page.locator('#homebrew-resume').isVisible())await page.locator('#homebrew-resume').click();assert.equal(await page.locator('#hb-name').inputValue(),'Circle of Visual Tests');
 await page.locator('#homebrew-save').click();await page.locator('#homebrew-status').filter({hasText:'Saved to library'}).waitFor();
 const saved=(await request('/api/homebrew/subclasses')).value.find((r:any)=>r.name==='Circle of Visual Tests');const d=(await request(`/api/homebrew/subclasses/${saved.id}`)).value;
 assert.match(d.features[0].description,/\*\*Bright guardian\*\*/);assert.match(d.features[0].description,/tomeforge:/);assert.equal(d.features[0].blocks[0].rows[0][1],'Radiant light');assert.notEqual(d.features[0].id,d.features[1].id);
 await page.locator('#homebrew-close').click();const legacy='{{note\nKeep this exact legacy content.\n}}\n\n<div class="wide">More legacy</div>';d.description=legacy;const update=await request(`/api/homebrew/subclasses/${saved.id}`,d,'PUT');assert.equal(update.status,200);
 await page.locator('#homebrew-open').click();await page.locator('#homebrew-library').selectOption(saved.id);await page.locator('#hb-description details').waitFor();await page.locator('#hb-description .tiptap').fill('New visual paragraph.');await page.locator('#homebrew-save').click();await page.locator('#homebrew-status').filter({hasText:'Saved to library'}).waitFor();
 const reopened=(await request(`/api/homebrew/subclasses/${saved.id}`)).value;assert.equal(reopened.description,legacy+'\n\nNew visual paragraph.');assert.equal(reopened.features[0].id,d.features[0].id);
 await page.setViewportSize({width:680,height:900});assert(await page.locator('#homebrew-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }finally{await browser.close();}
});

test('homebrew menu accepts options from a running server without reference metadata',{timeout:30000},async()=>{
 const browser=await chromium.launch({headless:true});try{const page=await browser.newPage();const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.route('**/api/homebrew/options',async route=>{const response=await route.fetch();const value=await response.json();delete value.references;await route.fulfill({response,json:value});});await page.goto(gui.url);await page.waitForSelector('.library-row');await page.locator('#homebrew-open').click();await page.locator('#hb-name').waitFor();await page.locator('#hb-name').fill('Compatible editor');await page.locator('#hb-live-body').getByRole('heading',{name:'Compatible editor'}).waitFor();assert.deepEqual(errors,[]);}finally{await browser.close();}
});
