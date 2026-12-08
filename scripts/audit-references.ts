import path from 'node:path';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {ROOT,readJson,sha256} from '../compiler/files.js';
import {auditLibraryReferences} from '../compiler/reference-audit.js';
import {verifyPdfReferences,referenceAuditText} from '../compiler/reference-pdf.js';
import {loadBookConfig,compileFile} from '../compiler/compile.js';
const args=process.argv.slice(2),value=(flag:string)=>args.includes(flag)?args[args.indexOf(flag)+1]:undefined;
try{
  const book=value('--book'),pdf=value('--pdf');
  if(pdf){
    const file=path.resolve(pdf),manifest=await readJson<any>(value('--manifest')??file.replace(/\.pdf$/,'.manifest.json'));
    const bytes=new Uint8Array(await readFile(file)),report=await verifyPdfReferences(bytes,manifest.pageMap);
    if(manifest.pdfHash&&manifest.pdfHash!==sha256(bytes)){report.verified=false;report.issues.push({category:'artifact-hash-mismatch',message:'PDF bytes differ from the verified build manifest',remediation:'Regenerate the PDF and manifest together.'});}
    const dir=path.join(ROOT,'output/reference-audits');await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,path.basename(file,'.pdf')+'.references.json'),JSON.stringify(report,null,2)+'\n');
    console.log(referenceAuditText(report));process.exitCode=report.verified?0:1;
  }else{
    const input=book?path.resolve(ROOT,book.endsWith('.brew')?book:`handbooks/${book}.brew`):undefined;
    const config=input?await loadBookConfig(input):{};
    const roots=[...(config.privateLibraryRoots??[]),...args.flatMap((a,i)=>a==='--private-root'?[args[i+1]!]:[])];
    if(args.includes('--private')&&!roots.includes('private/content'))roots.push('private/content');
    const {report,outDir}=await auditLibraryReferences({privateRoots:roots,migrate:args.includes('--migrate')});
    console.log(`Reference audit: ${report.records} records, ${report.references} references; ${Object.entries(report.counts).map(([k,v])=>`${k}=${v}`).join(', ')}. Reports: ${outDir}`);
    if(input){
      const result=await compileFile(input,ROOT,config,[], 'strict');
      console.log(`Publication preflight passed: ${result.references.length} selections, ${result.pageReferences?.length??0} discovered references.`);
      const file=path.join(ROOT,'output/pdf',path.basename(input,'.brew')+'.pdf');
      let bytes:Uint8Array|undefined;try{bytes=new Uint8Array(await readFile(file));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
      if(bytes){
        const manifest=await readJson<any>(file.replace(/\.pdf$/,'.manifest.json')),report=await verifyPdfReferences(bytes,manifest.pageMap);
        if(manifest.pdfHash&&manifest.pdfHash!==sha256(bytes)){report.verified=false;report.issues.push({category:'artifact-hash-mismatch',message:'PDF bytes differ from the verified build manifest',remediation:'Regenerate the PDF and manifest together.'});}
        await writeFile(path.join(outDir,path.basename(input,'.brew')+'.publication-references.json'),JSON.stringify(report,null,2)+'\n');
        await writeFile(path.join(outDir,path.basename(input,'.brew')+'.publication-references.txt'),referenceAuditText(report));
        console.log(referenceAuditText(report));process.exitCode=report.verified?0:1;
      }else console.log('No generated PDF is available. Build this handbook for final PDF verification.');
    }
    else process.exitCode=report.pendingReviews?1:0;
  }
}catch(e){console.error((e as Error).message);process.exitCode=1;}
