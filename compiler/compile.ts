import { loadReferenceAliases } from './sourcebooks.js';
import { validateReferenceMetadata, auditRecord, normalizeProse, referenceMarkup, dependencyClosure, discoverReferences, resolveReference, type PageReference, type ReferenceDecisions, type ReferencePolicy } from './references.js';
import { readFileSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { Content, Creature, Spell } from './model.js';
import { isCreature, isSpell, isMagicItem } from './model.js';
import { ROOT, loadContent, readJson, readText } from './files.js';
import { scanSource, type SourceToken, type Compilation, type BookConfig, type Reference, type DocumentNode } from './document.js';
import { selectCreatures, selectSpells, crLabel, type Relations } from './filters.js';
import { renderMagicItem, selectMagicItems, magicItemGroup } from './magic-items.js';
import { Catalog } from './catalog.js';
import { normalizeRecord, enrichLibrary } from './catalog-enrich.js';
import { loadCatalog, toLegacyContent } from './catalog-io.js';
import { classCoverageMessage } from './class-metadata.js';
export type { Compilation, Reference } from './document.js';

export const htmlEscape = (text: string): string => text.replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]!);
function fill(template: string, fields: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in fields)) throw new Error(`template: unknown placeholder ${key}`);
    return fields[key]!;
  });
}
export function renderSpell(spell: Spell, template: string): string {
  const components = [spell.components.verbal && 'V', spell.components.somatic && 'S',
    spell.components.material && `M (${spell.components.description})`].filter(Boolean).join(', ');
  const ordinal = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][spell.level];
  return fill(template, {
    id: spell.id, name: spell.name,
    levelSchool: spell.level === 0 ? `${spell.school} cantrip` : `${ordinal}-level ${spell.school.toLowerCase()}`,
    ritual: spell.ritual ? ' (ritual)' : '', castingTime: spell.castingTime, range: spell.range, components,
    duration: spell.concentration ? `Concentration, up to ${spell.duration}` : spell.duration,
    description: spell.description, higherLevel: spell.higherLevel ? `**At Higher Levels.** ${spell.higherLevel}` : '',
  });
}
const signed = (n: number): string => n >= 0 ? `+${n}` : String(n);
export function renderCreature(c: Creature, template: string): string {
  const details: string[] = [];
  for (const [label, values] of [['Saving Throws', c.saves], ['Skills', c.skills]] as const) {
    if (label === 'Skills' && c.skillsText) details.push(`**Skills** ${c.skillsText}`);
    else if (Object.keys(values).length) details.push(`**${label}** ${Object.entries(values).map(([k, v]) => `${k} ${signed(v)}`).join(', ')}`);
  }
  for (const d of c.defenses) details.push(`**${d.label}** ${d.text}`);
  details.push(`**Senses** ${c.senses}`, `**Languages** ${c.languages}`);
  const labels: Record<string, string> = { ACTION: 'Actions', BONUS_ACTION: 'Bonus Actions', REACTION: 'Reactions', LEGENDARY_ACTION: 'Legendary Actions', LAIR_ACTION: 'Lair Actions' };
  const sections = [...new Set(c.actions.map(a => a.section))].sort((a, b) =>
    ['ACTION', 'BONUS_ACTION', 'REACTION', 'LEGENDARY_ACTION', 'LAIR_ACTION'].indexOf(a) - ['ACTION', 'BONUS_ACTION', 'REACTION', 'LEGENDARY_ACTION', 'LAIR_ACTION'].indexOf(b));
  const actions = sections.map(section => `#### ${labels[section] ?? section.replaceAll('_', ' ')}\n\n` +
    (section === 'LEGENDARY_ACTION' && c.legendaryDescription ? c.legendaryDescription + '\n\n' : '') +
    c.actions.filter(a => a.section === section).map(a => `**${a.name}${a.cost && a.cost > 1 ? ` (Costs ${a.cost} Actions)` : ''}.** ${a.description}`).join('\n\n')).join('\n\n');
  return fill(template, {
    id: c.id, name: c.name, size: c.size, type: c.type.toLowerCase(), alignment: c.alignment,
    typeLine: c.typeLine ?? `${c.size} ${c.type.toLowerCase()}, ${c.alignment}`,
    armorClass: c.armorClassText ?? `${c.armorClass}${c.armorDetail ? ` (${c.armorDetail})` : ''}`,
    hitPoints: `${c.hitPoints}${c.hitDice ? ` (${c.hitDice})` : ''}`,
    speed: c.speedText ?? Object.entries(c.speed).map(([mode, n]) => `${mode === 'walk' ? '' : mode + ' '}${n} ft.${mode === 'fly' && c.hover ? ' (hover)' : ''}`).join(', '),
    ...Object.fromEntries(Object.entries(c.abilities).map(([k, n]) => [k, `${n} (${signed(Math.floor((n - 10) / 2))})`])),
    details: details.join('  \n'), cr: crLabel(c.cr) + (c.experiencePoints === undefined ? '' : ` (${c.experiencePoints.toLocaleString('en-US')} XP)`),
    description: c.description,
    traits: c.traits.map(t => `**${t.name}.** ${t.description}`).join('\n\n'), actions,
  });
}
const allowed: Record<string, string[]> = {
  Class: ['id', 'class', 'subclass', 'includeHomebrew'], Subclass: ['id'], Race: ['id'], Background: ['id'], Feat: ['id'], Equipment: ['id'],
  MagicItem: ['id'], Rules: ['id'], MagicItemList: ['edition', 'source', 'rarity', 'category', 'attunement', 'sortBy', 'groupBy'],
  Entry: ['id'], Spell: ['id'], Creature: ['id'], Include: ['file'], ContentRef: ['id', 'format', 'occurrence'],
  SpellList: ['class', 'level', 'maxLevel', 'edition', 'source', 'includeSubclasses', 'includeOptional', 'groupBy', 'sortBy', 'ritual', 'concentration'],
  Bestiary: ['type', 'minCR', 'maxCR', 'edition', 'source', 'allowSwim', 'allowFly', 'wildShapeLevel', 'circle', 'summonableBy', 'groupBy', 'sortBy'],
  OfficialPDF: ['source', 'pages'], TableOfContents: [], SectionBreak: [], Index: ['type'],
};
export interface CompileOptions { creatureTemplate?: string; relations?: Relations; catalog?: Catalog; sourcePriority?: string[]; referenceIntegrity?: boolean; sourceAliases?:Record<string,string>; referenceValidation?: 'strict' | 'report'; referencePolicy?: ReferencePolicy; referenceDecisions?: ReferenceDecisions; referenceDependencyLimit?: number }

export function expandTokens(tokens: SourceToken[], library: Map<string, Content>, template: string, options: CompileOptions = {}): Compilation {
  const nodes: DocumentNode[] = [], references: Reference[] = [], warnings: string[] = [];
  const seenCreatures = new Map<string, string>();
  const counts = new Map<string, number>();
  const inlineReferences: { id: string; token: SourceToken }[] = [];
  const pageReferences: PageReference[] = [];
  const includedDependencies: string[] = [];
  const embeddedIds = new Set<string>();
  const contentRecords = new Map<string, Content>();
  const relations = options.relations ?? JSON.parse(readFileSync(path.join(ROOT, 'data/research/druid-relations.json'), 'utf8')) as Relations;
  const creatureTemplate = options.creatureTemplate ?? readFileSync(path.join(ROOT, 'templates/creature.md'), 'utf8');
  function insert(record: Content, token: SourceToken) {
    contentRecords.set(record.id, record);
    if (options.referenceIntegrity) {
      const refs = auditRecord(record, library, options.referenceDecisions, options.sourceAliases);
      pageReferences.push(...refs.filter(r => !pageReferences.some(saved => saved.id === r.id)));
      record = normalizeProse(record, library, options.referenceValidation === 'report' ? refs.filter(r=>['resolved','external'].includes(r.status)) : refs);
    }
    const type = record.kind ?? 'spell';
    const occurrence = (counts.get(record.id) ?? 0) + 1; counts.set(record.id, occurrence);
    const anchor = `entry-${record.id}-${occurrence}`;
    const first = seenCreatures.get(record.id);
    references.push({ id: record.id, type, anchor: first ?? anchor, repeated: !!first, file: token.file, line: token.line });
    let markdown: string;
    if (first) {
      markdown = `<p class="cross-reference">${htmlEscape(record.name)} — see <a href="#${first}" data-page-ref="${first}">page …</a>.</p>\n`;
    } else {
      if (type !== 'spell') seenCreatures.set(record.id, anchor);
      markdown = (isCreature(record) ? renderCreature(record, creatureTemplate) : isSpell(record) ? renderSpell(record, template) : isMagicItem(record) ? renderMagicItem(record) : `<div class="rules">\n\n### ${record.name}\n\n${record.body}\n\n</div>\n\n`)
        .replace(/<div class="([^"]+)"/, `<div class="$1" id="${anchor}" data-content-id="${record.id}" data-kind="${type}" data-source-file="${htmlEscape(token.file)}" data-source-line="${token.line}"`);
      if (isSpell(record) && token.kind === 'component' && token.name === 'SpellList' && token.attrs.class) {
        const grants = record.availability?.filter(g => g.class.toLowerCase() === token.attrs.class!.toLowerCase()) ?? [];
        if (grants.length && !grants.some(g => g.kind === 'base')) {
          const access = [...new Set(grants.filter(g => g.kind === 'subclass' && token.attrs.includeSubclasses === 'true' || g.kind === 'optional' && token.attrs.includeOptional === 'true').map(g => g.grant ?? g.kind))].join('; ');
          markdown = markdown.replace(/(\*[^\n]+\*\n)/, `$1\n<p class="access-note">${htmlEscape(token.attrs.class)} access: ${htmlEscape(access)}</p>\n`);
        }
      }
      if (isCreature(record) && record.type.toLowerCase() === 'beast' && token.kind === 'component' && token.name === 'Bestiary' && !token.attrs.summonableBy) {
        const movementMinimum = record.speed.fly ? 8 : record.speed.swim ? 4 : 2;
        const ordinary = record.cr > 1 ? 'not available' : String(Math.max(movementMinimum, record.cr > 0.5 ? 8 : record.cr > 0.25 ? 4 : 2));
        const moon = record.cr > 6 ? 'not available' : String(Math.max(movementMinimum, record.cr > 1 ? Math.max(6, Math.ceil(record.cr * 3)) : 2));
        markdown = markdown.replace('</div>', `<p class="form-note">Minimum Druid level — ordinary: ${ordinary}; Moon: ${moon}. Requires having seen the Beast and DM approval of its availability.</p>\n</div>`);
      }
    }
    if(options.referenceIntegrity) {
      if(!first && options.catalog)for(const feature of options.catalog.records.values()) {
        if(feature.type!=='feature'||!feature.relationships.some(r=>r.type==='belongs_to'&&r.targetId===record.id))continue;
        const pattern=new RegExp(`^(#{1,6})[ \t]+${feature.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}[ \t]*$`,'m');
        if(pattern.test(markdown)&&!counts.has(feature.id)) {
          const anchor=`entry-${feature.id}-1`;
          markdown=markdown.replace(pattern,(_match,marks:string)=>`<h${marks.length} id="${anchor}" data-content-id="${feature.id}" data-kind="rules">${htmlEscape(feature.name)}</h${marks.length}>`);
          embeddedIds.add(feature.id);counts.set(feature.id,1);seenCreatures.set(feature.id,anchor);
        }
      }
      markdown = markdown.replace(/\[([^\]]+)\]\(tomeforge:([a-z0-9-]+)\)/g, (_match, _label, id: string) => {
        const target=library.get(id);if(!target)throw new Error(`Unresolved content reference ${id}`);
        inlineReferences.push({id,token});return referenceMarkup(id,target.name);
      }).replace(/<span data-catalog-id="([a-z0-9-]+)">[^<]*<\/span>/g,(_match,id:string)=>{
        const target=library.get(id);if(!target)throw new Error(`Unresolved content reference ${id}`);
        inlineReferences.push({id,token});return referenceMarkup(id,target.name);
      }).replace(/<ContentRef\s+id=["']([a-z0-9-]+)["']\s*\/>/g,(_match,id:string)=>{
        const target=library.get(id);if(!target)throw new Error(`Unresolved content reference ${id}`);
        inlineReferences.push({id,token});return referenceMarkup(id,target.name);
      });
    }
    if(record.kind==='subclass')for(const match of markdown.matchAll(/data-page-ref="entry-([a-z0-9-]+)-1"/g))inlineReferences.push({id:match[1]!,token});
    nodes.push({ kind: 'markdown', markdown, file: token.file, line: token.line });
  }
  for (const token of tokens) {
    if (token.kind === 'text') {
      let text = token.text;
      if (options.referenceIntegrity) {
        const origin = { id: `document-${token.file.replace(/[^a-z0-9]+/gi,'-').toLowerCase()}-${token.line}`, name: token.file, source: { book: '' }, edition: '2014' as const };
        const refs = discoverReferences(text, origin, 'body', options.sourceAliases).map(r => resolveReference(r, library, options.referenceDecisions?.[r.id]));
        pageReferences.push(...refs);
        text = (normalizeProse({ ...origin, kind: 'rules', body: text } as Content, library, options.referenceValidation === 'report' ? refs.filter(r=>['resolved','external'].includes(r.status)) : refs) as import('./model.js').MarkdownContent).body;
      }
      text=text.replace(/\[([^\]]+)\]\(tomeforge:([a-z0-9-]+)\)/g,(_match,_label,id:string)=>{
        const target=library.get(id);if(!target)throw new Error(`Unresolved content reference ${id}`);
        inlineReferences.push({id,token});return referenceMarkup(id,target.name);
      });
      nodes.push({ kind: 'markdown', markdown: text, file: token.file, line: token.line }); continue;
    }
    if (token.kind === 'break') { nodes.push(token); continue; }
    try {
      const { name, attrs } = token;
      if (!allowed[name]) throw new Error(`unsupported Tomeforge component ${name}`);
      for (const attr of Object.keys(attrs)) if (!allowed[name]!.includes(attr)) throw new Error(`unexpected ${name} attribute ${attr}`);
      if (name === 'Class' && attrs.id !== undefined && Object.keys(attrs).some(k => k !== 'id')) throw new Error('Class id cannot be combined with class-selection attributes');
      if (attrs.sortBy && attrs.sortBy !== 'name' && name !== 'MagicItemList') throw new Error('sortBy supports name only');
      if (attrs.groupBy && name !== 'MagicItemList' && !(name === 'SpellList' && attrs.groupBy === 'level' || name === 'Bestiary' && attrs.groupBy.toLowerCase() === 'cr')) throw new Error(`invalid ${name} groupBy ${attrs.groupBy}`);
      if (name === 'Class' && !attrs.id) {
        if (!attrs.class) throw new Error('Class requires id or class');
        if (attrs.includeHomebrew !== undefined && !['true', 'false'].includes(attrs.includeHomebrew)) throw new Error('includeHomebrew must be true or false');
        const catalog = options.catalog ?? new Catalog(enrichLibrary([...library.values()].map(r => normalizeRecord(r))).values());
        for (const record of catalog.selectClass(attrs.class, attrs.subclass ?? 'none', options.sourcePriority, attrs.includeHomebrew === 'true')) insert(toLegacyContent(record,catalog.records), token);
        if (attrs.subclass === 'all') warnings.push(`${token.file}:${token.line}: ${classCoverageMessage(catalog.classCoverage(attrs.class)) ?? 'all selects available subclasses; consult metadata coverage for source completeness'}`);
      } else if (name === 'ContentRef') {
        const record = library.get(attrs.id ?? '');
        if (!record) throw new Error(`unresolved ContentRef ${attrs.id ?? '(missing id)'}`);
        if (record.edition !== '2014') throw new Error(`edition conflict for ${record.id}`);
        inlineReferences.push({ id: record.id, token });
        if(attrs.format&&!['page','named'].includes(attrs.format))throw new Error('ContentRef format must be page or named');
        if(attrs.occurrence&&!/^[1-9]\d*$/.test(attrs.occurrence))throw new Error('ContentRef occurrence must be a positive integer');
        nodes.push({kind:'markdown',markdown:referenceMarkup(record.id,record.name,attrs.format,Number(attrs.occurrence??1)),file:token.file,line:token.line});
      } else if (['Entry', 'Spell', 'Creature', 'MagicItem', 'Rules', 'Class', 'Subclass', 'Race', 'Background', 'Feat', 'Equipment'].includes(name)) {
        if (name === 'Class' && Object.keys(attrs).some(k => k !== 'id')) throw new Error('Class id cannot be combined with class-selection attributes');
        if (!attrs.id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(attrs.id)) throw new Error(`expected <${name} id="stable-id" />`);
        const record = library.get(attrs.id);
        if (!record) throw new Error(`unresolved ${name.toLowerCase()} ${attrs.id}`);
        if (record.edition !== '2014') throw new Error(`edition conflict for ${record.id}`);
        const expected = name === 'MagicItem' ? 'magic-item' : name.toLowerCase();
        if (name !== 'Entry' && (record.kind ?? 'spell') !== expected) throw new Error(`${attrs.id} is not a ${expected}`);
        insert(record, token);
      } else if (name === 'Include') throw new Error('Include requires file compilation; provide a resolvable file');
      else if (name === 'MagicItemList') {
        const items = selectMagicItems(library.values(), attrs);
        if (!items.length) warnings.push(`${token.file}:${token.line}: MagicItemList matched no available entries`);
        let group = '';
        for (const item of items) {
          const next = magicItemGroup(item, attrs.groupBy);
          if (next && next !== group) { nodes.push({ kind: 'markdown', markdown: `\n## ${next}\n\n`, file: token.file, line: token.line }); group = next; }
          insert(item, token);
        }
      }
      else if (name === 'SpellList' || name === 'Bestiary') {
        const records = name === 'SpellList' ? selectSpells(library.values(), attrs, relations) : selectCreatures(library.values(), attrs, relations);
        if (name === 'SpellList' && attrs.class && (attrs.includeSubclasses === 'true' || attrs.includeOptional === 'true')) {
          const availableNames = new Set([...library.values()].filter(isSpell).map(r => r.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
          const missing = [...new Set((relations.grants ?? []).filter(g => g.class.toLowerCase() === attrs.class!.toLowerCase() &&
            (g.kind === 'subclass' && attrs.includeSubclasses === 'true' || g.kind === 'optional' && attrs.includeOptional === 'true'))
            .filter(g => !availableNames.has(g.spell.toLowerCase().replace(/[^a-z0-9]/g, ''))).map(g => g.spell))];
          if (missing.length) warnings.push(`Additional ${attrs.class} spell grants have no structured text: ${missing.join(', ')}. Consult the content audit/sourcebook pages.`);
        }
        if (attrs.summonableBy) warnings.push(relations.summoningResearch);
        if (attrs.wildShapeLevel) warnings.push('Wild Shape results are potential forms; seen-creature and DM restrictions still apply.');
        if (!records.length) warnings.push(`${token.file}:${token.line}: ${name} matched no available entries`);
        let group = '';
        for (const record of records) {
          const next = attrs.groupBy ? isCreature(record) ? `Challenge ${crLabel(record.cr)}` : record.level === 0 ? 'Cantrips' : `Level ${record.level}` : '';
          if (next && group !== next) { nodes.push({ kind: 'markdown', markdown: `\n## ${next}\n\n`, file: token.file, line: token.line }); group = next; }
          insert(record, token);
        }
      } else if (name === 'OfficialPDF') {
        throw new Error('original PDF insertions are disabled; replace OfficialPDF with reusable content components');
      } else if (name === 'SectionBreak') nodes.push({ kind: 'sectionBreak', file: token.file, line: token.line });
      else if (name === 'TableOfContents') nodes.push({ kind: 'toc', file: token.file, line: token.line });
      else if (name === 'Index') {
        if (!['spells', 'creatures', 'magic-items'].includes(attrs.type ?? '')) throw new Error('Index type must be spells, creatures, or magic-items');
        nodes.push({ kind: 'index', type: attrs.type as 'spells' | 'creatures' | 'magic-items', file: token.file, line: token.line });
      }
    } catch (e) { throw new Error(`${token.file}:${token.line}: ${(e as Error).message}`); }
  }
  if (options.referenceIntegrity && options.referencePolicy === 'include-dependency') {
    const initial = [...contentRecords.keys(), ...inlineReferences.map(r=>r.id), ...pageReferences.flatMap(r=>r.targetContentIds)];
    const added = dependencyClosure(initial, library, options.referenceDecisions, options.referenceDependencyLimit ?? 50, options.sourceAliases);
    const missing = [...new Set([...initial, ...added])].filter(id => !contentRecords.has(id)&&!embeddedIds.has(id));
    if(missing.length>(options.referenceDependencyLimit??50))throw new Error(`Reference dependency limit ${options.referenceDependencyLimit??50} exceeded; review ${missing.length} missing targets`);
    if (missing.length) {
      const token = tokens[0] ?? { kind: 'text' as const, text: '', file: 'dependencies', line: 1 };
      nodes.push({kind:'break',break:'page',file:token.file,line:token.line},{kind:'markdown',markdown:'\n# Referenced Content\n\n',file:token.file,line:token.line});
      for(const id of missing) { includedDependencies.push(id); insert(library.get(id)!, token); }
      warnings.push(`Explicit reference dependency policy included ${missing.length} records in Referenced Content: ${missing.join(', ')}`);
    }
  }
  for(const ref of pageReferences) if(options.referenceValidation !== 'report' && ref.status==='resolved') for(const id of ref.targetContentIds) {
    if(!contentRecords.has(id)&&!embeddedIds.has(id))throw new Error(`Reference integrity: ${ref.originContentId} ${ref.id}: target ${id} exists in library but is not included; include it or explicitly review an external citation`);
  }
  for (const { id, token } of inlineReferences) {
    if (!references.some(r => r.id === id) && !embeddedIds.has(id)) throw new Error(`${token.file}:${token.line}: ContentRef ${id} has no full entry in this book`);
  }
  const markdown = nodes.map(n => n.kind === 'markdown' ? n.markdown : n.kind === 'break' ? n.raw ?? `\n\\${n.break}\n` :
    `\n<!-- Tomeforge ${n.kind}${n.kind === 'official' ? ` ${n.source} ${n.pages}` : n.kind === 'index' ? ` ${n.type}` : ''}; resolved during publishing -->\n`).join('');
  return { markdown, references, nodes, includes: [], warnings: [...new Set(warnings)], contentRecords: [...contentRecords.values()], pageReferences, includedDependencies };
}
/** Original synchronous API, retained for callers compiling in-memory spell markup. */
export function compile(source: string, file: string, library: Map<string, Spell> | Map<string, Content>, template: string): Compilation {
  return expandTokens(scanSource(source, file), library as Map<string, Content>, template);
}

export async function loadBookConfig(input: string, root = ROOT): Promise<BookConfig> {
  try { return await readJson<BookConfig>(input.replace(/\.brew$/, '.book.json')); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw e; }
}

export async function compileFile(input: string, root = ROOT, config?: BookConfig, selectedRecords: Content[] = [], validation: 'strict' | 'report' = 'report'): Promise<Compilation> {
  config ??= await loadBookConfig(input, root);
  const roots = await Promise.all([path.dirname(input), path.join(root, 'guides'), path.join(root, 'library/custom'),
    ...(config.includeRoots ?? []).map(p => path.resolve(root, p))].map(async p => {
      try { return await realpath(p); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return path.resolve(p); throw e; }
    }));
  const includes: string[] = [];
  async function visit(file: string, chain: string[]): Promise<SourceToken[]> {
    const resolved = await realpath(file);
    if (!['.md', '.brew'].includes(path.extname(resolved))) throw new Error(`${file}: includes must be .md or .brew files`);
    if (!roots.some(r => { const rel = path.relative(r, resolved); return rel === '' || !rel.startsWith('..') && !path.isAbsolute(rel); })) throw new Error(`${file}: include outside configured content roots`);
    if (chain.includes(resolved)) throw new Error(`include cycle: ${[...chain, resolved].map(p => path.relative(root, p)).join(' -> ')}`);
    const tokens = scanSource(await readText(resolved), path.relative(root, resolved).split(path.sep).join('/'));
    const result: SourceToken[] = [];
    for (const token of tokens) {
      if (token.kind !== 'component' || token.name !== 'Include') { result.push(token); continue; }
      if (!token.attrs.file || Object.keys(token.attrs).some(k => k !== 'file')) throw new Error(`${token.file}:${token.line}: Include requires only file`);
      const child = path.resolve(path.dirname(resolved), token.attrs.file);
      try { includes.push(child); result.push(...await visit(child, [...chain, resolved])); }
      catch (e) { throw new Error(`${token.file}:${token.line}: include ${token.attrs.file}: ${(e as Error).message}`); }
    }
    return result;
  }
  const tokens = await visit(path.resolve(input), []);
  const [library, template, creatureTemplate, relations] = await Promise.all([
    loadContent(root, (config.privateLibraryRoots ?? []).map(p => path.resolve(root, p))),
    readText(path.join(root, 'templates/spell.md')), readText(path.join(root, 'templates/creature.md')),
    readJson<Relations>(path.join(root, 'data/research/druid-relations.json')),
  ]);
  const needsCatalog = tokens.some(t => t.kind === 'component' && (t.name === 'Class' && !t.attrs.id || t.name === 'Entry' || t.name === 'Subclass' && library.get(t.attrs.id ?? '')?.kind !== 'subclass'));
  for (const record of selectedRecords) library.set(record.id, record);
  const catalog = needsCatalog ? await loadCatalog({ root, privateRoots: config.privateLibraryRoots }) : undefined;
  const frozen = new Set(selectedRecords.map(r => r.id));
  for (const token of tokens) if (token.kind === 'component' && ['Entry', 'ContentRef', 'Subclass'].includes(token.name) && token.attrs.id && !frozen.has(token.attrs.id) &&
    (token.name !== 'ContentRef' || !library.has(token.attrs.id)) && catalog?.records.has(token.attrs.id)) {
    library.set(token.attrs.id, toLegacyContent(catalog.get(token.attrs.id),catalog.records));
  }
  // Resolve against all catalog identities, including separately addressable features.
  const referenceCatalog = catalog ?? await loadCatalog({ root, privateRoots: config.privateLibraryRoots });
  for (const record of referenceCatalog.records.values()) if (!library.has(record.id)) {
    try { library.set(record.id, toLegacyContent(record, referenceCatalog.records)); } catch { /* Draft metadata remains auditable without making it publishable. */ }
  }
  const decisions: ReferenceDecisions = {};
  for(const file of ['data/reference-resolutions.json', ...(config.privateLibraryRoots?.length ? ['private/reference/reference-resolutions.json'] : [])]) {
    try { Object.assign(decisions, await readJson(path.join(root,file))); } catch(e) { if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e; }
  }
  Object.assign(decisions, config.referenceResolutions);
  validateReferenceMetadata(Object.values(decisions),'reference resolutions');
  if(config.referencePolicy && !['strict','include-dependency','external-citation'].includes(config.referencePolicy))throw new Error('Invalid referencePolicy');
  const result = expandTokens(tokens, library, template, { creatureTemplate, relations, catalog: referenceCatalog, sourcePriority: config.sourcePriority,
    sourceAliases: await loadReferenceAliases(root, config.sourceRegistry), referenceIntegrity: true, referenceValidation: validation, referencePolicy: config.referencePolicy ?? 'strict', referenceDecisions: decisions, referenceDependencyLimit: config.referenceDependencyLimit });
  if(validation==='report')for(const ref of result.pageReferences??[])if(!['resolved','external'].includes(ref.status))result.warnings.push(`Reference ${ref.id} ${ref.status}; strict publication requires review`);
  result.includes = [...new Set(includes)]; return result;
}
