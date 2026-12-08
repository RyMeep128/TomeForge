import { introductions, type BookProject, type BookBlock, type BlockType, type RecordSummary, type Resolution, type BuildJob } from './types.js';
import { setupHomebrew } from './homebrew-app.js';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const select = (id: string) => $<HTMLSelectElement>(id);
const dialog = $<HTMLDialogElement>('dialog');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]!);
const nice = (s: string) => s.replaceAll('_',' ').replace(/\b\w/g, c => c.toUpperCase());
let project: BookProject, bootstrap: any, resolution: Resolution | undefined, currentBlock = '', offset = 0, total = 0;
let checked = new Set<string>(), pageRecords: RecordSummary[] = [], selectedRecords = new Map<string, RecordSummary>();
let saveTimer: ReturnType<typeof setTimeout> | undefined, resolveTimer: ReturnType<typeof setTimeout> | undefined, searchTimer: ReturnType<typeof setTimeout> | undefined;
let savePromise: Promise<void> | undefined, editVersion = 0, savedVersion = 0, resolveSequence = 0, librarySequence = 0, detailSequence = 0, catalogVersion = 1;
let latestJob: BuildJob | undefined, lastSuccess: BuildJob | undefined, tab: 'section'|'preview' = 'section', dragging: { type: 'record'|'block'; id: string } | undefined;
let transitioning = true;
const symbols: Record<BlockType,string> = { intro:'◈', class:'♜', spells:'✧', bestiary:'♞', feats:'◆', races:'◉', entry:'▤', notes:'✎' };

async function api<T = any>(path: string, data?: unknown, method?: string): Promise<T> {
  const response = await fetch(path, { method: method ?? (data === undefined ? 'GET' : 'POST'), ...(data === undefined ? {} : { headers: { 'Content-Type':'application/json' }, body: JSON.stringify(data) }) });
  const value = await response.json(); if (!response.ok) { const error = new Error(value.error ?? 'Request failed'); (error as any).status = response.status; throw error; } return value;
}
function notice(message: string) { $('notice').textContent = message; $('notice').hidden = false; }
$('notice').onclick = () => $('notice').hidden = true;
function options(values: { value: string; label: string; disabled?: boolean }[], value: string) { return values.map(o => `<option value="${esc(o.value)}" ${o.value === value ? 'selected' : ''} ${o.disabled?'disabled':''}>${esc(o.label)}</option>`).join(''); }
function field(name: string, label: string, value: string, choices?: {value:string;label:string;disabled?:boolean}[], type = 'text') {
  return `<label class="field"><span>${esc(label)}</span>${choices ? `<select data-field="${name}">${options(choices,value)}</select>` : `<input data-field="${name}" type="${type}" value="${esc(value)}">`}</label>`;
}
function checkbox(name: string, label: string, value: boolean) { return `<label class="check-field"><input type="checkbox" data-field="${name}" ${value ? 'checked' : ''}>${esc(label)}</label>`; }
function markDirty() {
  editVersion++; $('save-status').textContent = 'Unsaved changes';
  clearTimeout(saveTimer); saveTimer = setTimeout(() => void save().catch(handleSaveError), 650);
  clearTimeout(resolveTimer); resolveTimer = setTimeout(() => void resolve(), 250); renderPreviewStatus();
}
function handleSaveError(e: any) {
  $('save-status').textContent = 'Save failed'; notice(e.message);
  if (e.status === 409) {
    showDialog('Project changed in another tab', `<p>Your local draft is preserved. Reload the saved project or save this draft as a new project.</p><button id="conflict-copy" class="primary">Save draft as copy</button> <button id="conflict-reload">Reload saved version</button>`);
    $('conflict-copy').onclick = () => void duplicate(); $('conflict-reload').onclick = () => void openProject(project.id);
  }
}
async function save() {
  clearTimeout(saveTimer);
  if (savePromise) { await savePromise; if (editVersion !== savedVersion) return save(); return; }
  if (editVersion === savedVersion) return;
  const sentVersion = editVersion, snapshot = structuredClone(project);
  $('save-status').textContent = 'Saving…';
  savePromise = (async () => {
    const saved = await api<BookProject>(`/api/projects/${snapshot.id}`, snapshot, 'PUT');
    if (project.id === saved.id) { project.revision = saved.revision; savedVersion = sentVersion; $('save-status').textContent = editVersion === savedVersion ? 'All changes saved' : 'Unsaved changes'; }
  })();
  try { await savePromise; } finally { savePromise = undefined; }
  if (editVersion !== savedVersion) return save();
}
async function resolve() {
  const sequence = ++resolveSequence;
  try { const result = await api<Resolution>('/api/resolve', project); if (sequence !== resolveSequence) return; resolution = result; renderOutline(); if (tab === 'section' && currentBlock) renderInspector(false); }
  catch (e) { notice((e as Error).message); }
}
async function openProject(id: string) {
  setTransition(true,'Opening book…');
  try {
  clearTimeout(saveTimer); clearTimeout(resolveTimer); resolveSequence++; detailSequence++;
  project = await api<BookProject>(`/api/projects/${id}`); localStorage.setItem('tomeforge-project', project.id);
  bootstrap=await api(`/api/bootstrap?private=${project.settings.includePrivate}`);
  currentBlock = ''; resolution = undefined; editVersion = savedVersion = 0; checked.clear(); selectedRecords.clear(); latestJob = lastSuccess = undefined;
  $('save-status').textContent = 'All changes saved'; input('book-title').value = project.title; dialog.close();
  renderOutline(); renderInspector(); renderPreviewStatus(); void loadLibrary(); void resolve();
  const jobs = await api<BuildJob[]>(`/api/project-builds/${id}`).catch(() => []);
  if (project.id !== id) return;
  latestJob = jobs[0]; lastSuccess = jobs.find(j => j.state === 'succeeded'); renderPreviewStatus();
  if (latestJob && ['building','queued'].includes(latestJob.state)) void pollBuild(latestJob.id);
  } finally { setTransition(false); }
}
function setTransition(value: boolean, message?: string) {
  transitioning=value;(document.querySelector('.workspace') as HTMLElement).inert=value;
  for(const id of ['new-project','open-project','duplicate-project','settings'])$<HTMLButtonElement>(id).disabled=value;
  if(message)$('save-status').textContent=message;
  $<HTMLButtonElement>('generate').disabled=value||!!latestJob&&['queued','building'].includes(latestJob.state);
}
async function newBook() { setTransition(true,'Creating book…');try{await save();$('save-status').textContent='Creating book…';const p = await api<BookProject>('/api/projects', {}); await openProject(p.id);}finally{setTransition(false);} }
async function duplicate() { const p = await api<BookProject>('/api/projects', { copy: project }); editVersion = savedVersion = 0; await openProject(p.id); }
function newBlock(type: BlockType): BookBlock {
  const base = { id: crypto.randomUUID(), title: ({ intro:'Introduction', class:'Class rules', spells:'Spells', bestiary:'Creatures', feats:'Feats', races:'Races', entry:'', notes:'Notes' })[type], front: !['entry','notes'].includes(type) };
  if (type === 'intro') return { ...base, type, guideId:'general' };
  if (type === 'class') return { ...base, type, className:'Druid', subclass:'all', includeHomebrew:false };
  if (type === 'spells') return { ...base, type, filters: { class:'Druid', groupBy:'level' }, excludedIds:[] };
  if (type === 'bestiary') return { ...base, type, filters: { type:'Beast', maxCR:'1', groupBy:'CR' }, excludedIds:[] };
  if (type === 'notes') return { ...base, type, markdown:'' };
  if (type === 'feats' || type === 'races') return { ...base, type, recordIds:[], chosenSpellIds:[] };
  return { ...base, type, recordId:'' };
}
function addBlock(block: BookBlock, beforeId?: string) {
  const index = project.blocks.findIndex(b => b.id === beforeId); project.blocks.splice(index < 0 ? project.blocks.length : index, 0, block);
  currentBlock = block.id; tab = 'section'; markDirty(); renderOutline(); renderInspector(); setTab('section');
}
function addRecord(record: RecordSummary, beforeId?: string) {
  if (['feat','race','subrace'].includes(record.type)) {
    const type = record.type === 'feat' ? 'feats' : 'races';
    const active = project.blocks.find(b=>b.id===currentBlock);
    if (!beforeId && active?.type === type) {
      if (!active.recordIds.includes(record.id)) active.recordIds.push(record.id);
      markDirty();renderOutline();renderInspector();return;
    }
    const block = newBlock(type);
    if (block.type === 'feats' || block.type === 'races') block.recordIds = [record.id];
    addBlock(block,beforeId);return;
  }
  addBlock({ ...newBlock('entry'), type:'entry', recordId:record.id, title:record.name }, beforeId);
}
function reorder(id: string, beforeId?: string) {
  if (id === beforeId) return; const from = project.blocks.findIndex(b => b.id === id); if (from < 0) return;
  const block = project.blocks.splice(from,1)[0]!; const index = project.blocks.findIndex(b => b.id === beforeId); project.blocks.splice(index < 0 ? project.blocks.length : index,0,block);
  markDirty(); renderOutline();
}
function renderOutline() {
  $('empty-book').hidden = !!project.blocks.length;
  $('book-count').textContent = project.blocks.length ? `${project.blocks.length} sections · ${resolution?.count ?? '…'} selections` : 'Your book starts here';
  $('outline').innerHTML = project.blocks.map((b,index) => {
    const r = resolution?.blocks.find(r => r.id === b.id), count = r?.records.length ?? 0;
    const label = b.type === 'spells' ? `${b.filters.class || 'All classes'} · ${count} spells` : b.type === 'bestiary' ? `${b.filters.type || 'All creature types'} · ${count} creatures` : b.type === 'class' ? `${b.className} · ${b.subclass === 'all' ? 'All available subclasses' : b.subclass === 'none' ? 'Core class only' : Array.isArray(b.subclass) ? `${b.subclass.length} selected subclasses` : 'Selected subclass'}` : b.type === 'intro' ? introductions.find(g => g.id === b.guideId)?.name : b.type === 'entry' ? r?.records[0]?.source ?? 'Individual library entry' : 'Your own words';
    return `<article class="block-card ${b.id === currentBlock ? 'selected' : ''}" data-block="${b.id}" draggable="true" tabindex="0" aria-label="${esc(b.title || nice(b.type))}"><div class="card-main"><span class="handle" aria-hidden="true">⠿</span><span class="card-symbol" aria-hidden="true">${symbols[b.type]}</span><div class="card-text"><h2 class="card-title">${esc(b.title || nice(b.type))}</h2><div class="card-description">${esc(label)}${b.front ? ' · Front-facing section' : ''}${r?.error ? ' · Needs attention' : ''}</div></div></div><div class="card-buttons"><button data-action="up" ${index === 0 ? 'disabled' : ''} aria-label="Move ${esc(b.title)} up">↑ Up</button><button data-action="down" ${index === project.blocks.length-1 ? 'disabled' : ''} aria-label="Move ${esc(b.title)} down">↓ Down</button><button data-action="remove" aria-label="Remove ${esc(b.title)}">Remove</button></div></article>`;
  }).join('');
  const automatic=resolution?.blocks.filter(r=>!project.blocks.some(b=>b.id===r.id))??[];
  for(const r of automatic) $('outline').insertAdjacentHTML('beforeend',`<article class="block-card"><div class="card-main"><span class="card-symbol">✧</span><div class="card-text"><h2 class="card-title">Spells from feats and races</h2><div class="card-description">${r.records.length} spells · Added automatically</div></div></div><button id="customize-granted-spells">Customize spell list</button></article>`);
  if($('customize-granted-spells'))$('customize-granted-spells').onclick=()=>{const block=newBlock('spells');if(block.type==='spells')block.filters={grantedOnly:'true',groupBy:'level'};addBlock(block);};
  $('outline').querySelectorAll<HTMLElement>('[data-block]').forEach(card => {
    const id = card.dataset.block!;
    card.onclick = event => {
      const action = (event.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (action) {
        const index = project.blocks.findIndex(b => b.id === id);
        if (action === 'remove') { project.blocks.splice(index,1); if (currentBlock === id) currentBlock=''; }
        else { const other = action === 'up' ? index-1 : index+1; if (other >= 0 && other < project.blocks.length) [project.blocks[index],project.blocks[other]]=[project.blocks[other]!,project.blocks[index]!]; }
        markDirty(); renderOutline(); renderInspector(); return;
      }
      currentBlock=id; renderOutline(); setTab('section');
    };
    card.onkeydown = e => { if (e.target === card && (e.key==='Enter'||e.key===' ')) { e.preventDefault(); currentBlock=id; renderOutline();setTab('section'); } };
    card.ondragstart = e => { dragging={type:'block',id}; e.dataTransfer?.setData('text/plain',id); if (e.dataTransfer) e.dataTransfer.effectAllowed='move'; };
    card.ondragover = e => e.preventDefault(); card.ondrop = e => { e.preventDefault();e.stopPropagation();drop(id); };
  });
}
function drop(beforeId?: string) {
  if (!dragging) return;
  if (dragging.type === 'block') reorder(dragging.id,beforeId);
  else { const r=pageRecords.find(r=>r.id===dragging!.id); if(r) addRecord(r,beforeId); }
  dragging=undefined; $('outline').classList.remove('drag-over');
}
function renderInspector(preserveInput = false) {
  if (tab !== 'section') return;
  if (preserveInput || $('inspector-content').contains(document.activeElement) && ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement!.tagName)) return;
  const block = project.blocks.find(b=>b.id===currentBlock);
  if (!block) { $('inspector-content').innerHTML='<div class="inspector-empty"><p class="eyebrow">MAKE IT YOURS</p><h2>Every section has a story.</h2><p>Select a section to choose its content and filters, or open a library entry to read it.</p></div>';return; }
  let html=`<p class="eyebrow">${nice(block.type)} SECTION</p><h2>${esc(block.title || nice(block.type))}</h2>${field('title',block.type==='intro'?'Outline label':'Section title',block.title)}${block.type==='intro' ? '' : checkbox('front','Start on a front-facing page',block.front)}`;
  if (block.type==='intro') html+=field('guideId','Introduction',block.guideId,introductions.map(g=>({value:g.id,label:g.name})))+'<p class="help">Uses the existing beginner lessons, including their page breaks and diagrams.</p>';
  if (block.type==='feats'||block.type==='races') {
    const choices:RecordSummary[]=bootstrap[block.type]??[];
    html+=`<p class="help">Select individual ${block.type==='feats'?'feats':'races or subraces'}. Granted spells are added to your spell list automatically, even when its class or level filters differ. You can still exclude a spell there.</p><label class="field"><span>Search ${block.type}</span><input data-selection-search type="search"></label><div class="match-list">${choices.map(r=>`<label class="match-row" data-selection-name="${esc(r.name.toLowerCase())}"><input type="checkbox" data-section-record="${r.id}" ${block.recordIds.includes(r.id)?'checked':''}><span>${esc(r.name)} <span class="record-meta">${esc(r.source)}${r.type==='subrace'?' · Subrace':''}</span></span></label>`).join('')}</div>`;
    html+=`<details><summary>Choose optional spells (${block.chosenSpellIds.length} selected)</summary><p class="help">For choices such as Magic Initiate or a High Elf cantrip, select the spells allowed by the feature. Check its text for the class, level, school, and number allowed.</p><label class="field"><span>Search optional spells</span><input data-spell-choice-search type="search"></label><div class="match-list">${(bootstrap.spellChoices as RecordSummary[]).map(r=>`<label class="match-row" data-spell-choice-name="${esc(r.name.toLowerCase())}"><input type="checkbox" data-chosen-spell="${r.id}" ${block.chosenSpellIds.includes(r.id)?'checked':''}><span>${esc(r.name)} <span class="record-meta">${r.level===0?'Cantrip':`Level ${r.level}`} · ${esc(r.source)}</span></span></label>`).join('')}</div></details>`;
  }
  if (block.type==='class') {
    html+=field('className','Class',block.className,bootstrap.classes.map((c:string)=>{const coverage=bootstrap.classCoverage?.find((v:any)=>v.className===c);return {value:c,label:c+(coverage?.classAvailable===false?' — class text missing':''),disabled:coverage?.classAvailable===false};}));
    const ids=new Set(bootstrap.classIds.filter((c:any)=>c.name===block.className).map((c:any)=>c.id));
    const children=[...new Set<string>(bootstrap.subclasses.filter((s:any)=>ids.has(s.parentClassId)&&s.origin!=='homebrew').map((s:any)=>s.canonicalName??s.name))].sort();
    const custom=bootstrap.subclasses.filter((s:any)=>ids.has(s.parentClassId)&&s.origin==='homebrew');
    const coverage=bootstrap.classCoverage?.find((c:any)=>c.className===block.className);
    const choices=[...children.map(c=>({value:c,label:c,group:'official',disabled:false})),...custom.map((c:any)=>({value:c.id,label:`${c.name} · Homebrew`,group:'homebrew',disabled:false})),...(coverage?.missing??[]).map((c:any)=>({value:c.name,label:`${c.name} — text not imported`,group:'official',disabled:true}))];
    const saved=Array.isArray(block.subclass)?block.subclass:block.subclass==='none'?[]:block.subclass==='all'?choices.filter(c=>!c.disabled&&(c.group==='official'||block.includeHomebrew)).map(c=>c.value):[block.subclass];
    const selected=saved.map(value=>{const child=bootstrap.subclasses.find((s:any)=>s.id===value||s.name===value);return child?.origin==='homebrew'?child.id:child?.canonicalName??value;});
    html+=`<fieldset><legend>Subclasses</legend><p class="help">Check the subclasses to include. Leave all unchecked for the core class only.</p>${['official','homebrew'].map(group=>{
      const available=choices.filter(c=>c.group===group&&!c.disabled),count=available.filter(c=>selected.includes(c.value)).length;
      return `<label class="check-field"><input type="checkbox" data-subclass-all="${group}" ${available.length&&count===available.length?'checked':''} ${count&&count<available.length?'data-partial="true"':''} ${available.length?'':'disabled'}>Check all ${group}</label>`;
    }).join('')}<div class="match-list">${choices.map(c=>`<label class="check-field"><input type="checkbox" data-subclass-choice="${esc(c.value)}" data-subclass-group="${c.group}" ${selected.includes(c.value)?'checked':''} ${c.disabled?'disabled':''}>${esc(c.label)}</label>`).join('')}</div></fieldset>`;
    if(coverage)html+=`<p class="help">${coverage.available} of ${coverage.expected??'?'} inventoried subclasses have text. Scope: ${esc(coverage.scope.join(', '))}. Missing entries cannot be printed.</p>`;

  }
  if (block.type==='spells'||block.type==='bestiary') {
    const f=block.filters, any=[{value:'',label:'Any'}], booleans=[{value:'',label:'Any'},{value:'true',label:'Yes'},{value:'false',label:'No'}];
    if(block.type==='spells') {
      html+=checkbox('filter:grantedOnly','Only spells granted by selected feats and races',f.grantedOnly==='true')+'<p class="help">Spells from your selected feats and races are included automatically. Uncheck individual spells below to exclude them.</p>';
      html+=field('filter:class','Class',f.class??'',[{value:'',label:'All classes'},...bootstrap.classes.map((c:string)=>({value:c,label:c}))]);
      const levels=Array.from({length:10},(_,i)=>({value:String(i),label:i===0?'Cantrip':String(i)}));
      html+=field('filter:level','Exact spell level',f.level??'',[...any,...levels])+field('filter:maxLevel','Maximum spell level',f.maxLevel??'',[...any,...levels]);
      html+=field('filter:ritual','Ritual',f.ritual??'',booleans)+field('filter:concentration','Concentration',f.concentration??'',booleans);
      html+=checkbox('filter:includeSubclasses','Include researched subclass spell access',f.includeSubclasses==='true')+checkbox('filter:includeOptional','Include researched optional spell access',f.includeOptional==='true');
    } else {
      html+=field('filter:type','Creature type',f.type??'',[...any,...['Aberration','Beast','Celestial','Construct','Dragon','Elemental','Fey','Fiend','Giant','Humanoid','Monstrosity','Ooze','Plant','Undead'].map(c=>({value:c,label:c}))]);
      html+=field('filter:minCR','Minimum challenge rating',f.minCR??'')+field('filter:maxCR','Maximum challenge rating',f.maxCR??'');
      html+=field('filter:allowSwim','Allow swimming creatures',f.allowSwim??'',booleans)+field('filter:allowFly','Allow flying creatures',f.allowFly??'',booleans);
      html+=field('filter:wildShapeLevel','Wild Shape — Druid level',f.wildShapeLevel??'',any.concat(Array.from({length:19},(_,i)=>({value:String(i+2),label:String(i+2)}))));
      html+=field('filter:circle','Wild Shape circle',f.circle??'',[{value:'',label:'Standard limits'},{value:'Moon',label:'Circle of the Moon'}]);
      html+=field('filter:summonableBy','Summoning relationship',f.summonableBy??'',any.concat(['Druid','find-familiar','conjure-animals','conjure-elemental','conjure-minor-elementals','conjure-woodland-beings','giant-insect'].map(c=>({value:c,label:nice(c.replaceAll('-',' '))}))));
    }
    html+=field('filter:source','Sourcebook',f.source??'',[...any,...bootstrap.sources.map((s:string)=>({value:s,label:s}))]);
    html+=field('filter:groupBy','Group entries',f.groupBy??'',[{value:'',label:'Alphabetical'},{value:block.type==='spells'?'level':'CR',label:block.type==='spells'?'Spell level':'Challenge rating'}]);
  }
  if(block.type==='notes') html+=`<label class="field"><span>Text · Markdown supported</span><textarea data-field="markdown">${esc(block.markdown)}</textarea></label>`;
  const r=resolution?.blocks.find(r=>r.id===block.id);
  if(r?.error)html+=`<p class="warning error">${esc(r.error)}</p>`;
  html+=(r?.warnings??[]).map(w=>`<p class="warning">${esc(w)}</p>`).join('');
  if(block.type==='spells'||block.type==='bestiary') {
    const excluded=block.excludedIds, matches=r?.candidates??r?.records??[];
    html+=`<h3>${matches.filter(m=>!excluded.includes(m.id)).length} included · ${matches.length} matching entries</h3><p class="help">Uncheck an entry to exclude it from this section.</p>`;
    if(excluded.length)html+=`<button id="reset-exclusions">Restore ${excluded.length} excluded entries</button>`;
    html+=`<div class="match-list">${matches.map(m=>`<label class="match-row"><input type="checkbox" data-exclude="${m.id}" ${excluded.includes(m.id)?'':'checked'}><span>${esc(m.name)}</span></label>`).join('')}</div>`;
  } else if(block.type!=='class'&&r?.records.length)html+=`<div class="match-list">${r.records.map(m=>`<div class="match-row">${esc(m.name)} <span class="record-meta">${esc(m.source)}</span></div>`).join('')}</div>`;
  $('inspector-content').innerHTML=html;
  $('inspector-content').querySelectorAll<HTMLInputElement>('[data-section-record],[data-chosen-spell]').forEach(control=>control.onchange=()=>{
    if(block.type!=='feats'&&block.type!=='races')return;
    const key=control.dataset.sectionRecord?'recordIds':'chosenSpellIds',id=control.dataset.sectionRecord??control.dataset.chosenSpell!;
    block[key]=block[key].filter(value=>value!==id);if(control.checked)block[key].push(id);
    if(!block.recordIds.length)block.chosenSpellIds=[];
    control.blur();markDirty();renderOutline();
  });
  for(const [inputSelector,rowSelector,nameKey] of [['[data-selection-search]','[data-selection-name]','selectionName'],['[data-spell-choice-search]','[data-spell-choice-name]','spellChoiceName']]) {
    const search=$('inspector-content').querySelector<HTMLInputElement>(inputSelector!);
    if(search)search.oninput=()=>{$('inspector-content').querySelectorAll<HTMLElement>(rowSelector!).forEach(row=>row.hidden=!(row.dataset[nameKey!]??'').includes(search.value.toLowerCase()));};
  }
  $('inspector-content').querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[data-field]').forEach(control=>{
    const update=()=>{
      const name=control.dataset.field!, value=control instanceof HTMLInputElement&&control.type==='checkbox'?control.checked:control.value;
      if(name.startsWith('filter:')&&(block.type==='spells'||block.type==='bestiary')) {const k=name.slice(7);if(value===''||value===false)delete block.filters[k];else block.filters[k]=String(value);}
      else (block as any)[name]=value;
      if(name==='className'&&block.type==='class')block.subclass='all';
      markDirty();renderOutline();
      if(control instanceof HTMLSelectElement||control instanceof HTMLInputElement&&control.type==='checkbox'){control.blur();renderInspector();}
    };
    control.addEventListener(control instanceof HTMLInputElement&&control.type!=='checkbox'||control instanceof HTMLTextAreaElement?'input':'change',update);
  });
  const subclassChoices=[...$('inspector-content').querySelectorAll<HTMLInputElement>('[data-subclass-choice]')];
  const saveSubclassChoices=()=>{
    if(block.type!=='class')return;
    const selected=subclassChoices.filter(c=>c.checked&&!c.disabled);
    block.subclass=selected.map(c=>c.dataset.subclassChoice!);
    block.includeHomebrew=selected.some(c=>c.dataset.subclassGroup==='homebrew');
    markDirty();renderOutline();renderInspector();
  };
  subclassChoices.forEach(c=>c.onchange=()=>{c.blur();saveSubclassChoices();});
  $('inspector-content').querySelectorAll<HTMLInputElement>('[data-subclass-all]').forEach(c=>{
    c.indeterminate=c.dataset.partial==='true';
    c.onchange=()=>{
      subclassChoices.filter(choice=>choice.dataset.subclassGroup===c.dataset.subclassAll&&!choice.disabled).forEach(choice=>choice.checked=c.checked);
      c.blur();saveSubclassChoices();
    };
  });
  $('inspector-content').querySelectorAll<HTMLInputElement>('[data-exclude]').forEach(c=>c.onchange=()=>{if(block.type==='spells'||block.type==='bestiary'){const id=c.dataset.exclude!;block.excludedIds=block.excludedIds.filter(v=>v!==id);if(!c.checked)block.excludedIds.push(id);c.blur();markDirty();renderInspector();}});
  if($('reset-exclusions'))$('reset-exclusions').onclick=()=>{if(block.type==='spells'||block.type==='bestiary'){block.excludedIds=[];markDirty();}};
}
function setTab(next: 'section'|'preview') { tab=next;$('section-tab').classList.toggle('active',next==='section');$('preview-tab').classList.toggle('active',next==='preview');$('inspector-content').hidden=next!=='section';$('preview-content').hidden=next!=='preview';if(next==='section')renderInspector();else renderPreviewStatus(); }
async function showRecord(record: RecordSummary) {
  currentBlock='';renderOutline();setTab('section');const sequence=++detailSequence;
  $('inspector-content').innerHTML='<p class="help">Loading entry…</p>';
  try{const data=await api(`/api/records/${record.id}?private=${project.settings.includePrivate}`);if(sequence!==detailSequence||currentBlock)return;
    const r=data.record;
    $('inspector-content').innerHTML=`<div class="record-detail"><p class="eyebrow">${esc(nice(r.type))}</p><h2>${esc(r.name)}</h2><dl class="metadata-list"><dt>Source</dt><dd>${esc(r.source.book)}${r.source.pages?.length?' · p. '+esc(r.source.pages.join(', ')):''}</dd><dt>Text review</dt><dd>${r.status.reviewed?'Reviewed':'Pending review'}</dd><dt>Metadata</dt><dd>${r.status.verified?'Verified':'Verification incomplete'}</dd><dt>Tags</dt><dd>${esc(r.tags?.join(', ')||'No assigned tags')}</dd></dl><button id="add-detail" class="primary">+ Add to book</button><iframe id="record-preview" class="record-frame" title="Entry text" sandbox></iframe></div>`;
    $<HTMLIFrameElement>('record-preview').src=`/api/records/${record.id}/preview?private=${project.settings.includePrivate}`;$('add-detail').onclick=()=>addRecord(record);
  }catch(e){notice((e as Error).message);}
}
async function loadLibrary() {
  const sequence=++librarySequence;
  try{const result=await api(`/api/library?${new URLSearchParams({search:input('search').value,type:select('library-type').value,source:select('library-source').value,private:String(project.settings.includePrivate),offset:String(offset)})}`);if(sequence!==librarySequence)return;
    pageRecords=result.records;total=result.total;$('library-count').textContent=`${total.toLocaleString()} entries`;
    $('library-results').innerHTML=pageRecords.map(r=>`<div class="library-row" data-record="${r.id}" draggable="true"><input type="checkbox" aria-label="Select ${esc(r.name)}" ${checked.has(r.id)?'checked':''}><button class="record-button"><span class="record-name">${esc(r.name)}</span><span class="record-meta">${esc(nice(r.type))}${r.level!==undefined?' · '+(r.level===0?'Cantrip':'Level '+r.level):''}${r.cr!==undefined?' · CR '+r.cr:''} · ${esc(r.source)}${r.origin==='homebrew'?'<span class="badge">Homebrew</span>':''}${!r.reviewed?'<span class="badge pending">Review pending</span>':''}</span></button></div>`).join('')||'<p class="help">No entries match these filters.</p>';
    $('library-results').querySelectorAll<HTMLElement>('[data-record]').forEach(row=>{
      const r=pageRecords.find(r=>r.id===row.dataset.record)!;
      row.querySelector('button')!.onclick=()=>void showRecord(r);
      row.querySelector('input')!.onchange=e=>{const on=(e.target as HTMLInputElement).checked;if(on){checked.add(r.id);selectedRecords.set(r.id,r);}else{checked.delete(r.id);selectedRecords.delete(r.id);}updateSelected();};
      row.ondragstart=e=>{dragging={type:'record',id:r.id};e.dataTransfer?.setData('text/plain',r.id);};
    });
    $<HTMLButtonElement>('previous-page').disabled=offset===0;$<HTMLButtonElement>('next-page').disabled=offset+50>=total;updateSelected();
  }catch(e){notice((e as Error).message);}
}
function updateSelected(){const b=$<HTMLButtonElement>('add-selected');b.disabled=!checked.size;b.textContent=checked.size?`Add ${checked.size} selected`:'Add selected';}

async function showReferenceIntegrity() {
  const report=await api<any>('/api/references',project);
  showDialog('Reference integrity',`<p>${report.records} selected records · ${report.references.length} discovered references. Final PDF verification runs on every build. Guide includes are also checked during compilation.</p>
    <label class="field"><span>Missing content policy</span><select id="reference-policy">${options([{value:'strict',label:'Strict: require all targets'},{value:'include-dependency',label:'Include dependencies (maximum 50)'}],project.settings.referencePolicy??'strict')}</select></label>
    <p class="help">Review missing entries below. Dependency inclusion creates a Referenced Content appendix and reports all additions in the build manifest.</p>
    <div id="reference-list"></div><button id="reference-save">Save reference settings</button>`);
  $('reference-save').onclick=()=>{project.settings.referencePolicy=select('reference-policy').value as 'strict'|'include-dependency';markDirty();dialog.close();};
  const holder=$('reference-list');
  for(const ref of report.references){
    const card=document.createElement('section');card.className='reference-review';
    card.innerHTML=`<h3>${esc(ref.originName)}</h3><p>${esc(ref.fieldPath)}:${ref.line} · ${esc(ref.status)}</p><blockquote>${esc(ref.originalText)}</blockquote><p>${esc(ref.sourceReference.sourceId)} · ${esc(ref.sourceReference.printedPageStart??ref.sourceReference.section??ref.sourceReference.chapter??'')}</p>
      <button data-origin>Inspect origin</button><label class="field"><span>Find destination in the library</span><input data-search placeholder="Search by name"></label><select data-target multiple aria-label="Reference destinations" size="4"></select><button data-resolve>Use selected destinations</button><button data-external>Use explicit external source citation</button><button data-include ${ref.missingIds.length?'':'hidden'}>Include missing destinations (${ref.missingIds.length})</button><p data-status role="status"></p>`;
    holder.append(card);
    const target=card.querySelector<HTMLSelectElement>('[data-target]')!,search=card.querySelector<HTMLInputElement>('[data-search]')!,status=card.querySelector<HTMLElement>('[data-status]')!;
    const fill=(records:RecordSummary[])=>target.innerHTML=records.map(r=>`<option value="${esc(r.id)}" ${ref.targetContentIds.includes(r.id)?'selected':''}>${esc(r.name)} · ${esc(r.type)} · ${esc(r.source)}</option>`).join('');
    fill(ref.candidates);
    search.oninput=()=>void api<any>(`/api/library?private=${project.settings.includePrivate}&search=${encodeURIComponent(search.value)}`).then(r=>fill(r.records)).catch(e=>notice(e.message));
    card.querySelector<HTMLButtonElement>('[data-origin]')!.onclick=()=>window.open(`/api/records/${ref.originContentId}/preview?private=${project.settings.includePrivate}`,'_blank','noopener');
    const review=async(external:boolean)=>{try{
      const decision=await api<any>('/api/reference-resolution',{project,referenceId:ref.id,targetIds:[...target.selectedOptions].map(o=>o.value),external});
      (project.settings.referenceResolutions??={})[ref.id]=decision;markDirty();status.textContent='Resolution saved in this book. Generate a preview to verify its destination.';
    }catch(e){status.textContent=(e as Error).message;}};
    card.querySelector<HTMLButtonElement>('[data-resolve]')!.onclick=()=>void review(false);
    card.querySelector<HTMLButtonElement>('[data-external]')!.onclick=()=>void review(true);
    card.querySelector<HTMLButtonElement>('[data-include]')!.onclick=()=>{for(const id of ref.missingIds)if(!project.blocks.some(b=>b.type==='entry'&&b.recordId===id))project.blocks.push({...newBlock('entry'),type:'entry',recordId:id,title:''} as BookBlock);markDirty();renderOutline();status.textContent='Missing destinations added to the book outline.';};
  }
}

function showDialog(title: string, html: string){$('dialog-title').textContent=title;$('dialog-body').innerHTML=html;if(!dialog.open)dialog.showModal();}
$('printables-open').onclick=()=>void(async()=>{
  try {
    const items=await api<{id:string;name:string;description:string}[]>('/api/printables');
    showDialog('Printables',items.map(item=>`<article><h3>${esc(item.name)}</h3><p>${esc(item.description)}</p><p><a class="button primary" href="/api/printables/${encodeURIComponent(item.id)}.pdf" target="_blank" rel="noopener">Open parchment PDF ↗</a></p></article>`).join('')+'<p class="help">Print at Actual size / 100% on Letter paper. Fill in the PDF before printing, or write on the printed sheets.</p>');
  } catch(e) { notice((e as Error).message); }
})();
function showSettings(){
  let cover=project.settings.cover?structuredClone(project.settings.cover):undefined;
  const defaultTitle=project.title.replace(/^the\s+/i,'').replace(/\s+handbook$/i,'')||project.title;
  showDialog('Book settings',`<section id="cover-settings"><h3>Cover image</h3><p class="help">Your image is the background. The TomeForge imprint, title, and handbook details are overlaid like the Druid cover.</p>
    <label class="field"><span>Upload cover artwork</span><input id="cover-image" type="file" accept="image/png,image/jpeg,image/webp"></label>
    <p id="cover-upload-status" class="help" role="status">PNG, JPEG, or WebP · up to 12 MB. Portrait artwork works best; the image fills the page.</p>
    <div id="cover-thumbnail" class="cover-thumbnail" hidden><img id="cover-thumbnail-image" alt="Your cover artwork"><div class="cover-mini-shade"></div><div class="cover-mini-text"><p class="cover-mini-imprint">TOMEFORGE</p><p class="cover-mini-the">THE</p><p id="cover-mini-title" class="cover-mini-title"></p><p class="cover-mini-handbook">HANDBOOK</p><hr><p id="cover-mini-subtitle" class="cover-mini-subtitle"></p></div><p class="cover-mini-edition">A CLASS COMPANION · 2014 RULES</p></div>
    <label class="field"><span>Cover title</span><input id="cover-title" maxlength="100" value="${esc(cover?.title??defaultTitle)}"></label>
    <label class="field"><span>Cover subtitle</span><input id="cover-subtitle" maxlength="180" value="${esc(cover?.subtitle??'')}" placeholder="Spells, wild shape & the ancient ways"></label>
    <button id="remove-cover" type="button">Remove cover image</button><p class="help">Generate a new book preview to see the final typography and page layout.</p></section>
    ${checkbox('toc','Include a table of contents',project.settings.toc)}${checkbox('includePrivate','Include configured local private library',project.settings.includePrivate)}<label class="field"><span>Source priority · first preferred</span><input id="source-priority" value="${esc(project.settings.sourcePriority.join(', '))}"></label><p class="help">Publication codes or names, separated by commas. This resolves equivalent versions of the same content. Unresolved ambiguity will appear in the section settings.</p><p class="help">Library metadata is read-only. All pages are generated from reusable content; original PDF pages are never inserted.</p><button id="reference-integrity">Reference integrity</button><button id="save-settings" class="primary">Save settings</button>`);
  $('reference-integrity').onclick=()=>void showReferenceIntegrity().catch(e=>notice(e.message));
  const panel=$('cover-settings'),image=$<HTMLImageElement>('cover-thumbnail-image'),fileInput=$<HTMLInputElement>('cover-image'),status=$('cover-upload-status'),saveButton=$<HTMLButtonElement>('save-settings');
  const coverTitle=input('cover-title'),coverSubtitle=input('cover-subtitle'),thumbnail=$('cover-thumbnail'),remove=$<HTMLButtonElement>('remove-cover');
  function update(){
    thumbnail.hidden=!cover;remove.disabled=!cover;
    if(cover&&image.getAttribute('src')!==`/api/covers/${cover.imageId}`)image.src=`/api/covers/${cover.imageId}`;
    $('cover-mini-title').textContent=coverTitle.value;$('cover-mini-subtitle').textContent=coverSubtitle.value;
    thumbnail.classList.toggle('cover-mini-wide',coverTitle.value.length>18);
  }
  coverTitle.oninput=coverSubtitle.oninput=update;update();
  remove.onclick=()=>{cover=undefined;status.textContent='No custom cover image. Your book will use its text title page.';update();};
  fileInput.onchange=()=>void(async()=>{
    const file=fileInput.files?.[0];if(!file)return;
    if(file.size>12*1024*1024){status.textContent='Choose an image smaller than 12 MB.';fileInput.value='';return;}
    saveButton.disabled=true;fileInput.disabled=true;status.textContent='Uploading and checking your cover image…';
    try{
      const response=await fetch('/api/covers',{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream'},body:file});
      const data=await response.json();if(!response.ok)throw new Error(data.error??'Image upload failed');
      if(!panel.isConnected)return;
      cover={imageId:data.imageId,title:coverTitle.value,subtitle:coverSubtitle.value};status.textContent=`${data.width.toLocaleString()} × ${data.height.toLocaleString()} pixels · Ready to use`;update();
    }catch(e){if(panel.isConnected)status.textContent=(e as Error).message;}
    finally{saveButton.disabled=false;fileInput.disabled=false;}
  })();
  saveButton.onclick=()=>void(async()=>{try{
    if(cover&&!coverTitle.value.trim())throw new Error('Enter a title for your cover.');
    if(cover&&coverTitle.value.length>100)throw new Error('Use a cover title with 100 characters or fewer.');
    if(cover)project.settings.cover={...cover,title:coverTitle.value.trim(),subtitle:coverSubtitle.value.trim()};else delete project.settings.cover;
    project.settings.toc=($('dialog-body').querySelector('[data-field="toc"]') as HTMLInputElement).checked;
    project.settings.includePrivate=($('dialog-body').querySelector('[data-field="includePrivate"]') as HTMLInputElement).checked;
    project.settings.sourcePriority=[...new Set(input('source-priority').value.split(',').map(s=>s.trim()).filter(Boolean))];
    bootstrap=await api(`/api/bootstrap?private=${project.settings.includePrivate}`);dialog.close();markDirty();void loadLibrary();renderInspector();
  }catch(e){notice((e as Error).message);}})();
}
function renderPreviewStatus(){
  if(!project)return;
  const stale=lastSuccess&&(editVersion!==savedVersion||lastSuccess.revision!==project.revision||lastSuccess.catalogVersion!==catalogVersion);
  let message=latestJob?.state==='queued'?'Queued — another book is building.':latestJob?.state==='building'?'Building your book. Measuring pages and preparing the PDF…':latestJob?.state==='failed'?`Build failed: ${latestJob.error}. Your previous successful preview is preserved.`:lastSuccess?`${lastSuccess.pages} pages · Generated by TomeForge${lastSuccess.referenceAudit?.verified?' · Reference integrity verified':''}${stale?' · Preview out of date':''}`:'Generate a preview to see your paginated book.';
  $('build-status').textContent=message;
  const running=!!latestJob&&['queued','building'].includes(latestJob.state);$<HTMLButtonElement>('generate').disabled=running||transitioning;
  const frame=$<HTMLIFrameElement>('book-preview'),download=$<HTMLAnchorElement>('download');frame.hidden=download.hidden=!lastSuccess;
  const auditJob=latestJob?.state==='failed'&&/reference/i.test(latestJob.error??'')?latestJob:lastSuccess?.referenceAudit?lastSuccess:undefined;
  const report=$<HTMLAnchorElement>('reference-report');report.hidden=!auditJob;if(auditJob)report.href=`/artifacts/${auditJob.projectId}/${auditJob.id}/book.reference-audit.txt`;
  if(lastSuccess){const base=`/artifacts/${lastSuccess.projectId}/${lastSuccess.id}/book`;if(frame.getAttribute('src')!==base+'.html')frame.src=base+'.html';download.href=base+'.pdf';}
}
function fitPreview(){
  const frame=$<HTMLIFrameElement>('book-preview'),doc=frame.contentDocument;if(!doc?.getElementById('pages'))return;
  let style=doc.getElementById('gui-fit');if(!style){style=doc.createElement('style');style.id='gui-fit';doc.head.append(style);}
  style.textContent=`@media screen{body{margin:0;padding:8px;background:#e8e9e2}#pages{zoom:${Math.min(1,Math.max(.1,(frame.clientWidth-20)/816))};width:816px}}`;
}
$<HTMLIFrameElement>('book-preview').onload=fitPreview;window.addEventListener('resize',fitPreview);
async function pollBuild(id: string){
  const job=await api<BuildJob>(`/api/builds/${id}`);if(job.projectId!==project.id)return;latestJob=job;
  if(job.state==='succeeded')lastSuccess=job;renderPreviewStatus();
  if(['queued','building'].includes(job.state))setTimeout(()=>void pollBuild(id).catch(e=>notice(e.message)),1000);
  else if(job.warnings?.length)notice(`${job.warnings.length} coverage note(s). Review section settings for details.`);
}
$('generate').onclick=()=>void(async()=>{try{await save();const r=await api<Resolution>('/api/resolve',project);resolution=r;if(!r.valid){notice('Add content or resolve the errors shown in section settings.');renderOutline();currentBlock=r.blocks.find(b=>b.error)?.id??currentBlock;setTab('section');return;}latestJob=await api<BuildJob>('/api/builds',{projectId:project.id});setTab('preview');void pollBuild(latestJob.id);}catch(e){notice((e as Error).message);}})();
$('add-block').onclick=()=>addBlock(newBlock(select('block-type').value as BlockType));
$('starter').onclick=()=>{const intro=newBlock('intro'),cls=newBlock('class'),spells=newBlock('spells'),beasts=newBlock('bestiary');if(beasts.type==='bestiary')beasts.filters={wildShapeLevel:'2',groupBy:'CR'};project.blocks.push(intro,cls,spells,beasts);currentBlock=cls.id;markDirty();renderOutline();setTab('section');};
input('book-title').oninput=()=>{project.title=input('book-title').value||'Untitled handbook';markDirty();};
$('new-project').onclick=()=>void newBook().catch(handleSaveError);
$('duplicate-project').onclick=()=>void duplicate().catch(e=>notice(e.message));
$('open-project').onclick=()=>void(async()=>{try{await save();const projects=await api<{id:string;title:string}[]>('/api/projects');showDialog('Open a book',projects.map(p=>`<button class="project-choice" data-project="${p.id}">${esc(p.title)}</button>`).join('')||'<p>No saved projects yet.</p>');$('dialog-body').querySelectorAll<HTMLElement>('[data-project]').forEach(b=>b.onclick=()=>void openProject(b.dataset.project!).catch(e=>notice(e.message)));}catch(e){handleSaveError(e);}})();
$('settings').onclick=showSettings;$('close-dialog').onclick=()=>dialog.close();
$('section-tab').onclick=()=>setTab('section');$('preview-tab').onclick=()=>setTab('preview');
$('refresh').onclick=()=>void(async()=>{try{await api('/api/library/refresh',{});bootstrap=await api(`/api/bootstrap?private=${project.settings.includePrivate}`);catalogVersion=bootstrap.catalogVersion;void loadLibrary();void resolve();renderPreviewStatus();notice('Library refreshed. Generate a new preview to use updated content.');}catch(e){notice((e as Error).message);}})();
input('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;void loadLibrary();},180);};
for(const id of ['library-type','library-source'])select(id).onchange=()=>{offset=0;void loadLibrary();};
$('previous-page').onclick=()=>{offset=Math.max(0,offset-50);void loadLibrary();};$('next-page').onclick=()=>{offset+=50;void loadLibrary();};
$('add-selected').onclick=()=>{for(const r of selectedRecords.values())addRecord(r);checked.clear();selectedRecords.clear();void loadLibrary();};
for(const id of ['outline','empty-book']){$(id).ondragover=e=>{e.preventDefault();$('outline').classList.add('drag-over');};$(id).ondrop=e=>{e.preventDefault();drop();};}
window.addEventListener('beforeunload',e=>{if(editVersion!==savedVersion){e.preventDefault();e.returnValue='';}});
function refreshLibraryChoices(){
  const type=select('library-type').value,source=select('library-source').value;
  select('library-type').innerHTML='<option value="">All content</option>'+bootstrap.types.map((t:string)=>`<option value="${esc(t)}">${esc(nice(t))}</option>`).join('');
  select('library-source').innerHTML='<option value="">All sources</option>'+bootstrap.sources.map((s:string)=>`<option>${esc(s)}</option>`).join('');
  select('library-type').value=type;select('library-source').value=source;
}
setupHomebrew({api,notice,publish:async()=>{$('generate').click();},preferredSources:()=>project?.settings.sourcePriority??[],
  saved:async version=>{catalogVersion=version;bootstrap=await api(`/api/bootstrap?private=${project.settings.includePrivate}`);refreshLibraryChoices();await loadLibrary();await resolve();renderPreviewStatus();},
  add:async record=>{const enabled=!project.settings.includePrivate;project.settings.includePrivate=true;bootstrap=await api('/api/bootstrap?private=true');refreshLibraryChoices();if(!project.blocks.some(b=>b.type==='entry'&&b.recordId===record.id))addRecord(record);await loadLibrary();notice(enabled?'Subclass added. Your local private library is now enabled.':'Homebrew subclass added to your book.');}
});
async function start(){
  setTransition(true,'Loading library…');
  bootstrap=await api('/api/bootstrap');catalogVersion=bootstrap.catalogVersion;
  select('library-type').innerHTML='<option value="">All content</option>'+bootstrap.types.map((t:string)=>`<option value="${esc(t)}">${esc(nice(t))}</option>`).join('');
  select('library-source').innerHTML='<option value="">All sources</option>'+bootstrap.sources.map((s:string)=>`<option>${esc(s)}</option>`).join('');
  const previous=localStorage.getItem('tomeforge-project');
  if(previous){try{await openProject(previous);return;}catch{localStorage.removeItem('tomeforge-project');}}
  const projects=await api<{id:string}[]>('/api/projects');if(projects.length)await openProject(projects[0]!.id);else{const p=await api<BookProject>('/api/projects',{});await openProject(p.id);}
}
void start().catch(e=>{notice(e.message);$('save-status').textContent='Unable to start';});
