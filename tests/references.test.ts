import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {PDFDocument,PDFName,PDFString,PDFDict} from 'pdf-lib';
import {discoverReferences,resolveReference,auditRecord,normalizeProse,revision,dependencyClosure} from '../compiler/references.js';
import {stabilizePagination} from '../compiler/paginate.js';
import {verifyPdfReferences} from '../compiler/reference-pdf.js';
import {build} from '../compiler/publish.js';
import {expandTokens} from '../compiler/compile.js';
import {scanSource} from '../compiler/document.js';
import {auditLibraryReferences,loadReferenceLibrary} from '../compiler/reference-audit.js';
import {loadCatalog,toLegacyContent} from '../compiler/catalog-io.js';
import {ROOT} from '../compiler/files.js';
import type {Content,MarkdownContent} from '../compiler/model.js';

const rule=(id:string,name:string,page:number,body='Synthetic rules for reference validation.'):MarkdownContent=>({id,name,kind:'rules',edition:'2014',source:{book:'PHB-2014',page},body,provenance:{provider:'synthetic',upstreamId:id,url:'local:synthetic',revision:'v1',license:'CC0',corrections:[]}});
const origin=rule('origin','Origin',10),grapple=rule('grapple','Grappling',195),shove=rule('shove','Shoving',195);
const library=new Map<string,Content>([origin,grapple,shove].map(r=>[r.id,r]));
for(const [label,text,count] of [
  ['page','For grappling, see page 195.',1],['range','See pages 123–125.',1],['chapter',"as described in chapter 5 of the Player's Handbook",1],
  ['appendix','see appendix A',1],['section','see the Combat chapter',1],['rules','see the rules for grappling.',1],
  ['parentheses','(see page 195)',1],['table','| Rule | Detail |\n|---|---|\n| Grappling | see page 195 |',1],
  ['footnote','[^1]: See page 195.',1],['sidebar','{{note\nSee page 195.\n}}',1],['OCR','SEE   PAGE l95',1],
  ['literal code','`see page 195`\n```md\n<ContentRef id="missing" />\nsee page 195\n```',0],
  ['abbreviation','PHB, p. 195',1],['false positives','At level 5, roll 2d6 + 3. AC 15; 195 gp; chapterhouse 7.',0],
] as const)test(`reference discovery: ${label}`,()=>assert.equal(discoverReferences(text,origin).length,count));

test('page-only matches remain ambiguous, while surrounding entry identity disambiguates same-page records',()=>{
  assert.equal(resolveReference(discoverReferences('See page 195.',origin)[0]!,library).status,'ambiguous');
  const ref=resolveReference(discoverReferences('For grappling, see page 195.',origin)[0]!,library);
  assert.deepEqual(ref.targetContentIds,['grapple']);assert.equal(ref.reviewStatus,'verified');
  const single=new Map([['grapple',grapple]]);
  assert.equal(resolveReference(discoverReferences('See page 195.',origin)[0]!,single).status,'ambiguous');
});
test('explicit bibliographies remain external and do not turn source pages into handbook pages',()=>{
  for(const text of ['PHB, p. 195','{{guide-source\nRules: PHB (2014), pp. 195–196; p. 200.\n}}']){
    for(const ref of discoverReferences(text,origin))assert.equal(resolveReference(ref,library).status,'external');
  }
});
test('manual multi-target reviews are revision bound and detect changed origins, missing targets and changed destinations',()=>{
  const ref=discoverReferences('See pages 195–196.',origin)[0]!;
  const decision={...ref,status:'resolved' as const,reviewStatus:'verified' as const,targetContentIds:['grapple','shove'],resolutionMethod:'manual-review',targetRevisions:{grapple:revision(grapple),shove:revision(shove)}};
  assert.deepEqual(resolveReference(ref,library,decision).targetContentIds,['grapple','shove']);
  assert.equal(resolveReference({...ref,originRevision:'changed'},library,decision).status,'stale');
  assert.equal(resolveReference(ref,new Map([['grapple',grapple]]),decision).status,'missing-target');
  assert.equal(resolveReference(ref,new Map([...library,['grapple',{...grapple,body:'Changed mechanics.'}]]),decision).status,'stale');
});
test('normalization is non-destructive, deterministic, field aware and covers creature actions and table cells',()=>{
  const record=rule('source','Source',1,'| Subject | Detail |\n|---|---|\n| Grappling | For grappling, see page 195. |\n\n[^a]: For shoving, see page 195.');
  const before=JSON.stringify(record),refs=auditRecord(record,library);
  const first=normalizeProse(record,library,refs) as MarkdownContent;
  assert.equal(JSON.stringify(record),before);assert.deepEqual(normalizeProse(record,library,refs),first);
  assert(!first.body.includes('page 195'));assert(first.body.includes('entry-grapple-1'));assert(first.body.includes('entry-shove-1'));
});
test('explicit identity references support forward dependencies, transitive closure, cycles and limits',()=>{
  const a=rule('a','A',1,'<ContentRef id="b" />'),b=rule('b','B',2,'[C](tomeforge:c)'),c=rule('c','C',3,'<ContentRef id="a" />');
  const records=new Map([a,b,c].map(r=>[r.id,r]));
  assert.deepEqual(dependencyClosure(['a'],records),['b','c']);
  assert.throws(()=>dependencyClosure(['a'],records,{},1),/limit/);
  assert.throws(()=>dependencyClosure(['a'],new Map([['a',a]])),/missing-target/);
  const tokens=scanSource('<Rules id="a" />','test');
  assert.throws(()=>expandTokens(tokens,records,'',{referenceIntegrity:true}),/not included/);
  const compiled=expandTokens(tokens,records,'',{referenceIntegrity:true,referencePolicy:'include-dependency'});
  assert.deepEqual(compiled.includedDependencies,['b','c']);assert.equal(compiled.references.length,3);
});
test('convergence compares complete link geometry and diagnoses cycles and exhausted bounds',async()=>{
  const result=await stabilizePagination(async previous=>({page:previous?2:1}));assert.equal(result.passes,3);
  await assert.rejects(stabilizePagination<{page:number}>(async previous=>({page:previous?.page===1?2:1})),/cycle/);
  await assert.rejects(stabilizePagination<{page:number}>(async previous=>({page:(previous?.page??0)+1}),3),/after 3/);
});

test('independent final PDF verification rejects corrupt pages, coordinates, text, names, navigation and same-page wrong entries',{timeout:90000},async()=>{
  const directory=await mkdtemp(path.join(ROOT,'tmp/pdfs/reference-lab-'));
  try{
    const input=path.join(directory,'reference-lab.brew');
    await writeFile(input,'<TableOfContents />\n# Reference Lab\nSee <ContentRef id="alpha" />.\n\\page\n# Destinations\n<Rules id="alpha" />\n<Rules id="beta" />\n<Spell id="guidance-srd51-2014" />\n<Index type="spells" />');
    const built=await build(input,{outDir:directory,contentRecords:[rule('alpha','Alpha',1),rule('beta','Beta',1)]});
    const bytes=new Uint8Array(await readFile(path.join(directory,'reference-lab.pdf'))),map=built.manifest.pageMap;
    assert((await verifyPdfReferences(bytes,map)).verified);
    const alpha=map.destinations['entry-alpha-1']!,beta=map.destinations['entry-beta-1']!;
    assert.equal(alpha.physicalPageNumber,beta.physicalPageNumber);
    const corrupt=async(category:string,mutate:(pdf:PDFDocument)=>void|Promise<void>)=>{
      const pdf=await PDFDocument.load(bytes);await mutate(pdf);const report=await verifyPdfReferences(await pdf.save(),map);
      assert(!report.verified,`accepted ${category}`);assert(report.issues.some(i=>i.category===category),JSON.stringify(report.issues));
    };
    const annotation=(pdf:PDFDocument,category:string)=>{
      const link=map.links.find(l=>l.category===category)!;
      const annotations=pdf.getPage(link.pageIndex).node.Annots()!;
      return pdf.context.lookup(annotations.get(0)) as PDFDict;
    };
    const point=(pdf:PDFDocument,dict:PDFDict,index:number,x:number,y:number)=>{dict.delete(PDFName.of('A'));dict.set(PDFName.of('Dest'),pdf.context.obj([pdf.getPage(index).ref,PDFName.of('XYZ'),x,y,null]));};
    await corrupt('incorrect-page',pdf=>point(pdf,annotation(pdf,'inline'),0,alpha.destination.x,alpha.destination.y));
    await corrupt('incorrect-coordinates',pdf=>point(pdf,annotation(pdf,'inline'),beta.physicalPageIndex,beta.destination.x,beta.destination.y));
    await corrupt('invalid-destination',pdf=>{const a=annotation(pdf,'inline');a.delete(PDFName.of('A'));a.set(PDFName.of('Dest'),PDFString.of('missing-destination'));});
    for(const category of ['toc','index'])await corrupt('incorrect-page',pdf=>point(pdf,annotation(pdf,category),0,54,738));
    await corrupt('incorrect-page',pdf=>{
      const outlines=pdf.catalog.lookup(PDFName.of('Outlines'),PDFDict),first=outlines.lookup(PDFName.of('First'),PDFDict);
      point(pdf,first,pdf.getPageCount()-1,54,738);
    });
    await corrupt('incorrect-reference-text',pdf=>{
      const link=map.links.find(l=>l.category==='inline')!,r=link.rects[0]!;
      pdf.getPage(link.pageIndex).drawText('999',{x:r[0]!+2,y:r[1]!+2,size:6});
    });
    await corrupt('unverified-identity',pdf=>{
      const page=pdf.getPage(alpha.physicalPageIndex);page.node.delete(PDFName.of('Contents'));page.drawText('Incorrect destination heading',{x:alpha.destination.x,y:alpha.destination.y-14,size:10});
    });
    // Independently observed PDF text must also reject a faulty registry heading.
    // Alpha elsewhere on the same page must not excuse Beta at Alpha's anchor.
    const swapped=await PDFDocument.load(bytes),page=swapped.getPage(alpha.physicalPageIndex);
    page.node.delete(PDFName.of('Contents'));page.drawText('Beta',{x:alpha.destination.x,y:alpha.destination.y-14,size:10});page.drawText('Alpha',{x:alpha.destination.x,y:alpha.destination.y-55,size:10});
    const faultyMap=structuredClone(map);faultyMap.destinations[alpha.anchorId]!.heading='Beta';
    const identityReport=await verifyPdfReferences(await swapped.save(),faultyMap);
    assert(identityReport.issues.some(i=>i.category==='unverified-identity'&&i.anchorId===alpha.anchorId));
    // A failed reference preflight must preserve the previous valid PDF byte for byte.
    await writeFile(input,'<Rules id="alpha" />');
    await assert.rejects(build(input,{outDir:directory,contentRecords:[rule('alpha','Alpha',1,'See page 195.')]}),/Reference integrity/);
    assert.deepEqual(new Uint8Array(await readFile(path.join(directory,'reference-lab.pdf'))),bytes);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('library migration is idempotent, preserves prose and invalidates changed targets',{timeout:30000},async()=>{
  const root=await mkdtemp(path.join(ROOT,'tmp/reference-migration-'));
  try{
    await mkdir(path.join(root,'library/custom'),{recursive:true});
    const a=rule('alpha','Alpha',7,'For beta, see page 7.'),b=rule('beta','Beta',7);
    const originFile=path.join(root,'library/custom/alpha.json'),targetFile=path.join(root,'library/custom/beta.json');
    await writeFile(originFile,JSON.stringify(a));await writeFile(targetFile,JSON.stringify(b));
    const original=await readFile(originFile,'utf8');
    await auditLibraryReferences({root,migrate:true});const sidecar=await readFile(path.join(root,'data/reference-resolutions.json'),'utf8');
    await auditLibraryReferences({root,migrate:true});assert.equal(await readFile(path.join(root,'data/reference-resolutions.json'),'utf8'),sidecar);assert.equal(await readFile(originFile,'utf8'),original);
    await writeFile(targetFile,JSON.stringify({...b,body:'Changed target text.'}));
    assert.equal((await auditLibraryReferences({root})).report.counts.stale,1);
    await rm(targetFile);assert.equal((await auditLibraryReferences({root})).report.counts['missing-target'],1);
    await assert.rejects(auditLibraryReferences({root,privateRoots:['vault'],outDir:path.join(root,'output')}),/Private reference reports/);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('features embedded in their owner retain catalog identities and support exact forward links',{timeout:30000},async()=>{
  const catalog=await loadCatalog(),records=await loadReferenceLibrary();
  const feature=[...catalog.records.values()].find(r=>r.type==='feature'&&r.name==='Rage')!;
  assert(feature);const owner=feature.relationships.find(r=>r.type==='belongs_to')!.targetId;
  records.set(owner,toLegacyContent(catalog.get(owner),catalog.records));
  const result=expandTokens(scanSource(`<ContentRef id="${feature.id}" />\n<Entry id="${owner}" />`,'feature-test'),records,'',{catalog,referenceIntegrity:true});
  assert(result.markdown.includes(`id="entry-${feature.id}-1" data-content-id="${feature.id}"`));
});
test('continued entries expose actual page ranges and explicit repeated spell occurrences',{timeout:60000},async()=>{
 const directory=await mkdtemp(path.join(ROOT,'tmp/pdfs/reference-ranges-'));
 try{
  const input=path.join(directory,'ranges.brew');
  const body=Array.from({length:35},(_,i)=>`#### Synthetic feature ${i}\n\n${'A complete synthetic paragraph for pagination validation. '.repeat(7)}`).join('\n\n');
  await writeFile(input,'# Ranges\n<ContentRef id="long-rule" />\n<ContentRef id="guidance-srd51-2014" occurrence="2" format="page" />\n\\page\n<Rules id="long-rule" />\n<Spell id="guidance-srd51-2014" />\n\\page\n<Spell id="guidance-srd51-2014" />\n<Index type="spells" />');
  const built=await build(input,{outDir:directory,contentRecords:[rule('long-rule','Long Rule',1,body)]});
  const map=built.manifest.pageMap,target=map.destinations['entry-long-rule-1']!;
  assert(target.physicalPageEndNumber!>target.physicalPageNumber);
  assert(map.links.some(l=>l.anchorId==='entry-long-rule-1'&&l.text.includes(`pages ${target.physicalPageNumber}–${target.physicalPageEndNumber}`)));
  assert(map.links.some(l=>l.anchorId==='entry-guidance-srd51-2014-2'));
  assert(map.links.filter(l=>l.indexPage).length===2);
  assert(built.manifest.referenceAudit.verified);
  const pdf=await PDFDocument.load(await readFile(path.join(directory,'ranges.pdf'))),last=pdf.getPage(target.physicalPageEndNumber!-1);
  last.node.delete(PDFName.of('Contents'));last.drawText('Wrong continuation content',{x:54,y:738,size:10});
  const corruptRange=await verifyPdfReferences(await pdf.save(),map);
  assert(corruptRange.issues.some(i=>i.category==='unverified-page-range'&&i.expectedPage===target.physicalPageEndNumber));
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('bibliographies scope each folio to its preceding source label while mixed-source prose requires review',()=>{
 const refs=discoverReferences('{{guide-source\nRules: PHB (2014), pp. 68–69; XGtE, pp. 22–24; TCoE, pp. 36–40.\n}}',origin);
 assert.deepEqual(refs.map(r=>r.sourceReference.sourceId),['PHB-2014','XGTE-2014','TCOE-2014']);assert(refs.every(r=>r.status==='external'&&r.reviewStatus==='verified'));
 assert.equal(resolveReference(discoverReferences('See page 195 in PHB or DMG.',origin)[0]!,library).status,'ambiguous');
});

test('short possessive source citations retain their actual sourcebook identity',()=>{
 const ref=discoverReferences('Optional rules from Tasha’s p. 75.',origin)[0]!;
 assert.equal(ref.sourceReference.sourceId,'TCOE-2014');assert.equal(ref.status,'external');
 const versioned=discoverReferences('MM-2014 p. 79 (guide locator).',origin)[0]!;assert.equal(versioned.status,'external');assert.equal(versioned.sourceReference.sourceId,'MM-2014');
});
