import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, jsonFiles } from '../compiler/files.js';

type Identities = Record<string, Record<string, { id: string; level: number | null }[]>>;
const file = path.join(ROOT,'data/research/feature-identities.json');
let identities: Identities = {};
try { identities=JSON.parse(await readFile(file,'utf8')); } catch(e) { if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e; }
const slug=(s:string)=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
let total=0;
for(const directory of ['library/catalog','private/catalog']) {
  let files:string[];try{files=await jsonFiles(path.join(ROOT,directory));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')continue;throw e;}
  for(const source of files){
    const r=JSON.parse(await readFile(source,'utf8'));
    if(r.type!=='feature'||r.origin!=='official')continue;
    const owner=r.relationships.find((e:any)=>e.type==='belongs_to')?.targetId;if(!owner)continue;
    const entries=(identities[owner]??={})[slug(r.name)]??=[];
    const existing=entries.find(e=>e.id===r.id);
    if(existing)existing.level=r.content.requiredLevel;
    else entries.push({id:r.id,level:r.content.requiredLevel});
    total++;
  }
}
const sorted=Object.fromEntries(Object.entries(identities).sort(([a],[b])=>a.localeCompare(b)).map(([owner,entries])=>[owner,Object.fromEntries(Object.entries(entries).sort(([a],[b])=>a.localeCompare(b)))]));
await writeFile(file,JSON.stringify(sorted,null,2)+'\n');
console.log(`Preserved ${total} feature record identities`);
