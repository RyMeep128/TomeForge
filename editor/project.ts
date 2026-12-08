import { Ajv } from 'ajv';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import type { CatalogRecord } from '../compiler/catalog-types.js';
import type { Catalog } from '../compiler/catalog.js';
import { toLegacyContent } from '../compiler/catalog-io.js';
import { selectSpells, selectCreatures, crLabel, type Relations } from '../compiler/filters.js';
import { htmlEscape } from '../compiler/compile.js';
import { scanSource } from '../compiler/document.js';
import { classCoverageMessage } from '../compiler/class-metadata.js';
import { grantedSpells } from '../compiler/granted-spells.js';
import type { Content } from '../compiler/model.js';
import { introductions, type BookProject, type RecordSummary, type Resolution, type BookBlock } from './types.js';

const id = { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' }, str = { type: 'string', maxLength: 1000 }, bool = { type: 'boolean' };
const object = (properties: Record<string, any>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
export const spellFields = ['class','level','maxLevel','source','ritual','concentration','includeSubclasses','includeOptional','groupBy','grantedOnly'];
export const beastFields = ['type','minCR','maxCR','source','allowSwim','allowFly','wildShapeLevel','circle','summonableBy','groupBy'];
const base = { id, title: str, front: bool };
const filters = (fields: string[]) => ({ type: 'object', properties: Object.fromEntries(fields.map(k => [k, str])), additionalProperties: false });
export const projectSchema = { $id: 'tomeforge-book-project-v1', ...object({
  schemaVersion: { const: 1 }, ruleset: { const: '2014' }, id, revision: { type: 'integer', minimum: 0 }, title: { type: 'string', minLength: 1, maxLength: 200 },
  settings: { ...object({ referencePolicy:{enum:['strict','include-dependency','external-citation']}, referenceResolutions:{type:'object',additionalProperties:{type:'object'}}, toc: bool, includePrivate: bool, sourcePriority: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 100 }, uniqueItems: true, maxItems: 50 },
    cover:object({imageId:{type:'string',pattern:'^[a-z0-9-]+\\.(png|jpg|webp)$'},title:{type:'string',minLength:1,maxLength:100},subtitle:{type:'string',maxLength:180}}) }),required:['toc','includePrivate','sourcePriority'] },
  blocks: { type: 'array', maxItems: 500, items: { oneOf: [
    object({ ...base, type: { const: 'intro' }, guideId: { enum: introductions.map(g => g.id) } }),
    object({ ...base, type: { const: 'class' }, className: str, subclass: { anyOf: [str, { type: 'array', items: { ...str, minLength: 1, not: { enum: ['all', 'none'] } }, uniqueItems: true, maxItems: 500 }] }, includeHomebrew: bool }),
    ...(['spells','bestiary'] as const).map(type => object({ ...base, type: { const: type }, filters: filters(type === 'spells' ? spellFields : beastFields), excludedIds: { type: 'array', items: id, uniqueItems: true, maxItems: 5000 } })),
    ...(['feats','races'] as const).map(type => object({ ...base, type: { const: type }, recordIds: { type: 'array', items: id, uniqueItems: true, maxItems: 500 }, chosenSpellIds: { type: 'array', items: id, uniqueItems: true, maxItems: 500 } })),
    object({ ...base, type: { const: 'entry' }, recordId: id }),
    object({ ...base, type: { const: 'notes' }, markdown: { type: 'string', maxLength: 100000 } }),
  ] } },
}) };
const ajv = new Ajv({ allErrors: true }), validate = ajv.compile(projectSchema);
export function validateProject(value: unknown): BookProject {
  if (!validate(value)) throw new Error(`Invalid book project: ${ajv.errorsText(validate.errors)}`);
  const p = value as unknown as BookProject;
  if (new Set(p.blocks.map(b => b.id)).size !== p.blocks.length) throw new Error('Block IDs must be unique');
  return p;
}
export function newProject(title = 'Untitled handbook'): BookProject {
  return { schemaVersion: 1, ruleset: '2014', id: randomUUID(), revision: 0, title,
    settings: { toc: true, includePrivate: true, sourcePriority: ['PHB','TCoE','XGtE','SRD51'] }, blocks: [] };
}
export function summarize(record: CatalogRecord): RecordSummary {
  return { id: record.id, name: record.name, type: record.type, source: record.source.book, reviewed: record.status.reviewed, verified: record.status.verified,
    origin:record.origin,author:record.author,
    ...(record.type === 'spell' && record.content.level !== null ? { level: record.content.level } : {}),
    ...(record.type === 'creature' && record.content.challengeRating !== null ? { cr: record.content.challengeRating } : {}) };
}
export function publishingRecords(catalog: Catalog): Map<string, Content> {
  const result = new Map<string, Content>();
  for (const r of catalog.records.values()) { try { result.set(r.id, toLegacyContent(r,catalog.records)); } catch { /* Drafts remain browsable; selecting one reports the concrete error. */ } }
  return result;
}
export function resolveProject(project: BookProject, catalog: Catalog, relations: Relations) {
  validateProject(project);
  const legacy = publishingRecords(catalog), selected = new Map<string, Content>(), result: Resolution = { blocks: [], count: 0, warnings: [], valid: project.blocks.length > 0 };
  const additions = new Map<string, CatalogRecord>();
  const grantWarnings = new Map<string, string[]>();
  function selection(block: Extract<BookBlock, {type: 'feats' | 'races'}>) {
    return block.recordIds.map(id => {
      const record = catalog.get(id);
      if (!(block.type === 'feats' ? record.type === 'feat' : record.type === 'race' || record.type === 'subrace')) throw new Error(`Invalid ${block.type} selection: ${record.name}`);
      return record;
    });
  }
  const grantErrors = new Map<string, string>();
  for (const block of project.blocks) {
    try {
      const roots = block.type === 'feats' || block.type === 'races' ? selection(block) : block.type === 'entry' && ['feat','race','subrace'].includes(catalog.get(block.recordId).type) ? [catalog.get(block.recordId)] : [];
      if (!roots.length) continue;
      const grants = grantedSpells(catalog, roots, project.settings.sourcePriority);
      const chosen = block.type === 'feats' || block.type === 'races' ? block.chosenSpellIds.map(id => {
        const spell = catalog.get(id); if (spell.type !== 'spell') throw new Error(`Not a spell: ${id}`); return spell;
      }) : [];
      for (const spell of [...grants.spells, ...chosen]) additions.set(spell.id, spell);
      grantWarnings.set(block.id, grants.warnings);
    } catch (e) { grantErrors.set(block.id, (e as Error).message); }
  }
  const blocks: BookBlock[] = [...project.blocks];
  if (additions.size && !blocks.some(b => b.type === 'spells')) {
    let id = 'automatic-spells'; while (blocks.some(b => b.id === id)) id += '-list';
    blocks.push({id,type:'spells',title:'Spells from feats and races',front:true,filters:{grantedOnly:'true',groupBy:'level'},excludedIds:[]});
  }
  const cover=project.settings.cover;
  const markup: string[] = [cover ? `<section class="book-cover custom-cover${cover.title.length>18?' cover-long-title':''}" data-cover="custom" aria-label="Book cover">
<img class="cover-art" src="cover.${cover.imageId.split('.').at(-1)}" alt="Custom cover artwork" />
<div class="cover-shade"></div><div class="cover-titles"><p class="cover-imprint">TOMEFORGE</p><p class="cover-the">THE</p>
<h1>${htmlEscape(cover.title)}</h1><p class="cover-handbook">HANDBOOK</p><div class="cover-rule"></div><p class="cover-subtitle">${htmlEscape(cover.subtitle)}</p></div>
<p class="cover-edition">A CLASS COMPANION · 2014 RULES</p></section>` : `# ${htmlEscape(project.title.replace(/[\r\n]/g, ' '))}`, project.settings.toc ? '<TableOfContents />' : ''];
  for (const block of blocks) {
    const item: Resolution['blocks'][number] = { id: block.id, records: [], warnings: [] }; result.blocks.push(item);
    try {
      if (grantErrors.has(block.id)) throw new Error(grantErrors.get(block.id)!);
      item.warnings.push(...grantWarnings.get(block.id) ?? []);
      let records: CatalogRecord[] = [];
      if (block.type === 'entry') records = [catalog.get(block.recordId)];
      if (block.type === 'feats' || block.type === 'races') records = selection(block);
      if (block.type === 'class') records = catalog.selectClass(block.className, block.subclass, project.settings.sourcePriority, block.includeHomebrew);
      if (block.type === 'spells' || block.type === 'bestiary') {
        const attrs = Object.fromEntries(Object.entries(block.filters).filter(([, value]) => value !== ''));
        if (attrs.groupBy && attrs.groupBy !== (block.type === 'spells' ? 'level' : 'CR')) throw new Error('Unsupported grouping');
        if (attrs.level && attrs.maxLevel && Number(attrs.level) > Number(attrs.maxLevel)) throw new Error('Spell level exceeds the maximum spell level');
        if (attrs.grantedOnly && !['true','false'].includes(attrs.grantedOnly)) throw new Error('grantedOnly must be true or false');
        const matches = block.type === 'spells' ? attrs.grantedOnly === 'true' ? [] : selectSpells(legacy.values(), attrs, relations) : selectCreatures(legacy.values(), attrs, relations);
        let candidates = catalog.resolveVersions(matches.map(r => catalog.get(r.id)), project.settings.sourcePriority);
        if (block.type === 'spells') {
          if (attrs.grantedOnly === 'true') candidates = [];
          const merged = new Map(candidates.map(r => [r.id,r]));
          for (const spell of additions.values()) merged.set(spell.id,spell);
          candidates = catalog.resolveVersions([...merged.values()], project.settings.sourcePriority).sort((a,b) =>
            (attrs.groupBy === 'level' && a.type === 'spell' && b.type === 'spell' ? a.content.level! - b.content.level! : 0) || a.name.localeCompare(b.name));
        }
        item.candidates = candidates.map(summarize);
        records = candidates.filter(r => !block.excludedIds.includes(r.id));
        if (block.type === 'bestiary' && attrs.wildShapeLevel) item.warnings.push('Wild Shape forms require seen-creature and campaign approval.');
        if (block.type === 'bestiary' && attrs.summonableBy) item.warnings.push(relations.summoningResearch);
      }
      if (block.front && block.type !== 'intro') markup.push('<SectionBreak />');
      if (block.title && block.type !== 'intro') markup.push(`## ${htmlEscape(block.title.replace(/[\r\n]/g, ' '))}`);
      if (block.type === 'intro') {
        const guide = introductions.find(g => g.id === block.guideId)!;
        markup.push(`{{GUI_GUIDE:${guide.id}}}`); result.count++;
      } else if (block.type === 'notes') {
        if (scanSource(block.markdown, 'Notes').some(t => t.kind === 'component')) throw new Error('Notes accept Markdown, not publishing components');
        if (!block.markdown.trim()) item.warnings.push('This notes section is empty.');
        markup.push(block.markdown);
      } else {
        let group = '';
        for (const record of records) {
          const content = legacy.get(record.id) ?? toLegacyContent(record,catalog.records); selected.set(record.id, content);
          if (block.type === 'spells' && block.filters.groupBy === 'level' && record.type === 'spell') {
            const label = record.content.level === 0 ? 'Cantrips' : `Level ${record.content.level}`;
            if (label !== group) { markup.push(`### ${label}`); group = label; }
          }
          if (block.type === 'bestiary' && block.filters.groupBy === 'CR' && record.type === 'creature') {
            const label = `Challenge ${crLabel(record.content.challengeRating!)}`;
            if (label !== group) { markup.push(`### ${label}`); group = label; }
          }
          markup.push(`<Entry id="${record.id}" />`);
        }
        item.records = records.map(summarize); result.count += records.length;
        if (!records.length) item.warnings.push(item.candidates?.length ? 'All matching entries are excluded.' : 'No available entries match this section.');
        if (records.some(r => !r.status.reviewed || !r.status.verified)) item.warnings.push('Some selected entries still need text or metadata verification.');
        if (block.type === 'class' && block.subclass === 'all') item.warnings.push(classCoverageMessage(catalog.classCoverage(block.className)) ?? 'Includes available subclasses from the inventoried publications.');
      }
    } catch (e) { item.error = (e as Error).message; result.valid = false; }
    result.warnings.push(...item.warnings);
  }
  if (!result.count && !project.blocks.some(b => b.type === 'notes' && b.markdown.trim())) result.valid = false;
  return { resolution: result, markup: markup.join('\n\n'), selected: [...selected.values()] };
}
export async function writeComposition(project: BookProject, resolved: ReturnType<typeof resolveProject>, directory: string, root: string) {
  if (!resolved.resolution.valid) throw new Error('Resolve section errors before generating a preview');
  await mkdir(directory, { recursive: true });
  let markup = resolved.markup;
  for (const guide of introductions) markup = markup.replaceAll(`{{GUI_GUIDE:${guide.id}}}`, `<Include file="${path.relative(directory, path.join(root, guide.file)).replaceAll('\\', '/')}" />`);
  const input = path.join(directory, 'book.brew'); await writeFile(input, markup);
  await writeFile(path.join(directory, 'book.book.json'), JSON.stringify({ referencePolicy: project.settings.referencePolicy, referenceResolutions: project.settings.referenceResolutions, title: project.title, sourcePriority: project.settings.sourcePriority, privateLibraryRoots: project.settings.includePrivate ? ['private/content'] : [] }, null, 2));
  return input;
}
export class ProjectStore {
  private saves = new Map<string, Promise<unknown>>();
  constructor(readonly directory: string) {}
  private file(id: string) { if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error('Invalid project ID'); return path.join(this.directory, `${id}.json`); }
  async get(id: string): Promise<BookProject> { return validateProject(JSON.parse(await readFile(this.file(id), 'utf8'))); }
  async list() {
    await mkdir(this.directory, { recursive: true });
    return Promise.all((await readdir(this.directory)).filter(n => n.endsWith('.json')).map(async file => {
      const p = await this.get(file.slice(0, -5)); return { id: p.id, title: p.title, revision: p.revision };
    }));
  }
  async create(project = newProject()) {
    validateProject(project); await mkdir(this.directory, { recursive: true });
    await writeFile(this.file(project.id), JSON.stringify(project, null, 2), { flag: 'wx' }); return project;
  }
  async save(project: BookProject): Promise<BookProject> {
    validateProject(project);
    const previous = this.saves.get(project.id) ?? Promise.resolve();
    const task = previous.catch(() => undefined).then(() => this.saveLocked(project));
    this.saves.set(project.id, task);
    try { return await task; } finally { if (this.saves.get(project.id) === task) this.saves.delete(project.id); }
  }
  private async saveLocked(project: BookProject) {
    validateProject(project); const saved = await this.get(project.id);
    if (saved.revision !== project.revision) { const e = new Error('This project was changed in another tab. Reload it or save a copy.'); (e as any).status = 409; throw e; }
    const next = { ...project, revision: project.revision + 1 }, file = this.file(project.id), temporary = `${file}.stage`;
    await writeFile(temporary, JSON.stringify(next, null, 2)); await rename(temporary, file); return next;
  }
}
