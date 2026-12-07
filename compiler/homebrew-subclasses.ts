import { Ajv } from 'ajv';
import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createHomebrewRecord } from './homebrew.js';
import { markUnknowns, validateCatalogRecord } from './catalog-schema.js';
import type { CatalogRecord, FeatureRecord, SubclassRecord } from './catalog-types.js';
import type { SubclassDraft, SavedSubclassDraft } from './homebrew-subclass-types.js';
import { featureBody, inlineReferenceIds } from '../editor/authoring-model.js';
import { scanSource } from './document.js';

export interface SubclassBundle { schemaVersion:1; revision:number; subclass:SubclassRecord; features:FeatureRecord[] }
const id={type:'string',pattern:'^[a-z0-9]+(?:-[a-z0-9]+)*$'},ownId={type:'string',pattern:'^homebrew-[a-z0-9-]+$'};
const text={type:'string',maxLength:50000},name={type:'string',minLength:1,maxLength:200},level={type:'integer',minimum:1,maximum:20};
const object=(properties:Record<string,any>,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const ids={type:'array',items:id,uniqueItems:true,maxItems:1000};
const block={oneOf:[
 object({type:{enum:['paragraph','subheading','bullets','numbered']},text}),
 object({type:{const:'table'},headers:{type:'array',minItems:1,maxItems:20,items:{type:'string',maxLength:1000}},rows:{type:'array',maxItems:500,items:{type:'array',maxItems:20,items:{type:'string',maxLength:5000}}},align:{type:'array',maxItems:20,items:{enum:['left','center','right']}}}),
 object({type:{const:'reference'},targetId:id,pageReference:{type:'boolean'}}),
 object({type:{const:'spells'},grantIndex:{type:'integer',minimum:0,maximum:99}})
]};
const draftSchema=object({id:ownId,revision:{type:'integer',minimum:0},name,author:name,parentClassId:id,selectionLevel:level,description:text,
  tags:{type:'array',items:{type:'string',minLength:1,maxLength:100},uniqueItems:true,maxItems:50},
  features:{type:'array',minItems:1,maxItems:100,items:object({id:ownId,name,level,description:text,blocks:{type:'array',maxItems:100,items:block}},['name','level','description'])},
  spellGrants:{type:'array',maxItems:100,items:object({level,spellIds:{...ids,minItems:1},alwaysPrepared:{type:'boolean'},condition:{type:'string',maxLength:1000},behavior:{enum:['prepared','known','prepared-free','known-free','available','custom']}},['level','spellIds','alwaysPrepared','condition'])},
  expandedSpellList:ids,templateId:id,collection:{type:'string',maxLength:200},artwork:{type:'string',maxLength:2000000},
},['revision','name','author','parentClassId','selectionLevel','description','tags','features','spellGrants','expandedSpellList']);
const ajv=new Ajv({allErrors:true}),validate=ajv.compile(draftSchema);
export function validateSubclassDraft(value:unknown):SubclassDraft{
  if(!validate(value)){
    const error=validate.errors?.[0];
    if(error?.instancePath==='/features'&&error.keyword==='minItems')throw new Error('Add at least one subclass feature.');
    const field=(error?.instancePath??'subclass').split('/').filter(Boolean).map(p=>/^\d+$/.test(p)?String(Number(p)+1):p.replace(/([a-z])([A-Z])/g,'$1 $2')).join(' ');
    throw new Error(`Check ${field||'subclass fields'}: ${error?.message??'invalid value'}.`);
  }
  const draft=value as unknown as SubclassDraft;
  if(!draft.name.trim()||!draft.author.trim())throw new Error('Subclass name and author are required.');
  const identifiers=draft.features.flatMap(f=>f.id?[f.id]:[]);if(new Set(identifiers).size!==identifiers.length)throw new Error('Feature IDs must be unique.');
  for(const feature of draft.features){
    if(!feature.name.trim()||(!feature.description.trim()&&!feature.blocks?.length))throw new Error('Each feature needs a name and description.');
  }
  for(const markdown of [draft.description,...draft.features.flatMap(f=>[f.description,...(f.blocks??[]).flatMap(b=>'text' in b?[b.text]:[])])])if(scanSource(markdown,'Homebrew').some(t=>t.kind==='component'))throw new Error('Use Markdown in subclass text, not publishing components.');
  return draft;
}
export function validateSubclassBundle(value:unknown,file='Homebrew'):SubclassBundle{
  const b=value as SubclassBundle;
  if(!b||b.schemaVersion!==1||!Number.isInteger(b.revision)||b.revision<0||!Array.isArray(b.features))throw new Error(`${file}: invalid homebrew subclass bundle`);
  validateCatalogRecord(b.subclass,file);
  if(b.subclass.type!=='subclass'||b.subclass.origin!=='homebrew'||!/^homebrew-[a-z0-9-]+$/.test(b.subclass.id))throw new Error(`${file}: invalid homebrew subclass identity`);
  const ids=new Set<string>();
  for(const feature of b.features){validateCatalogRecord(feature,file);if(feature.type!=='feature'||feature.origin!=='homebrew'||!/^homebrew-[a-z0-9-]+$/.test(feature.id)||ids.has(feature.id)||feature.content.parentSubclassId!==b.subclass.id||feature.content.parentClassId!==b.subclass.content.parentClassId)throw new Error(`${file}: invalid or duplicated subclass feature`);ids.add(feature.id);}
  const links=b.subclass.content.features??[];
  if(links.length!==b.features.length||new Set(links.map(f=>f.featureId)).size!==links.length||links.some(link=>!ids.has(link.featureId)||b.features.find(f=>f.id===link.featureId)?.content.requiredLevel!==link.level))throw new Error(`${file}: feature links do not match the saved features`);
  return b;
}
export async function readSubclassBundles(directory:string):Promise<SubclassBundle[]>{
  let files:string[];try{files=await readdir(directory);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}
  return Promise.all(files.filter(f=>/^homebrew-[a-z0-9-]+\.json$/.test(f)).sort().map(async file=>validateSubclassBundle(JSON.parse(await readFile(path.join(directory,file),'utf8')),file)));
}
export function bundleDraft(bundle:SubclassBundle):SavedSubclassDraft{
  const r=bundle.subclass,c=r.content;
  const authoring=r.provenance?.visualEditor as {collection?:string;artwork?:string;grants?:SubclassDraft['spellGrants'];compiledGrants?:unknown;features?:Record<string,{description:string;compiledDescription:string;blocks:import('./homebrew-subclass-types.js').ContentBlock[]}>}|undefined;
  return {collection:authoring?.collection??'',artwork:authoring?.artwork??'',id:r.id,revision:bundle.revision,name:r.name,author:r.author??'',parentClassId:c.parentClassId??'',selectionLevel:c.selectionLevel??1,
    description:c.description,tags:r.tags??[],features:(c.features??[]).map(link=>{const f=bundle.features.find(f=>f.id===link.featureId)!;return{id:f.id,name:f.name,level:link.level,description:authoring?.features?.[f.id]?.compiledDescription===f.content.description?authoring.features[f.id]!.description:f.content.description,...(authoring?.features?.[f.id]?.compiledDescription===f.content.description?{blocks:authoring.features[f.id]!.blocks}:{})};}),
    spellGrants:authoring?.compiledGrants&&JSON.stringify(authoring.compiledGrants)===JSON.stringify(c.spellGrants)?authoring.grants!:(c.spellGrants??[]).map(g=>({level:g.level,spellIds:g.spellIds,alwaysPrepared:g.alwaysPrepared,condition:g.condition?.op==='text'?g.condition.text:''})),expandedSpellList:c.expandedSpellList??[],
    ...(r.relationships.find(e=>e.type==='derived_from')?{templateId:r.relationships.find(e=>e.type==='derived_from')!.targetId}:{}),
  };
}
export function templateDraft(record:CatalogRecord,records:ReadonlyMap<string,CatalogRecord>):SubclassDraft{
  if(record.type!=='subclass')throw new Error('Choose a subclass as the template.');
  const features=(record.content.features??[]).map(link=>{const f=records.get(link.featureId);if(!f||f.type!=='feature')throw new Error(`Template feature unavailable: ${link.featureId}`);return f;});
  const draft:SubclassDraft=bundleDraft({schemaVersion:1,revision:0,subclass:record,features});
  delete draft.id;
  for(const feature of draft.features)delete feature.id;
  draft.name=`${record.name} — custom`;draft.author='';draft.templateId=record.id;
  // Source subclasses often include ancillary lore and tables between feature headings.
  // Split only at known feature names, keeping everything else with its owning feature.
  if(record.origin!=='homebrew'){
    const normalize=(name:string)=>name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
    const headings=[...record.content.description.matchAll(/^#{1,6}[ \t]+([^\n]+)\n?/gm)].flatMap(match=>{
      const index=draft.features.findIndex(f=>normalize(f.name)===normalize(match[1]!));
      return index<0?[]:[{index,start:match.index!,end:match.index!+match[0].length}];
    });
    if(headings.length){draft.description=record.content.description.slice(0,headings[0]!.start).trimEnd();for(let i=0;i<headings.length;i++){const heading=headings[i]!;draft.features[heading.index]!.description=record.content.description.slice(heading.end,headings[i+1]?.start).trim();}}
  }
  return draft;
}

function makeBundle(draft:SubclassDraft,records:ReadonlyMap<string,CatalogRecord>,previous?:SubclassBundle):SubclassBundle{
  validateSubclassDraft(draft);
  const parent=records.get(draft.parentClassId);if(!parent||parent.type!=='class')throw new Error('Choose an available parent class.');
  for(const id of [...draft.spellGrants.flatMap(g=>g.spellIds),...draft.expandedSpellList])if(records.get(id)?.type!=='spell')throw new Error(`Spell is not available: ${id}`);
  if(draft.templateId&&records.get(draft.templateId)?.type!=='subclass')throw new Error('The source template is no longer available.');
  if(draft.artwork&&!/^(?:data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+|\/assets\/[^<>"']+)$/.test(draft.artwork))throw new Error('Artwork must be a local PNG, JPEG or WebP image.');
  for(const f of draft.features)for(const b of f.blocks??[]){if(b.type==='reference'&&!records.has(b.targetId))throw new Error('Unresolved content reference.');if(b.type==='spells'&&!draft.spellGrants[b.grantIndex])throw new Error('Unresolved spell grant table.');}
  for(const markdown of [draft.description,...draft.features.map(f=>featureBody(f,draft,id=>records.get(id)?.name??id))])for(const id of inlineReferenceIds(markdown))if(!records.has(id))throw new Error(`Unresolved content reference: ${id}`);
  const behaviorText:Record<string,string>={prepared:'Always prepared',known:'Automatically known','prepared-free':'Always prepared; does not count against prepared spells','known-free':'Automatically known; does not count against known spells',available:'Added to the available spell list',custom:''};
  const subclass=(previous?structuredClone(previous.subclass):createHomebrewRecord({type:'subclass',name:draft.name,author:draft.author,description:draft.description})) as SubclassRecord;
  if(draft.collection?.trim())subclass.source.book=draft.collection.trim();
  subclass.name=draft.name.trim();subclass.author=draft.author.trim();subclass.tags=draft.tags;subclass.status={transcribed:true,reviewed:false,verified:false};
  subclass.content={...subclass.content,parentClassId:parent.id,selectionLevel:draft.selectionLevel,description:draft.description,features:[],spellGrants:draft.spellGrants.map(g=>({level:g.level!,spellIds:g.spellIds,alwaysPrepared:g.behavior?g.behavior.startsWith('prepared'):g.alwaysPrepared!,condition:(g.condition||behaviorText[g.behavior??'custom'])?{op:'text',text:[behaviorText[g.behavior??'custom'],g.condition].filter(Boolean).join('. ')}:null})),expandedSpellList:draft.expandedSpellList};
  subclass.relationships=[...subclass.relationships.filter(r=>!['belongs_to','grants','derived_from','references'].includes(r.type)),{type:'belongs_to',targetId:parent.id,external:false,conditions:[]}];
  if(draft.templateId){subclass.relationships.push({type:'derived_from',targetId:draft.templateId,external:true,conditions:[]});const source=records.get(draft.templateId)!;subclass.license=structuredClone(source.license);subclass.provenance={...subclass.provenance,templateSource:structuredClone(source.source)};}
  const features=draft.features.map(input=>{
    const old=input.id?previous?.features.find(f=>f.id===input.id):undefined;
    if(input.id&&!old)throw new Error('A feature ID does not belong to this subclass.');
    const f=(old?structuredClone(old):createHomebrewRecord({type:'feature',name:input.name,author:draft.author,description:input.description})) as FeatureRecord;
    f.source=structuredClone(subclass.source);f.name=input.name.trim();f.author=subclass.author;f.tags=[...draft.tags];f.status={transcribed:true,reviewed:false,verified:false};f.license=structuredClone(subclass.license);
    f.content={...f.content,parentClassId:parent.id,parentSubclassId:subclass.id,requiredLevel:input.level,description:featureBody(input,draft,id=>records.get(id)?.name??id)};
    f.relationships=[...f.relationships.filter(r=>!['belongs_to','references'].includes(r.type)),{type:'belongs_to',targetId:subclass.id,external:false,conditions:[]},...(input.blocks??[]).filter(b=>b.type==='reference').map(b=>({type:'references' as const,targetId:b.targetId,external:false,conditions:[]}))];markUnknowns(f,'not_stated');validateCatalogRecord(f);
    for(const id of new Set(inlineReferenceIds(f.content.description)))if(!f.relationships.some(r=>r.type==='references'&&r.targetId===id))f.relationships.push({type:'references',targetId:id,external:false,conditions:[]});
    subclass.content.features!.push({level:input.level,featureId:f.id});subclass.relationships.push({type:'grants',targetId:f.id,external:false,conditions:[]});return f;
  });
  for(const grant of draft.spellGrants)for(const id of grant.spellIds)subclass.relationships.push({type:grant.behavior==='available'?'references':'grants',targetId:id,external:false,conditions:[{op:'level',classId:parent.id,minimum:grant.level!}]});
  for(const id of draft.expandedSpellList)subclass.relationships.push({type:'references',targetId:id,external:false,conditions:[]});
  for(const id of new Set(inlineReferenceIds(draft.description)))subclass.relationships.push({type:'references',targetId:id,external:false,conditions:[]});
  subclass.provenance={...subclass.provenance,visualEditor:{collection:draft.collection??'',artwork:draft.artwork??'',grants:draft.spellGrants,compiledGrants:subclass.content.spellGrants,features:Object.fromEntries(features.map((f,i)=>[f.id,{description:draft.features[i]!.description,compiledDescription:f.content.description,blocks:draft.features[i]!.blocks??[]}]))}};
  markUnknowns(subclass,'not_stated');validateCatalogRecord(subclass);
  return validateSubclassBundle({schemaVersion:1,revision:previous?previous.revision+1:0,subclass,features});
}
export class HomebrewSubclassStore{
  private writes=new Map<string,Promise<unknown>>();
  constructor(readonly directory:string){}
  private file(id:string){if(!/^homebrew-[a-z0-9-]+$/.test(id))throw new Error('Invalid homebrew subclass ID');return path.join(this.directory,`${id}.json`);}
  async list(){return readSubclassBundles(this.directory);}
  async get(id:string){return validateSubclassBundle(JSON.parse(await readFile(this.file(id),'utf8')));}
  async preview(draft:SubclassDraft,records:ReadonlyMap<string,CatalogRecord>){return makeBundle(draft,records,draft.id?await this.get(draft.id):undefined);}
  async save(draft:SubclassDraft,records:ReadonlyMap<string,CatalogRecord>){
    validateSubclassDraft(draft);
    const key=draft.id??'new',previous=this.writes.get(key)??Promise.resolve();
    const operation=previous.catch(()=>undefined).then(async()=>{
      const old=draft.id?await this.get(draft.id):undefined;
      if(old&&old.revision!==draft.revision){const e=new Error('This subclass changed in another tab. Reopen it before saving your changes.');(e as any).status=409;throw e;}
      const bundle=makeBundle(draft,records,old),file=this.file(bundle.subclass.id);await mkdir(this.directory,{recursive:true});
      const staging=`${file}.stage`;await writeFile(staging,JSON.stringify(bundle,null,2)+'\n');await rename(staging,file);return bundle;
    });
    this.writes.set(key,operation);try{return await operation;}finally{if(this.writes.get(key)===operation)this.writes.delete(key);}
  }
}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const ordinal=(n:number)=>`${n}${n%100>=11&&n%100<=13?'th':n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th'}`;
export function renderHomebrewSubclass(record:SubclassRecord,records:ReadonlyMap<string,CatalogRecord>):string{
  const c=record.content,parent=c.parentClassId?records.get(c.parentClassId):undefined;
  const artwork=(record.provenance?.visualEditor as {artwork?:string}|undefined)?.artwork;
  const parts=[...(artwork?[`![${escape(record.name)}](${artwork})`]:[]),`*Homebrew ${escape(parent?.name??'class')} subclass · by ${escape(record.author??'Unknown author')}*`,c.description];
  if(c.spellGrants?.length){parts.push('#### Spell Grants',['| Class level | Spells | Preparation | Conditions |','| --- | --- | --- | --- |',...c.spellGrants.map(g=>`| ${g.level??'—'} | ${g.spellIds.map(id=>{const spell=records.get(id);if(!spell)throw new Error(`Unresolved homebrew spell ${id}`);return escape(spell.name);}).join(', ')} | ${g.alwaysPrepared?'Always prepared':'As described'} | ${escape(g.condition?.op==='text'?g.condition.text:'').replaceAll('|','&#124;')} |`)].join('\n'));}
  if(c.expandedSpellList?.length)parts.push('#### Expanded Spell List',c.expandedSpellList.map(id=>{const spell=records.get(id);if(!spell)throw new Error(`Unresolved expanded spell ${id}`);return `- ${escape(spell.name)}`;}).join('\n'));
  for(const link of (c.features??[])){const f=records.get(link.featureId);if(!f||f.type!=='feature')throw new Error(`Unresolved homebrew feature ${link.featureId}`);parts.push(`#### ${escape(f.name)}`,link.level?`*${ordinal(link.level)}-level ${escape(record.name)} feature*`:'',f.content.description);}
  return parts.filter(Boolean).join('\n\n').replace(/\[([^\]]+)\]\(tomeforge:([a-z0-9-]+)\)/g,(_match,_label,id:string)=>{const r=records.get(id);if(!r)throw new Error(`Unresolved content reference: ${id}`);return `<span data-catalog-id="${id}">${escape(r.name)}</span>`;});
}
