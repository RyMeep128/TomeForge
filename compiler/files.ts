import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSpell, validateContent, isSpell, type Spell, type Content } from './model.js';
import { loadSourceReviews, applySourceReview } from './review.js';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');
export const readText = (file: string): Promise<string> => readFile(file, 'utf8');
export const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readText(file)) as T;

export async function verifySources(root = ROOT): Promise<Record<string, string>> {
  const lock = await readJson<{ files: Record<string, string> }>(path.join(root, 'data/sources.lock.json'));
  for (const [file, expected] of Object.entries(lock.files)) {
    if (sha256(await readFile(path.join(root, file))) !== expected) {
      throw new Error(`${file}: source checksum mismatch; restore the pinned source or explicitly reacquire it`);
    }
  }
  return lock.files;
}

export async function jsonFiles(dir: string): Promise<string[]> {
  const result: string[] = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) result.push(...await jsonFiles(file));
    else if (item.isFile() && item.name.endsWith('.json')) result.push(file);
  }
  return result.sort();
}

export function indexSpells(records: { spell: unknown; file: string }[]): Map<string, Spell> {
  const result = new Map<string, Spell>();
  const origins = new Map<string, string>();
  for (const { spell: value, file } of records) {
    const spell = validateSpell(value, file);
    if (result.has(spell.id)) throw new Error(`${file}: duplicate id ${spell.id}; also defined in ${origins.get(spell.id)}`);
    result.set(spell.id, spell);
    origins.set(spell.id, file);
  }
  return result;
}

export async function loadContent(root = ROOT, extraRoots: string[] = []): Promise<Map<string, Content>> {
  const reviews = await loadSourceReviews(root, extraRoots.length > 0);
  const records = new Map<string, Content>();
  const origins = new Map<string, string>();
  const native: {record:import('./catalog-types.js').CatalogRecord;file:string}[]=[];
  for (const dir of [path.join(root, 'library/imported'), path.join(root, 'library/custom'), path.join(root, 'library/homebrew'), ...extraRoots]) {
    let files: string[];
    try { files = await jsonFiles(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; throw e; }
    for (const file of files) {
      const raw: any = await readJson(file);
      if(raw.schemaVersion!==undefined){native.push({record:(await import('./catalog-schema.js')).validateCatalogRecord(raw,file),file});continue;}
      const record = validateContent(applySourceReview(validateContent(raw, file), reviews), file);
      if (records.has(record.id)) throw new Error(`${file}: duplicate id ${record.id}; also defined in ${origins.get(record.id)}`);
      records.set(record.id, record); origins.set(record.id, file);
    }
  }
  // A scoped private import must not also pull in unrelated homebrew bundles.
  if(extraRoots.some(dir=>path.resolve(root,dir)===path.resolve(root,'private/content'))){
    const {readSubclassBundles}=await import('./homebrew-subclasses.js');
    for(const bundle of await readSubclassBundles(path.join(root,'private/homebrew/subclasses')))for(const record of [bundle.subclass,...bundle.features])native.push({record,file:`homebrew/${bundle.subclass.id}`});
  }
  if(native.length){
    const {normalizeRecord}=await import('./catalog-enrich.js'),{toLegacyContent}=await import('./catalog-io.js');
    const related=new Map([...records.values()].map(r=>[r.id,normalizeRecord(r)]));
    for(const {record,file} of native){if(related.has(record.id))throw new Error(`${file}: duplicate id ${record.id}`);related.set(record.id,record);}
    for(const {record,file} of native){records.set(record.id,toLegacyContent(record,related));origins.set(record.id,file);}
    // Existing legacy spells also need visible homebrew access in CLI SpellList queries.
    if(native.some(({record})=>record.type==='subclass'&&record.origin==='homebrew'))for(const record of related.values())if(record.type==='spell')records.set(record.id,toLegacyContent(record,related));
  }
  return records;
}

/** Compatibility adapter for the original spell-only API. */
export async function loadLibrary(root = ROOT): Promise<Map<string, Spell>> {
  return new Map([...await loadContent(root)].filter((entry): entry is [string, Spell] => isSpell(entry[1])));
}
