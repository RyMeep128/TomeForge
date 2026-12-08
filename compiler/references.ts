import { createHash } from 'node:crypto';
import type { Content } from './model.js';

import type { PageReference, ReferenceDecisions } from './reference-types.js';
export type { PageReference, ReferenceDecisions, ReferencePolicy } from './reference-types.js';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const revision = (record: Content): string => hash(JSON.stringify(record, (key, value) => key === 'pageReferences' ? undefined : value));
const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const books: [RegExp,string][] = [
  [/\b(?:PHB(?:-2014)?|Player[’']?s\s+Handbook)\b/i,'PHB-2014'],
  [/\b(?:DMG(?:-2014)?|Dungeon\s+Master[’']?s\s+Guide)\b/i,'DMG-2014'],
  [/\b(?:MM(?:-2014)?|Monster\s+Manual)\b/i,'MM-2014'],
  [/\b(?:XGtE|XGE|Xanathar[’']?s(?=\s+p{1,2}\.)|Xanathar[’']?s\s+Guide\s+to\s+Everything)\b/i,'XGTE-2014'],
  [/\b(?:TCoE|TCE|Tasha[’']?s(?=\s+p{1,2}\.)|Tasha[’']?s\s+Cauldron\s+of\s+Everything)\b/i,'TCOE-2014'],
  [/\b(?:MotM|Mordenkainen\s+Presents:\s*Monsters\s+of\s+the\s+Multiverse)\b/i,'MOTM-2014'],
];
export const sourceIdentity = (s: string) => books.find(([re])=>re.test(s))?.[1] ?? norm(s);
const pagePattern = /\b(?:(?:see|consult|refer\s+to|on|at)\s+(?:the\s+)?p\s*a\s*g\s*e\s*s?\s+|p\s*a\s*g\s*e\s*s?\s+|p{1,2}\.\s*)([0-9IlO]{1,4})(?:\s*[-–—]\s*([0-9IlO]{1,4}))?\b/gi;
const number = (s: string) => Number(s.replace(/[Il]/g,'1').replace(/[Oo]/g,'0'));
/** Discovery is deliberately conservative about resolution: a page is evidence, never identity. */
export function discoverReferences(text: string, origin: Pick<Content,'id'|'source'|'edition'>, fieldPath = 'body', sourceAliases:Record<string,string>={}): PageReference[] {
  const ignored=[...text.matchAll(/<!--[^]*?-->|```[^]*?```|~~~[^]*?~~~|`[^`\n]*`|<(?!ContentRef\b)[^>]*>|^(?: {4}|\t)[^\n]*$/gm)].map(m=>[m.index,m.index+m[0].length] as const);
  const hits: {start:number;end:number;page?:number;last?:number;chapter?:string;section?:string}[]=[];
  for(const m of text.matchAll(pagePattern)) {
    if(!number(m[1]!) || number(m[1]!)>5000 || m[2] && number(m[2])<number(m[1]!)) continue;
    // A bare bibliographic p. citation still needs explicit external classification.
    hits.push({start:m.index,end:m.index+m[0].length,page:number(m[1]!),last:number(m[2]??m[1]!)});
  }
  for(const m of text.matchAll(/\b(?:see|consult|refer\s+to|(?:as\s+)?described\s+in)\s+(?:the\s+)?(?:(chapter|appendix)\s+([\dA-Z]+)|[“"']?([A-Za-z][A-Za-z -]{1,60}?)[”"']?\s+(chapter|section)|(?:rules\s+for)\s+([A-Za-z][A-Za-z -]{1,60}?)(?=[.,;:)\n]|$))/gi)) {
    hits.push({start:m.index,end:m.index+m[0].length,...(m[1]?.toLowerCase()==='chapter'?{chapter:m[2]}:{section:m[1]?`Appendix ${m[2]}`:m[3]??m[5]})});
  }
  // Coordinated references retain each original destination, e.g. "see chapter
  // 10 ... and chapter 11 ...". Standalone chapter headings are not references.
  for(const m of text.matchAll(/\b(chapter|appendix)\s+([0-9]+|[A-Z])\b/gi)) {
    const before=text.slice(Math.max(0,m.index-180),m.index);
    if(/\b(?:see|refer|consult|described)\b[^.!?\n]*$/i.test(before)&&!hits.some(h=>m.index>=h.start&&m.index<h.end))hits.push({start:m.index,end:m.index+m[0].length,...(m[1]!.toLowerCase()==='chapter'?{chapter:m[2]}:{section:`Appendix ${m[2]}`})});
  }
  for(const m of text.matchAll(/<ContentRef\s+id=["']([a-z0-9-]+)["']\s*\/>|\[[^\]]+\]\(tomeforge:([a-z0-9-]+)\)/g)) {
    hits.push({start:m.index,end:m.index+m[0].length});
  }
  return hits.filter(h=>!ignored.some(([start,end])=>h.start>=start&&h.start<end)).sort((a,b)=>a.start-b.start).filter((h,i,all)=>!i||h.start>=all[i-1]!.end).map(h=>{
    const left=text.slice(Math.max(0,h.start-160),h.start).split(/[.!?\n]/).at(-1)??'';
    const right=text.slice(h.end,h.end+140).split(/[.!?\n]/)[0]??'';
    const context=left+text.slice(h.start,h.end)+right;
    const blockStart=text.lastIndexOf('{{guide-source',h.start);
    const explicitCitation=blockStart>=0 && text.lastIndexOf('}}',h.start)<blockStart || /(?:PHB|DMG|MM|XGtE|TCoE|MotM|Handbook|Guide|Everything|Multiverse|Tasha[’']s|Xanathar[’']s)(?:-\d{4})?(?:\s*\(\d{4}\))?[, ]*$/i.test(left) && /^p{1,2}\./i.test(text.slice(h.start,h.end));
    const citationContext=explicitCitation&&blockStart>=0?text.slice(blockStart,h.end):context;
    const mentions=books.flatMap(([re,id])=>[...citationContext.matchAll(new RegExp(re.source,'gi'))].map(m=>({id,index:m.index})));
    for(const [name,id] of Object.entries(sourceAliases)) {
      const index=citationContext.toLowerCase().lastIndexOf(name.toLowerCase());if(name.length>3&&index>=0)mentions.push({id,index});
    }
    // In a bibliography, each folio belongs to the most recent source label.
    const nearest=explicitCitation?Math.max(-1,...mentions.map(m=>m.index)):-1;
    const sourceMatches=[...new Set(mentions.filter(m=>!explicitCitation||m.index===nearest).map(m=>sourceIdentity(m.id)))];
    const source=sourceMatches.length===1?sourceMatches[0]!:sourceMatches.length>1?'':origin.source.book;
    const explicitId=/<ContentRef\s+id=["']([a-z0-9-]+)["']|tomeforge:([a-z0-9-]+)/.exec(text.slice(h.start,h.end));
    return {id:'ref-'+hash(`${origin.id}:${fieldPath}:${h.start}:${text.slice(h.start,h.end)}`).slice(0,24),originContentId:origin.id,fieldPath,start:h.start,end:h.end,line:text.slice(0,h.start).split('\n').length,
      originalText:text.slice(h.start,h.end),context,originRevision:hash(text),sourceReference:{sourceId:source,edition:/\b2024\b/.test(context)?'2024':origin.edition,...(h.page?{printedPageStart:h.page,printedPageEnd:h.last}:{}),...(h.chapter?{chapter:h.chapter}:{}),...(h.section?{section:h.section}: {})},
      targetContentIds:explicitId?[explicitId[1]??explicitId[2]!]:[],candidateIds:[],status:explicitCitation?'external':'unresolved',relationship:'rules-reference',resolutionMethod:explicitId?'content-identity':explicitCitation?'explicit-citation':'discovery',reviewStatus:explicitCitation&&source?'verified':'pending',...(sourceMatches.length>1?{notes:'Multiple sourcebook identities in reference context; review required.'}: {})};
  });
}
export function resolveReference(ref: PageReference, library: ReadonlyMap<string,Content>, decision?:PageReference):PageReference {
  if(decision) {
    if(decision.originRevision!==ref.originRevision || decision.originalText!==ref.originalText || JSON.stringify(decision.sourceReference)!==JSON.stringify(ref.sourceReference) || decision.originContentRevision && decision.originContentRevision!==ref.originContentRevision) return {...ref,status:'stale'};
    if(decision.targetContentIds.some(id=>!library.has(id)))return {...ref,...decision,status:'missing-target'};
    if(decision.targetContentIds.some(id=>decision.targetRevisions?.[id]!==revision(library.get(id)!)))return {...ref,...decision,status:'stale',reviewStatus:'pending'};
    if(decision.reviewStatus==='verified' && !['source-and-name','discovery','explicit-citation'].includes(decision.resolutionMethod) && (decision.status==='external'||decision.status==='resolved'&&decision.targetContentIds.length))return {...ref,...decision};
  }
  if(ref.resolutionMethod==='content-identity') {
    const target=library.get(ref.targetContentIds[0]??'');
    return {...ref,status:!target?'missing-target':target.edition!==ref.sourceReference.edition?'unresolved':'resolved',reviewStatus:target?'verified':'pending',targetRevisions:target?{[target.id]:revision(target)}:{}};
  }
  if(ref.status==='external'&&ref.resolutionMethod==='explicit-citation')return ref;
  if(ref.notes?.startsWith('Multiple sourcebook'))return {...ref,status:'ambiguous',reviewStatus:'pending'};
  const s=ref.sourceReference, candidates=[...library.values()].filter(r=>r.edition===s.edition&&sourceIdentity(r.source.book)===sourceIdentity(s.sourceId)&&
    (!s.printedPageStart || [r.source.page,...(r.sourcePages??[])].some(p=>p!==undefined&&p>=s.printedPageStart!&&p<=(s.printedPageEnd??s.printedPageStart!))));
  const context=' '+norm(ref.context)+' ';
  const named=candidates.filter(r=>context.includes(' '+norm(r.name)+' '));
  // Prefer a uniquely named entry only. Even one entry on a page can reference a missing subsection.
  const exact=named.filter(r=>!named.some(other=>other.id!==r.id&&norm(other.name).includes(norm(r.name))&&other.name.length>r.name.length));
  if(exact.length===1&&!s.chapter&&(!s.printedPageEnd||s.printedPageEnd===s.printedPageStart||exact[0]!.sourcePages?.includes(s.printedPageEnd))) {
    const target=exact[0]!;
    return {...ref,candidateIds:candidates.map(r=>r.id),targetContentIds:[target.id],status:'resolved',resolutionMethod:'source-and-name',reviewStatus:'verified',targetRevisions:{[target.id]:revision(target)}};
  }
  return {...ref,candidateIds:candidates.map(r=>r.id),status:candidates.length?'ambiguous':'unresolved'};
}
const proseFields=new Set(['body','description','higherLevel','legendaryDescription','traits','actions','defenses','variants','states','senses','languages','skillsText','speedText','armorClassText','typeLine','components','catalogContent']);
export function mapProse<T extends Content>(record:T, transform:(text:string,field:string)=>string):T {
  const result=structuredClone(record);
  const walk=(value:any,field:string):any=>typeof value==='string'?transform(value,field):Array.isArray(value)?value.map((v,i)=>walk(v,`${field}[${i}]`)):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,k==='name'?v:walk(v,`${field}.${k}`)])):value;
  for(const key of Object.keys(result))if(proseFields.has(key))(result as any)[key]=walk((result as any)[key],key);
  return result;
}
export function auditRecord(record:Content, library:ReadonlyMap<string,Content>, decisions:ReferenceDecisions={},sourceAliases:Record<string,string>={}):PageReference[] {
  const refs:PageReference[]=[];
  mapProse(record,(text,field)=>{refs.push(...discoverReferences(text,record,field,sourceAliases).map(r=>resolveReference({...r,originContentRevision:revision(record)},library,decisions[r.id]??record.pageReferences?.find(d=>d.id===r.id))));return text;});
  for(const saved of record.pageReferences??[])if(!refs.some(r=>r.id===saved.id))refs.push({...saved,status:'stale',reviewStatus:'pending'});
  return refs;
}
export const escapeReference = (s:string) => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function referenceMarkup(id:string,name:string,format='named',occurrence=1):string {
  const anchor=`entry-${id}-${occurrence}`;
  const page=`<span data-page-range="${format==='named'}" data-page-ref="${anchor}">page …</span>`;
  return `<a class="content-reference" href="#${anchor}">${format==='page'?page:`${escapeReference(name)} (${page})`}</a>`;
}
export function normalizeProse(record:Content, library:ReadonlyMap<string,Content>, refs:PageReference[]):Content {
  return mapProse(record,(text,field)=>{
    for(const ref of refs.filter(r=>r.fieldPath===field).sort((a,b)=>b.start-a.start)) {
      if(text.slice(ref.start,ref.end)!==ref.originalText)throw new Error(`Reference integrity: stale text span ${ref.id}; rediscover references before normalization`);
      if(!['resolved','external'].includes(ref.status)||ref.reviewStatus!=='verified'||ref.status==='external'&&!ref.sourceReference.sourceId)throw new Error(`Reference integrity: ${record.id} ${field}:${ref.line} ${ref.status} ${ref.id}; review candidates or identify an external citation`);
      const prefix=/^(see|consult|refer\s+to|on|at)\b\s*/i.exec(ref.originalText)?.[0]??'';
      const replacement=ref.status==='external'?`<span class="external-source-citation" data-external-citation="${ref.id}" data-source-book="${escapeReference(ref.sourceReference.sourceId)}">${ref.resolutionMethod==='explicit-citation'?escapeReference(ref.originalText):`${escapeReference(ref.sourceReference.sourceId)} (${escapeReference(ref.sourceReference.edition)}), ${escapeReference(ref.originalText.replace(/^(see|consult|refer\s+to|on|at)\s*/i,''))}`}</span>`:
        ref.targetContentIds.map(id=>referenceMarkup(id,library.get(id)!.name,/^(on|at)\b/i.test(prefix)?'page':'named',ref.occurrence)).join('; ');
      text=text.slice(0,ref.start)+prefix+replacement+text.slice(ref.end);
    }
    return text;
  });
}
/** Explicit inclusion only; bounded, deterministic breadth-first closure handles cycles. */
export function dependencyClosure(initial:string[], library:ReadonlyMap<string,Content>, decisions:ReferenceDecisions={}, limit=50,sourceAliases:Record<string,string>={}):string[] {
  const seen=new Set(initial),added:string[]=[];
  for(const id of seen){const record=library.get(id);if(!record)throw new Error(`Missing reference target ${id}`);
    for(const ref of auditRecord(record,library,decisions,sourceAliases)){
      if(ref.status==='external')continue;
      if(ref.status!=='resolved')throw new Error(`Reference integrity: ${id} ${ref.id} ${ref.status}`);
      for(const target of ref.targetContentIds)if(!seen.has(target)) {if(added.length>=limit)throw new Error(`Reference dependency limit ${limit} exceeded; review the dependency plan`);seen.add(target);added.push(target);}
    }
  }
  return added;
}

/** Validate legacy records and sidecars as well as native catalog schema records. */
export function validateReferenceMetadata(value:unknown,label='pageReferences'):asserts value is PageReference[] {
  if(!Array.isArray(value))throw new Error(`${label}: expected an array`);
  const ids=new Set<string>();
  for(const r of value){
    if(!r||typeof r!=='object'||['id','originContentId','fieldPath','originalText','context','originRevision','resolutionMethod'].some(k=>typeof r[k]!=='string')||
      !Number.isInteger(r.start)||r.start<0||!Number.isInteger(r.end)||r.end<r.start||!Number.isInteger(r.line)||r.line<1||
      !r.sourceReference||typeof r.sourceReference.sourceId!=='string'||typeof r.sourceReference.edition!=='string'||
      !Array.isArray(r.targetContentIds)||!Array.isArray(r.candidateIds)||[...r.targetContentIds,...r.candidateIds].some(id=>typeof id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))||
      !['resolved','unresolved','ambiguous','external','stale','missing-target'].includes(r.status)||!['verified','pending'].includes(r.reviewStatus)||r.relationship!=='rules-reference')throw new Error(`${label}: invalid structured reference`);
    if(ids.has(r.id))throw new Error(`${label}: duplicate reference ${r.id}`);ids.add(r.id);
    const s=r.sourceReference;
    for(const key of ['printedPageStart','printedPageEnd'])if(s[key]!==undefined&&(!Number.isInteger(s[key])||s[key]<1))throw new Error(`${label}: invalid printed page`);
    if(s.printedPageEnd!==undefined&&(s.printedPageStart===undefined||s.printedPageEnd<s.printedPageStart))throw new Error(`${label}: invalid source page range`);
    if(r.occurrence!==undefined&&(!Number.isInteger(r.occurrence)||r.occurrence<1))throw new Error(`${label}: invalid occurrence`);
    if(r.status==='resolved'&&!r.targetContentIds.length)throw new Error(`${label}: resolved reference has no targets`);
  }
}
