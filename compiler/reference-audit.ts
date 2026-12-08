import { loadReferenceAliases } from './sourcebooks.js';
import path from 'node:path';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { ROOT, loadContent, jsonFiles, readJson } from './files.js';
import { loadCatalog, toLegacyContent } from './catalog-io.js';
import { validateReferenceMetadata, auditRecord, type PageReference, type ReferenceDecisions } from './references.js';

export async function loadReferenceLibrary(root=ROOT,privateRoots:string[]=[]){
  const library=await loadContent(root,privateRoots.map(p=>path.resolve(root,p)));
  const catalog=await loadCatalog({root,privateRoots});
  for(const record of catalog.records.values())if(!library.has(record.id))try{library.set(record.id,toLegacyContent(record,catalog.records));}catch{
    // Drafts still participate in library discovery, even if the publishing
    // adapter correctly refuses to render incomplete mechanics.
    library.set(record.id,{id:record.id,name:record.name,edition:record.ruleset,kind:'rules',body:'',source:{book:record.source.book,page:record.source.pages?.[0]},catalogContent:record.content,provenance:{provider:'catalog',upstreamId:record.id,url:'local:catalog',revision:record.enrichment.inputHash??'',license:record.license.type??'',corrections:[]}} as import('./model.js').Content);
  }
  return library;
}
export async function loadReferenceDecisions(root=ROOT,includePrivate=false):Promise<ReferenceDecisions>{
  const result:ReferenceDecisions={};
  for(const file of ['data/reference-resolutions.json',...(includePrivate?['private/reference/reference-resolutions.json']:[])]){
    try{Object.assign(result,await readJson(path.join(root,file)));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  }
  validateReferenceMetadata(Object.values(result),'reference resolutions');
  return result;
}
export async function auditLibraryReferences(options:{root?:string;privateRoots?:string[];outDir?:string;migrate?:boolean}={}){
  const root=options.root??ROOT,privateRoots=options.privateRoots??[];
  const sourceAliases=await loadReferenceAliases(root);
  const library=await loadReferenceLibrary(root,privateRoots),decisions=await loadReferenceDecisions(root,privateRoots.length>0);
  const files=new Map<string,string>();
  for(const dir of ['library/imported','library/custom','library/homebrew',...privateRoots]){
    let paths:string[]=[];try{paths=await jsonFiles(path.resolve(root,dir));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    for(const file of paths){const raw:any=await readJson(file);if(raw.id)files.set(raw.id,path.relative(root,file).replaceAll('\\','/'));}
  }
  const references: (PageReference&{originName:string;sourceFile:string;remediation:string})[]=[];
  for(const record of library.values())for(const ref of auditRecord(record,library,decisions,sourceAliases))references.push({...ref,originName:record.name,sourceFile:files.get(record.id)??'catalog-derived',remediation:ref.status==='resolved'?'Include target in the publication.':ref.status==='external'?'Retain explicit source attribution.':'Review candidates and save a revision-bound resolution or external citation.'});
  for(const saved of Object.values(decisions))if(library.has(saved.originContentId)&&!references.some(r=>r.id===saved.id))references.push({...saved,status:'stale',reviewStatus:'pending',originName:library.get(saved.originContentId)!.name,sourceFile:files.get(saved.originContentId)??'catalog-derived',remediation:'The reference was removed or moved. Review and remove the obsolete resolution.'});
  const counts=Object.fromEntries(['resolved','unresolved','ambiguous','external','stale','missing-target'].map(status=>[status,references.filter(r=>r.status===status).length]));
  const report={version:1,records:library.size,references:references.length,counts,pendingReviews:references.filter(r=>r.reviewStatus!=='verified').length,issues:references};
  const outDir=options.outDir??path.join(root,privateRoots.length?'private/reference/audits':'output/reference-audits');
  // Private audit content must never be written into a public report destination.
  if(privateRoots.length){const relative=path.relative(path.join(root,'private'),path.resolve(outDir));if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Private reference reports must be inside private/');}
  await mkdir(outDir,{recursive:true});
  await writeFile(path.join(outDir,'library.references.json'),JSON.stringify(report,null,2)+'\n');
  await writeFile(path.join(outDir,'library.references.txt'),['REFERENCE INTEGRITY AUDIT',`Records: ${library.size}`,`References: ${references.length}`,...Object.entries(counts).map(([k,v])=>`${k}: ${v}`),...references.filter(r=>r.status!=='resolved'&&r.status!=='external').map(r=>`${r.originContentId} ${r.sourceFile} ${r.fieldPath}:${r.line} ${r.id} ${r.status}; ${r.remediation}`)].join('\n')+'\n');
  if(options.migrate){
    // Sidecar metadata leaves immutable source transcriptions and review hashes untouched.
    const migrated:ReferenceDecisions={...decisions};
    for(const ref of references){const {originName:_,sourceFile:__,remediation:___,...metadata}=ref;migrated[ref.id]={...metadata,candidateIds:[]};}
    const file=path.join(root,privateRoots.length?'private/reference/reference-resolutions.json':'data/reference-resolutions.json');
    await mkdir(path.dirname(file),{recursive:true});
    const text=JSON.stringify(Object.fromEntries(Object.entries(migrated).sort(([a],[b])=>a.localeCompare(b))),null,2)+'\n';
    let old='';try{old=await readFile(file,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    if(old!==text)await writeFile(file,text);
  }
  return {report,outDir};
}

