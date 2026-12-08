import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PageMap, ReferenceDestination } from './paginate.js';

export interface ReferenceIssue {
  category: string; originContentId?: string; originalText?: string; anchorId?: string;
  expectedPage?: number; actualPage?: number; message: string; remediation: string;
}
export interface PdfReferenceAudit {
  version: 1; verified: boolean; pdfPages: number;
  counts: { toc: number; index: number; inline: number; repeated: number; bookmarks: number; external: number; destinations: number };
  issues: ReferenceIssue[];
}
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const near=(a:number,b:number,tolerance=4)=>Math.abs(a-b)<=tolerance;
/** Independent reader: inspect saved PDF objects and text, not HTML or pdf-lib objects. */
export async function verifyPdfReferences(bytes:Uint8Array,map:PageMap):Promise<PdfReferenceAudit> {
  const report:PdfReferenceAudit={version:1,verified:false,pdfPages:0,counts:{toc:0,index:0,inline:0,repeated:0,bookmarks:0,external:0,destinations:0},issues:[]};
  const issue=(category:string,message:string,details:Partial<ReferenceIssue>={})=>report.issues.push({category,message,remediation:'Review the reference identity and regenerate the publication; do not edit PDF destinations manually.',...details});
  if(!map?.destinations||!map?.links){issue('unverified','Manifest lacks the final destination and link registry');return report;}
  const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:true});
  try {
    const doc=await task.promise;
    report.pdfPages=doc.numPages;
    if(doc.numPages!==map.pages.length)issue('page-count','PDF page count differs from final page map');
    const pages:any[]=[],texts:any[][]=[],annotations:any[][]=[];
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);pages.push(page);
      texts.push((await page.getTextContent()).items.filter((v:any)=>'str' in v));
      annotations.push((await page.getAnnotations()).filter((v:any)=>v.subtype==='Link'));
      if(page.rotate!==0||page.view[0]!==0||page.view[1]!==0||!near(page.view[2]!,612,.1)||!near(page.view[3]!,792,.1))issue('unverified-geometry',`Unsupported page rotation or boundaries on page ${i}`);
      if(/page\s*(?:…|\.\.\.)|Preparing page references/.test(texts[i-1]!.map(t=>t.str).join(' ')))issue('placeholder',`Unresolved placeholder on page ${i}`);
    }
    const destination=async(dest:any):Promise<{page:number;x?:number;y?:number}|undefined>=>{
      try{
        const d=typeof dest==='string'?await doc.getDestination(dest):dest;
        if(!Array.isArray(d)||!d.length)return;
        const index=typeof d[0]==='number'?d[0]:await doc.getPageIndex(d[0]);
        if(index<0||index>=doc.numPages)return;
        return {page:index+1,...(d[1]?.name==='XYZ'?{x:d[2],y:d[3]}:{})};
      }catch{return;}
    };
    const identity=(target:ReferenceDestination):boolean=>{
      const items=texts[target.physicalPageIndex]; if(!items||!norm(target.heading))return false;
      const contentAnchor=target.contentId&&(target.anchorId===target.occurrenceId||target.anchorId.startsWith(target.occurrenceId+'-continued-'));
      // Library names enter entries directly from the selection, separately from
      // DOM heading/destination calculation. A faulty anchor label cannot replace
      // the expected content identity. Inspect the first text in its own column.
      const expected=contentAnchor?map.entries[target.contentId!]?.name??target.heading:target.heading;
      const width=contentAnchor&&!map.pages[target.physicalPageIndex]?.wide?244:505;
      const local=items.filter(t=>t.str.trim()&&t.transform[5]<=target.destination.y+(contentAnchor?.5:5)&&t.transform[5]>=target.destination.y-(contentAnchor?60:75)&&t.transform[4]>=target.destination.x-(contentAnchor?3:5)&&t.transform[4]<=target.destination.x+width);
      if(contentAnchor)local.sort((a,b)=>Math.abs(a.transform[5]-b.transform[5])>2?b.transform[5]-a.transform[5]:a.transform[4]-b.transform[4]);
      const observed=norm(local.map(t=>t.str).join(' '));
      return contentAnchor?observed.startsWith(norm(expected)):observed.includes(norm(expected));
    };
    const verifyDestination=async(dest:any,target:ReferenceDestination,category:string)=>{
      const actual=await destination(dest);
      if(!actual){issue('invalid-destination',`${category}: missing, invalid or unknown named destination`,{anchorId:target.anchorId});return;}
      if(actual.page!==target.physicalPageNumber)issue('incorrect-page',`${category}: destination page differs`,{anchorId:target.anchorId,expectedPage:target.physicalPageNumber,actualPage:actual.page});
      if(typeof actual.x!=='number'||typeof actual.y!=='number'||!near(actual.x,target.destination.x)||!near(actual.y,target.destination.y))issue('incorrect-coordinates',`${category}: destination does not identify the expected anchor`,{anchorId:target.anchorId,expectedPage:target.physicalPageNumber,actualPage:actual.page});
      if(!identity(target))issue('unverified-identity',`${category}: expected heading cannot be independently extracted near the destination`,{anchorId:target.anchorId,expectedPage:target.physicalPageNumber});
    };
    const matched=new Set<any>();
    for(const link of map.links){
      report.counts[link.category]++;
      if(link.category==='index'&&link.displayedPages.length>1&&!link.indexPage)issue('unverified-index-links','Multiple index folios share one hyperlink; regenerate separate occurrence links',{anchorId:link.anchorId});
      const target=map.destinations[link.anchorId];
      if(!target){issue('missing-destination','Link target is absent from final registry',{originContentId:link.originContentId,anchorId:link.anchorId});continue;}
      const found=annotations[link.pageIndex]?.filter(a=>link.rects.some(r=>a.rect&&near(a.rect[0],r[0]!,1.5)&&near(a.rect[2],r[2]!,1.5)&&near(a.rect[1],r[1]!,1.5)&&near(a.rect[3],r[3]!,1.5)))??[];
      if(!found.length)issue('missing-hyperlink','No final PDF link annotation at reference origin',{originContentId:link.originContentId,anchorId:link.anchorId,originalText:link.text});
      for(const a of found){matched.add(a);await verifyDestination(a.dest,target,link.category);}
      const items=texts[link.pageIndex]?.filter(t=>link.rects.some(r=>t.transform[4]>=r[0]!-2&&t.transform[4]<=r[2]!+2&&t.transform[5]>=r[1]!-2&&t.transform[5]<=r[3]!+2))??[];
      const observed=found.every(a=>typeof a.overlaidText==='string')?found.map(a=>a.overlaidText).join(' '):items.map(t=>t.str).join(' ');
      if(norm(observed)!==norm(link.text))issue('incorrect-reference-text','Final PDF reference text differs from rendered reference',{originContentId:link.originContentId,originalText:link.text,anchorId:link.anchorId});
      const expectedPages=link.indexPage?[target.physicalPageNumber]:link.category==='index'?map.entries[target.contentId??'']?.pages??[target.physicalPageNumber]:link.displayedPages.length===2&&target.physicalPageEndNumber&&target.physicalPageEndNumber>target.physicalPageNumber?[target.physicalPageNumber,target.physicalPageEndNumber]:[target.physicalPageNumber];
      if(link.displayedPages.length && JSON.stringify(link.displayedPages)!==JSON.stringify(expectedPages))issue('incorrect-displayed-page','Reference page label differs from destination',{anchorId:link.anchorId,expectedPage:target.physicalPageNumber,actualPage:link.displayedPages[0]});
      if(link.category==='inline'&&link.displayedPages.length===2&&target.contentId) {
        const start=link.displayedPages[0]!,end=link.displayedPages[1]!;
        if(end<start||end-start>doc.numPages)issue('unverified-page-range','Reference has an invalid physical page range',{anchorId:target.anchorId});
        else for(let number=start;number<=end;number++) {
          const fragment=Object.values(map.destinations).find(d=>d.contentId===target.contentId&&d.occurrenceId===target.occurrenceId&&d.physicalPageNumber===number&&(d.anchorId===d.occurrenceId||d.anchorId.startsWith(d.occurrenceId+'-continued-')));
          if(!fragment||!identity(fragment))issue('unverified-page-range','Referenced occurrence cannot be independently identified on a page in its displayed range',{anchorId:target.anchorId,expectedPage:number});
        }
      }
      if(link.category==='index')for(const number of expectedPages)if(!norm(texts[number-1]?.map(t=>t.str).join(' ')??'').includes(norm(target.heading)))issue('unverified-index-page','Indexed content heading not found on a listed page',{anchorId:target.anchorId,expectedPage:number});
      if(link.displayedPages.length&&!link.displayedPages.every(p=>new RegExp(`\\b${p}\\b`).test(observed)))issue('incorrect-displayed-page','Displayed page number cannot be found in PDF reference text',{anchorId:link.anchorId});
    }
    for(const citation of map.citations??[]) {
      report.counts.external++;
      const r=citation.rect,local=texts[citation.pageIndex]?.filter(t=>t.transform[5]>=r[1]!-3&&t.transform[5]<=r[3]!+3).map(t=>t.str).join(' ')??'';
      if(!citation.sourceId||!norm(local).includes(norm(citation.text)))issue('unverified-external-citation','External citation text or source identity could not be verified from the PDF');
    }
    for(const list of annotations)for(const a of list)if(!matched.has(a)&&a.dest)issue('unregistered-hyperlink','Final PDF has an internal link absent from the registry');
    for(const [name,dest] of Object.entries(await doc.getDestinations()))if(!await destination(dest))issue('invalid-named-destination',`Invalid named destination ${name}`);
    const outline=await doc.getOutline(),bookmarks:any[]=[];
    const walk=(items:any[])=>{for(const item of items){bookmarks.push(item);walk(item.items??[]);}};
    walk(outline??[]);
    if(bookmarks.length!==map.headings.length)issue('incorrect-bookmark-count','PDF outline differs from final headings');
    for(const [i,heading] of map.headings.entries()){
      const bookmark=bookmarks[i];if(!bookmark)continue;
      report.counts.bookmarks++;
      if(bookmark.title!==heading.title)issue('incorrect-bookmark-title','PDF bookmark title differs from heading');
      const target=map.destinations[heading.id];
      if(target)await verifyDestination(bookmark.dest,target,'bookmark');else issue('missing-destination',`Bookmark ${heading.title} lacks registry destination`);
    }
    report.counts.destinations=Object.keys(map.destinations).length;
    report.verified=report.issues.length===0;
    return report;
  } finally {await task.destroy();}
}
export function referenceAuditText(report:PdfReferenceAudit):string {
  return ['REFERENCE INTEGRITY AUDIT',...Object.entries(report.counts).map(([key,n])=>`${key}: ${n}`),`Issues: ${report.issues.length}`,`Result: ${report.verified?'PASS':'FAIL'}`,
    ...report.issues.map(i=>`${i.category}: ${i.anchorId??i.originContentId??''} ${i.message}`)].join('\n')+'\n';
}
