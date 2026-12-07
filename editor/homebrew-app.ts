import type { SubclassDraft, SavedSubclassDraft } from '../compiler/homebrew-subclass-types.js';
import type { RecordSummary } from './types.js';

interface AuthoringOptions {
  classes:(RecordSummary&{selectionLevel:number|null;featureLevels:number[]})[];
  templates:RecordSummary[];spells:RecordSummary[];
}
interface Host {
  api:<T=any>(path:string,data?:unknown,method?:string)=>Promise<T>;
  notice:(text:string)=>void;
  saved:(version:number)=>Promise<void>;
  add:(record:RecordSummary)=>Promise<void>;
  preferredSources:()=>string[];
}
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
export function setupHomebrew(host:Host){
  const dialog=$<HTMLDialogElement>('homebrew-dialog');
  let options:AuthoringOptions,draft:SubclassDraft,dirty=false,busy=false,preview=false;
  let saved:RecordSummary[]=[],currentRecord:RecordSummary|undefined;
  const searches=new Map<string,string>();
  function blank():SubclassDraft{
    const priorities=host.preferredSources(),parents=options.classes.filter(c=>c.name==='Druid');
    parents.sort((a,b)=>{const rank=(c:RecordSummary)=>{const code=c.source==='PHB-2014'?'PHB':c.source==='SRD 5.1'?'SRD51':c.source;const n=priorities.indexOf(code);return n<0?999:n;};return rank(a)-rank(b);});
    const parent=parents[0]??options.classes[0],level=parent?.selectionLevel??1;
    return {revision:0,name:'',author:localStorage.getItem('tomeforge-homebrew-author')??'',parentClassId:parent?.id??'',selectionLevel:level,description:'',tags:[],features:[{name:'',level,description:''}],spellGrants:[],expandedSpellList:[]};
  }
  function changed(){dirty=true;localStorage.setItem('tomeforge-homebrew-draft',JSON.stringify(draft));status('Unsaved changes · draft kept in this browser');}
  function status(text:string){$('homebrew-status').textContent=text;$<HTMLButtonElement>('homebrew-add-book').disabled=busy||dirty||!draft.id;$<HTMLButtonElement>('homebrew-save').disabled=busy;$<HTMLButtonElement>('homebrew-preview').disabled=busy;}
  function field(id:string,label:string,value:unknown,type='text',max?:number){return `<label class="field"><span>${label}</span><input id="${id}" type="${type}" value="${escape(value)}" ${max?`maxlength="${max}"`:''}></label>`;}
  function sidebar(){
    $('homebrew-list').innerHTML=saved.map(r=>`<button class="homebrew-choice ${r.id===draft.id?'active':''}" data-subclass="${r.id}"><strong>${escape(r.name)}</strong><small>${escape(r.author??'Local author')}</small></button>`).join('')||'<p class="help">Your saved subclasses will appear here.</p>';
    $('homebrew-list').querySelectorAll<HTMLElement>('[data-subclass]').forEach(button=>button.onclick=()=>void openSaved(button.dataset.subclass!));
  }
  async function openSaved(id:string){try{draft=await host.api<SavedSubclassDraft>(`/api/homebrew/subclasses/${id}`);currentRecord=saved.find(r=>r.id===id);dirty=false;preview=false;searches.clear();localStorage.removeItem('tomeforge-homebrew-draft');render();}catch(e){status((e as Error).message);}}
  function spellPicker(key:string,selected:string[]){
    const query=(searches.get(key)??'').toLowerCase();
    const matches=options.spells.filter(s=>s.name.toLowerCase().includes(query));
    const list=[...options.spells.filter(s=>selected.includes(s.id)),...matches.filter(s=>!selected.includes(s.id)).slice(0,80)];
    return `<label class="field"><span>Find spells</span><input type="search" data-spell-search="${key}" value="${escape(searches.get(key)??'')}" placeholder="Search spell names"></label><select class="homebrew-spells" data-spell-picker="${key}" multiple size="5" aria-label="${key==='expanded'?'Expanded spell list':'Granted spells'}">${list.map(s=>`<option value="${s.id}" ${selected.includes(s.id)?'selected':''}>${escape(s.name)} · ${s.level===0?'Cantrip':`Spell level ${s.level}`} · ${escape(s.source)}</option>`).join('')}</select><p class="help">${selected.length} selected. Use Ctrl/⌘ to select multiple spells.</p>`;
  }
  function wireSpellPicker(root:HTMLElement){
    root.querySelectorAll<HTMLInputElement>('[data-spell-search]').forEach(input=>input.oninput=()=>{
      searches.set(input.dataset.spellSearch!,input.value);
      const selected=input.dataset.spellSearch==='expanded'?draft.expandedSpellList:draft.spellGrants[Number(input.dataset.spellSearch)]!.spellIds;
      const holder=input.closest<HTMLElement>('[data-picker-holder]')!;
      const cursor=input.selectionStart;holder.innerHTML=spellPicker(input.dataset.spellSearch!,selected);wireSpellPicker(holder);
      const replacement=holder.querySelector<HTMLInputElement>('[data-spell-search]')!;replacement.focus();if(cursor!==null)try{replacement.setSelectionRange(cursor,cursor);}catch{}
    });
    root.querySelectorAll<HTMLSelectElement>('[data-spell-picker]').forEach(select=>select.onchange=()=>{
      const ids=[...select.selectedOptions].map(o=>o.value),key=select.dataset.spellPicker!;
      if(key==='expanded')draft.expandedSpellList=ids;else draft.spellGrants[Number(key)]!.spellIds=ids;
      changed();const help=select.nextElementSibling;if(help)help.textContent=`${ids.length} selected. Use Ctrl/⌘ to select multiple spells.`;
    });
  }
  function render(){
    sidebar();$('homebrew-editor-view').hidden=preview;$('homebrew-preview-view').hidden=!preview;
    $('homebrew-heading').textContent=draft.id?'Edit homebrew subclass':'Create a homebrew subclass';
    const parent=options.classes.find(c=>c.id===draft.parentClassId);
    $('homebrew-editor-view').innerHTML=`<p class="eyebrow">2014 · YOUR HOMEBREW LIBRARY</p>
      <div class="homebrew-basics">${field('hb-name','Subclass name',draft.name,'text',200)}${field('hb-author','Author',draft.author,'text',200)}
      <label class="field"><span>Parent class</span><select id="hb-parent">${options.classes.map(c=>`<option value="${c.id}" ${c.id===draft.parentClassId?'selected':''}>${escape(c.name)} · ${escape(c.source)}</option>`).join('')}</select></label>${field('hb-selection','Subclass selection level',draft.selectionLevel,'number')}</div>
      <label class="field"><span>Introduction · Markdown supported</span><textarea id="hb-description" rows="4">${escape(draft.description)}</textarea></label>
      ${field('hb-tags','Tags · separated by commas',draft.tags.join(', '),'text',1000)}
      <details class="homebrew-template"><summary>Start from an existing subclass</summary><p class="help">Creates your own editable copy. The source record remains unchanged.</p><label class="field"><span>Template</span><select id="hb-template"><option value="">Choose a subclass…</option>${options.templates.map(t=>`<option value="${t.id}">${escape(t.name)} · ${escape(t.source)}</option>`).join('')}</select></label><button id="hb-use-template">Use template</button></details>
      <div class="homebrew-section-heading"><h3>Features by level</h3><button id="hb-add-feature">+ Add feature</button></div>
      <p class="help">${parent?.featureLevels.length?`The ${escape(parent.name)} progression suggests levels ${parent.featureLevels.join(', ')}.`:'Set the level for each feature.'} Describe actions, uses, and recharge in the feature text.</p>
      <div id="hb-features">${draft.features.map((f,i)=>`<section class="homebrew-feature" data-feature-index="${i}"><div class="homebrew-feature-heading"><h4>Feature ${i+1}</h4><div><button data-feature-up="${i}" ${i===0?'disabled':''} aria-label="Move feature ${i+1} up">↑</button><button data-feature-down="${i}" ${i===draft.features.length-1?'disabled':''} aria-label="Move feature ${i+1} down">↓</button><button data-feature-remove="${i}">Remove</button></div></div><div class="homebrew-feature-fields"><label class="field"><span>Name</span><input data-feature-name="${i}" value="${escape(f.name)}" maxlength="200"></label><label class="field"><span>Class level</span><input type="number" min="1" max="20" data-feature-level="${i}" value="${f.level??''}" placeholder="Choose level"></label></div><label class="field"><span>Feature description · Markdown</span><textarea data-feature-description="${i}" rows="5">${escape(f.description)}</textarea></label></section>`).join('')}</div>
      <div class="homebrew-section-heading"><h3>Spell grants</h3><button id="hb-add-grant">+ Add spell grant</button></div><p class="help">These choices print in the subclass. Add spell entries separately to print their full descriptions.</p>
      <div id="hb-grants">${draft.spellGrants.map((g,i)=>`<section class="homebrew-feature" data-grant-index="${i}"><div class="homebrew-feature-heading"><h4>Spell grant ${i+1}</h4><button data-grant-remove="${i}">Remove</button></div><div class="homebrew-feature-fields"><label class="field"><span>Class level</span><input type="number" min="1" max="20" data-grant-level="${i}" value="${g.level??''}"></label><label class="field"><span>Always prepared?</span><select data-grant-prepared="${i}"><option value="" ${g.alwaysPrepared===null?'selected':''}>Choose…</option><option value="true" ${g.alwaysPrepared===true?'selected':''}>Yes</option><option value="false" ${g.alwaysPrepared===false?'selected':''}>As described</option></select></label></div><label class="field"><span>Conditions or choices (optional)</span><input data-grant-condition="${i}" value="${escape(g.condition)}" maxlength="1000"></label><div data-picker-holder>${spellPicker(String(i),g.spellIds)}</div></section>`).join('')}</div>
      <details class="homebrew-template"><summary>Expanded spell list (optional)</summary><p class="help">Adds spell options to the class list without treating them as automatically granted or prepared.</p><div data-picker-holder>${spellPicker('expanded',draft.expandedSpellList)}</div></details>`;
    for(const [id,key] of [['hb-name','name'],['hb-author','author'],['hb-description','description']] as const)$(id).oninput=()=>{draft[key]=($(id) as HTMLInputElement).value;changed();};
    $<HTMLInputElement>('hb-tags').oninput=()=>{draft.tags=[...new Set($<HTMLInputElement>('hb-tags').value.split(',').map(t=>t.trim()).filter(Boolean))];changed();};
    $<HTMLInputElement>('hb-selection').oninput=()=>{draft.selectionLevel=Number($<HTMLInputElement>('hb-selection').value);changed();};
    $<HTMLSelectElement>('hb-parent').onchange=()=>{draft.parentClassId=$<HTMLSelectElement>('hb-parent').value;const parent=options.classes.find(c=>c.id===draft.parentClassId);draft.selectionLevel=parent?.selectionLevel??1;for(const f of draft.features)if(!f.name&&!f.description)f.level=draft.selectionLevel;changed();render();};
    $('hb-add-feature').onclick=()=>{const parent=options.classes.find(c=>c.id===draft.parentClassId),level=parent?.featureLevels.find(n=>!draft.features.some(f=>f.level===n))??draft.selectionLevel;draft.features.push({name:'',level,description:''});changed();render();$('homebrew-editor-view').querySelector<HTMLElement>('[data-feature-index]:last-child')?.scrollIntoView({block:'nearest'});};
    for(const control of $('hb-features').querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('[data-feature-name],[data-feature-level],[data-feature-description]'))control.oninput=()=>{const index=Number(control.dataset.featureName??control.dataset.featureLevel??control.dataset.featureDescription),f=draft.features[index]!;if(control.dataset.featureName!==undefined)f.name=control.value;else if(control.dataset.featureLevel!==undefined)f.level=control.value?Number(control.value):null;else f.description=control.value;changed();};
    $('hb-features').querySelectorAll<HTMLButtonElement>('[data-feature-remove],[data-feature-up],[data-feature-down]').forEach(button=>button.onclick=()=>{const index=Number(button.dataset.featureRemove??button.dataset.featureUp??button.dataset.featureDown);if(button.dataset.featureRemove!==undefined)draft.features.splice(index,1);else{const to=button.dataset.featureUp!==undefined?index-1:index+1;[draft.features[index],draft.features[to]]=[draft.features[to]!,draft.features[index]!];}changed();render();});
    $('hb-add-grant').onclick=()=>{draft.spellGrants.push({level:draft.selectionLevel,spellIds:[],alwaysPrepared:false,condition:''});changed();render();};
    $('hb-grants').querySelectorAll<HTMLInputElement|HTMLSelectElement>('[data-grant-level],[data-grant-prepared],[data-grant-condition]').forEach(control=>control.oninput=()=>{const i=Number(control.dataset.grantLevel??control.dataset.grantPrepared??control.dataset.grantCondition),grant=draft.spellGrants[i]!;if(control.dataset.grantLevel!==undefined)grant.level=control.value?Number(control.value):null;else if(control.dataset.grantPrepared!==undefined)grant.alwaysPrepared=control.value===''?null:control.value==='true';else grant.condition=control.value;changed();});
    $('hb-grants').querySelectorAll<HTMLButtonElement>('[data-grant-remove]').forEach(button=>button.onclick=()=>{draft.spellGrants.splice(Number(button.dataset.grantRemove),1);changed();render();});
    $('hb-use-template').onclick=()=>void(async()=>{const id=$<HTMLSelectElement>('hb-template').value;if(!id){status('Choose a template first.');return;}try{const author=draft.author;draft=await host.api<SubclassDraft>(`/api/homebrew/templates/${id}`);draft.author=author;currentRecord=undefined;preview=false;searches.clear();changed();render();}catch(e){status((e as Error).message);}})();
    wireSpellPicker($('homebrew-editor-view'));status(dirty?'Unsaved changes · draft kept in this browser':draft.id?'Saved to your local homebrew library':'Start with a name, author, and subclass features.');
  }
  async function open(){
    try{options=await host.api<AuthoringOptions>('/api/homebrew/options');saved=await host.api<RecordSummary[]>('/api/homebrew/subclasses');
      if(!draft){const local=localStorage.getItem('tomeforge-homebrew-draft');try{const stored=local?JSON.parse(local):undefined;draft=stored&&Array.isArray(stored.features)&&Array.isArray(stored.spellGrants)&&Array.isArray(stored.tags)&&Array.isArray(stored.expandedSpellList)?stored:blank();dirty=!!stored;}catch{draft=blank();}}
      render();dialog.showModal();
    }catch(e){host.notice((e as Error).message);}
  }
  $('homebrew-open').onclick=()=>void open();$('homebrew-close').onclick=()=>dialog.close();
  $('homebrew-new').onclick=()=>{draft=blank();currentRecord=undefined;dirty=false;preview=false;searches.clear();localStorage.removeItem('tomeforge-homebrew-draft');render();};
  $('homebrew-edit-tab').onclick=()=>{preview=false;$('homebrew-editor-view').hidden=false;$('homebrew-preview-view').hidden=true;};
  $('homebrew-preview').onclick=()=>void(async()=>{busy=true;status('Preparing subclass preview…');try{const result=await host.api<{url:string}>('/api/homebrew/preview',draft);$<HTMLIFrameElement>('homebrew-preview-frame').src=result.url;preview=true;$('homebrew-editor-view').hidden=true;$('homebrew-preview-view').hidden=false;status('Preview includes your current unsaved edits.');}catch(e){status((e as Error).message);}finally{busy=false;status($('homebrew-status').textContent??'');}})();
  $('homebrew-save').onclick=()=>void(async()=>{busy=true;status('Saving subclass…');try{const result=await host.api<{draft:SavedSubclassDraft;record:RecordSummary;catalogVersion:number}>(draft.id?`/api/homebrew/subclasses/${draft.id}`:'/api/homebrew/subclasses',draft,draft.id?'PUT':'POST');draft=result.draft;currentRecord=result.record;dirty=false;localStorage.removeItem('tomeforge-homebrew-draft');localStorage.setItem('tomeforge-homebrew-author',draft.author);saved=await host.api('/api/homebrew/subclasses');await host.saved(result.catalogVersion);busy=false;render();status('Saved to your local homebrew library.');}catch(e){busy=false;status((e as Error).message);}})();
  $('homebrew-add-book').onclick=()=>void(async()=>{if(dirty||!draft.id)return;const record=currentRecord??saved.find(r=>r.id===draft.id);if(record){await host.add(record);dialog.close();}})().catch(e=>host.notice(e.message));
}
