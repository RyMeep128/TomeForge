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

const temporary = await mkdtemp(path.join(os.tmpdir(), 'tomeforge-gui-'));
const catalog = await loadCatalog();
const relations = await readJson<Relations>(path.join(ROOT, 'data/research/druid-relations.json'));
const compiled = spawnSync(process.execPath, [path.join(ROOT,'node_modules/typescript/bin/tsc'), '-p', path.join(ROOT,'editor/tsconfig.json')], { encoding:'utf8', windowsHide:true });
assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
const gui = await startGui({ projectDirectory: path.join(temporary,'projects') });
after(async()=>{await gui.close();});
const home = await fetch(gui.url), cookie = home.headers.get('set-cookie')!.split(';')[0]!;
async function request(route: string, data?: unknown, method?: string) {
  const response = await fetch(gui.url+route,{method:method??(data===undefined?'GET':'POST'),headers:{Cookie:cookie,Origin:gui.url,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  return { status:response.status, value:await response.json() };
}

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

test('browser creates a book, edits filters, reorders, saves, reopens, previews and downloads a generated PDF',{timeout:180000},async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}), page=await context.newPage();
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(gui.url);await page.waitForSelector('.library-row');
    await page.getByRole('button',{name:'New',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#book-title')?.getAttribute('value')!==null&&document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#book-title').fill('Browser acceptance book');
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
    await page.reload();await page.waitForSelector('.block-card');assert.equal(await page.locator('.block-card').count(),4);
    assert.equal(await page.locator('#book-title').inputValue(),'Browser acceptance book');
    await page.locator('#generate').click();
    await page.waitForFunction(()=>document.querySelector('#download')?.getAttribute('href'),{},{timeout:140000});
    const href=await page.locator('#download').getAttribute('href');assert(href);
    const pdf=await context.request.get(gui.url+href);assert.equal(pdf.status(),200);assert.equal((await pdf.body()).subarray(0,4).toString(),'%PDF');
    const html=await context.request.get(gui.url+href.replace('.pdf','.html'));assert.equal(html.status(),200);
    const manifest=await context.request.get(gui.url+href.replace('.pdf','.manifest.json'));
    const data=await manifest.json();assert.deepEqual(data.official,[]);assert(data.selectionSnapshotHash);
    assert(data.references.some((r:any)=>r.type==='creature'));assert(data.references.some((r:any)=>r.type==='spell'));assert(data.references.some((r:any)=>r.type==='subclass'));
    assert(!data.references.some((r:any)=>r.id==='guidance-srd51-2014'&&r.file.includes('book.brew')),'excluded spell stays excluded');
    assert(!Object.keys(data.inputHashes).some(file=>file.endsWith('.pdf')));
    await page.waitForFunction(()=>document.querySelector('#build-status')?.textContent?.includes('pages'));
    await page.screenshot({path:path.join(ROOT,'output/gui-acceptance.png'),fullPage:true});
    const frame=page.frameLocator('#book-preview');await frame.locator('#pages > .page').first().waitFor();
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
  const restarted=await startGui({projectDirectory:path.join(temporary,'projects')});
  try{
    const home=await fetch(restarted.url),session=home.headers.get('set-cookie')!.split(';')[0]!;
    const response=await fetch(`${restarted.url}/api/project-builds/${success.projectId}`,{headers:{Cookie:session}});
    assert((await response.json()).some((j:BuildJob)=>j.id===success.id));
    const pdf=await fetch(`${restarted.url}/artifacts/${success.projectId}/${success.id}/book.pdf`,{headers:{Cookie:session}});assert.equal(pdf.status,200);
  }finally{await restarted.close();}
});

test('GUI reports current Paladin coverage and disables subclasses whose text is missing',{timeout:45000},async()=>{
  const bootstrap=(await request('/api/bootstrap')).value;
  const coverage=bootstrap.classCoverage.find((c:any)=>c.className==='Paladin');
  assert(coverage);assert.equal(coverage.expected,7);
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});await page.goto(gui.url);await page.waitForSelector('.library-row');
    await page.locator('#new-project').click();await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await page.locator('#block-type').selectOption('class');await page.locator('#add-block').click();
    await page.locator('[data-field="className"]').selectOption('Paladin');
    const choices=page.locator('[data-field="subclass"]');
    await page.waitForFunction(()=>document.querySelector('[data-field="subclass"] option[value="all"]')?.textContent?.includes('of 7'));
    const allLabel=await choices.locator('option[value="all"]').textContent();assert(allLabel?.includes(`${coverage.available} of ${coverage.expected}`));
    for(const missing of coverage.missing){
      const option=choices.locator('option').filter({hasText:`${missing.name} — text not imported`});
      assert(await option.isDisabled());
    }
    const conquest=choices.locator('option[value="Oath of Conquest"]');
    assert.equal(await conquest.isDisabled(),coverage.missing.some((c:any)=>c.name==='Oath of Conquest'));
    await choices.selectOption('Oath of the Ancients');
    await page.waitForFunction(()=>document.querySelector('#save-status')?.textContent==='All changes saved');
    await choices.selectOption('all');
    if(coverage.missing.length)await page.waitForFunction(()=>[...document.querySelectorAll('.warning')].some(el=>el.textContent?.includes('Missing text:')));
    else await page.waitForFunction(()=>[...document.querySelectorAll('.warning')].some(el=>el.textContent?.includes('Includes available subclasses')));
    await page.screenshot({path:path.join(ROOT,'output/gui-paladin-coverage.png'),fullPage:true});
    const pub=(await request('/api/bootstrap?private=false')).value;
    assert.equal(pub.classCoverage.find((c:any)=>c.className==='Paladin').expected,1);
  }finally{await browser.close();}
});
