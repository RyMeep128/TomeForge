import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Content } from './model.js';
import { emptyContent, markUnknowns, validateCatalogRecord, type CatalogRecord, type Expression } from './catalog-schema.js';
import { classDefinition, subclassDefinition, parentClassName, classInventory } from './class-metadata.js';

export const slug = (s: string): string => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const key = (s: string): string => slug(s).replaceAll('-', '');
type FeatureIdentities = Record<string, Record<string, { id:string; level:number|null }[]>>;
const featureIdentities: FeatureIdentities = JSON.parse(readFileSync(new URL('../data/research/feature-identities.json',import.meta.url),'utf8'));
export function stableFeatureId(ownerId: string, name: string, level: number|null, occurrences=1): string {
  const previous=featureIdentities[ownerId]?.[slug(name)]??[];
  return previous.find(e=>e.level===level)?.id ?? (previous.length===1&&occurrences===1 ? previous[0]!.id : `${ownerId}-feature-${level??'unknown'}-${slug(name)}`);
}
export const fingerprint = (value: unknown): string => {
  const stable = (v: any): any => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
};
export function sections(body: string): CatalogRecord['sections'] {
  const matches = [...body.matchAll(/^(#{1,6})\s+(.+)\r?$/gm)];
  return matches.map((m, i) => ({ heading: m[2]!.trim(), depth: m[1]!.length, markdown: body.slice(m.index! + m[0].length, matches[i + 1]?.index).trim() }));
}
function boldSections(body: string): CatalogRecord['sections'] {
  const matches = [...body.matchAll(/^\*\*([^*\n]+?)[.:]?\*\*\s*/gm)];
  return matches.map((m, i) => ({ heading: m[1]!.replace(/[.:]$/, ''), depth: 4,
    markdown: body.slice(m.index! + m[0].length, matches[i + 1]?.index).trim() }));
}
export function tables(body: string): CatalogRecord['tables'] {
  const result: CatalogRecord['tables'] = [];
  const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(v => v.trim());
  for (const match of body.matchAll(/(?:^\|[^\n]+\|\r?\n){2,}(?:^\|[^\n]+\|\r?$)?/gm)) {
    const lines = match[0].trim().split(/\r?\n/), divider = lines.findIndex(l => cells(l).every(c => /^:?-{2,}:?$/.test(c)));
    if (divider < 1) continue;
    result.push({ caption: null, columns: cells(lines[divider - 1]!), rows: lines.slice(divider + 1).map(cells), markdown: match[0] });
  }
  return result;
}
export function normalizeRecord(record: Content, origin: CatalogRecord['origin'] = 'official'): CatalogRecord {
  const r: any = record, subclass = origin === 'official' ? subclassDefinition(r.name, r.source.book) : undefined;
  const exactSubclassSection = r.kind === 'rules' && subclass?.sources.some(s => s.book === r.source.book && s.page === r.source.page);
  const type = exactSubclassSection ? 'subclass' : r.kind === 'rules' ? 'rule' : r.kind === 'magic-item' ? 'magic_item' : r.kind ?? 'spell';
  const body = r.body ?? r.description ?? '', content = emptyContent(type);
  content.description = body;
  const book = r.source.book, knownBook = ['SRD 5.1', 'PHB-2014', 'XGtE', 'TCoE'].includes(book);
  const c: CatalogRecord = { id: r.id, name: r.name, type, subtype: null, ruleset: '2014', schemaVersion: 1,
    source: { book, bookCode: knownBook ? ({ 'SRD 5.1': 'SRD51', 'PHB-2014': 'PHB', XGtE: 'XGtE', TCoE: 'TCoE' } as any)[book] : null,
      pages: r.sourcePages ?? (r.source.page ? [r.source.page] : null), publisher: knownBook ? 'Wizards of the Coast' : null,
      publicationYear: ({ 'PHB-2014': 2014, XGtE: 2017, TCoE: 2020 } as any)[book] ?? null },
    origin, author: null, license: { type: r.provenance.license || null, redistributable: /^(CC-BY-4\.0|CC0|OGL-1\.0a)$/.test(r.provenance.license) ? true : knownBook && book !== 'SRD 5.1' ? false : null },
    tags: null, aliases: r.aliases ?? (r.equivalentSources?.length ? [...new Set(r.equivalentSources.map((s: any) => s.name).filter((s: string) => s !== r.name))] : null), relationships: [], replaces: null, replacedBy: null,
    status: { transcribed: true, reviewed: r.reviewStatus === 'reviewed', verified: false }, unknowns: {},
    enrichment: { version: 1, inputHash: fingerprint(r), verifiedFields: [], evidence: [] },
    ...(r.pageReferences ? { pageReferences: structuredClone(r.pageReferences) } : {}), provenance: structuredClone(r.provenance), transcription: structuredClone(r), sections: sections(body), tables: tables(body), content,
  } as unknown as CatalogRecord;
  if (type === 'subclass' && subclass) c.aliases = [...new Set([...(c.aliases ?? []), subclass.name, ...subclass.aliases])].filter(name => name !== c.name);
  if (type === 'spell') Object.assign(content, { level: r.level, school: r.school, castingTime: r.castingTime, range: r.range,
    duration: r.duration, concentration: r.concentration, ritual: r.ritual,
    components: { verbal: r.components.verbal, somatic: r.components.somatic, material: r.components.material,
      materialDescription: r.components.description || (r.components.material ? null : ''), materialCostGP: null, materialConsumed: null },
    higherLevelDescription: r.higherLevel });
  if (type === 'creature') {
    const [creatureType, subtype] = r.type.split(/\s*\(/);
    Object.assign(content, { size: r.size, creatureType, creatureSubtypes: subtype ? [subtype.replace(/\)$/, '')] : [], alignment: r.alignment,
      challengeRating: r.cr, experiencePoints: r.experiencePoints ?? null, armorClass: { value: r.armorClass, description: r.armorClassText ?? r.armorDetail },
      hitPoints: { average: r.hitPoints, dice: r.hitDice, description: `${r.hitPoints} (${r.hitDice})` },
      speed: Object.fromEntries(['walk','fly','swim','burrow','climb'].map(k => [k, r.speed[k] ?? 0])),
      hover: r.hover, swarm: r.swarm ?? /^swarm\b/i.test(r.type), abilityScores: r.abilities,
      savingThrows: r.saves, skills: r.skills, traits: r.traits,
      ...Object.fromEntries(Object.entries({ actions: 'ACTION', bonusActions: 'BONUS_ACTION', reactions: 'REACTION', legendaryActions: 'LEGENDARY_ACTION', mythicActions: 'MYTHIC_ACTION', lairActions: 'LAIR_ACTION' })
        .map(([field, section]) => [field, r.actions.filter((a: any) => a.section === section).map(({ name, description }: any) => ({ name, description }))])),
      spellcasting: r.traits.filter((t: any) => /spellcasting/i.test(t.name)),
    });
    for (const [field, label] of Object.entries({ damageImmunities: 'Damage Immunities', damageResistances: 'Damage Resistances', damageVulnerabilities: 'Damage Vulnerabilities', conditionImmunities: 'Condition Immunities' })) {
      const defense = r.defenses.find((d: any) => key(d.label) === key(label));
      content[field] = defense ? defense.text.split(/[,;]/).map((s: string) => s.trim()) : [];
    }
    content.languages = r.languages === '—' || r.languages === '-' ? [] : r.languages.split(',').map((s: string) => s.trim()).filter(Boolean);
    content.senses = r.senses ? { description: r.senses } : {};
  }
  if (type === 'magic_item') Object.assign(content, { itemType: r.category, rarity: r.rarity, requiresAttunement: r.attunement.required,
    attunementRequirements: r.attunement.requirement ? [{ op: 'text', text: r.attunement.requirement }] : [] });
  if (['rule', 'introduction', 'condition', 'language'].includes(type)) Object.assign(content, { sections: c.sections, tables: c.tables });
  enrichText(c);
  markUnknowns(c);
  return c;
}

const abilities = 'strength dexterity constitution intelligence wisdom charisma'.split(' ');
export function parsePrerequisite(text: string): Expression {
  const clean = text.replace(/\*+/g, '').trim();
  const conjunctions = clean.split(/\s+and\s+/i);
  if (conjunctions.length > 1 && conjunctions.every(s => /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+\d+(?:\s+or higher)?$/i.test(s))) {
    return { op: 'all', conditions: conjunctions.map(parsePrerequisite) };
  }
  const alternatives = clean.split(/\s+or\s+/i);
  if (alternatives.length > 1 && alternatives.every(s => /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+\d+(?:\s+or higher)?$/i.test(s))) {
    return { op: 'any', conditions: alternatives.map(parsePrerequisite) };
  }
  const match = /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+(\d+)(?:\s+or higher)?$/i.exec(clean);
  return match ? { op: 'ability', ability: match[1]!.toLowerCase() as any, minimum: Number(match[2]) } : { op: 'text', text: clean };
}
function enrichText(record: CatalogRecord) {
  const c: any = record.content, body = c.description, plain = body.replace(/\*+/g, '');
  if (record.type === 'class') {
    const hd = /Hit Dice:\s*(?:1\s*)?d(6|8|10|12)\b/i.exec(plain); if (hd) c.hitDie = Number(hd[1]);
    for (const [field, label] of Object.entries({ armorProficiencies: 'Armor', weaponProficiencies: 'Weapons', toolProficiencies: 'Tools', savingThrowProficiencies: 'Saving Throws' })) {
      const m = new RegExp(`^${label}:\\s*(.+)$`, 'mi').exec(plain);
      if (m) c[field] = /^none\.?$/i.test(m[1]!.trim()) ? [] : m[1]!.split(',').map(s => s.trim());
    }
    const skill = /^Skills:\s*Choose\s+(\w+)\s+from\s+(.+)$/mi.exec(plain);
    if (skill) c.skillProficiencies = { count: ({ two: 2, three: 3, four: 4 } as any)[skill[1]!.toLowerCase()] ?? null, options: skill[2]!.split(/,\s*|\s+and\s+/).map(s => s.replace(/^and\s+/i, '')), description: skill[0] };
    const ability = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) is your spellcasting ability/i.exec(plain);
    if (ability) c.spellcastingAbility = ability[1]!.toLowerCase();
    const equipment = record.sections.find(s => /^Equipment$/.test(s.heading));
    if (equipment) c.startingEquipment = equipment.markdown.split(/\n\s*\n/).map((s: string) => s.trim()).filter((s: string) => !!s && !s.startsWith('|'));
    const table = record.tables.find(t => t.columns.some(v => /^level$/i.test(v)) && t.columns.some(v => /^features$/i.test(v)));
    if (table) c.progressionTable = table.rows.filter(row => /^\d+(?:st|nd|rd|th)$/.test(row[0] ?? '')).map(row => ({ level: parseInt(row[0]!), cells: Object.fromEntries(table.columns.map((col, i) => [col, row[i] ?? ''])) }));
  }
  if (record.type === 'feat') {
    const prereq = /Prerequisite:\s*([^\n]+)/i.exec(plain);
    if (prereq) c.prerequisites = [parsePrerequisite(prereq[1]!)];
    if (/You can select this feat multiple times/i.test(plain)) c.repeatable = true;
  }
  if (record.type === 'magic_item') {
    const charges = /\b(?:has|have) (\d+) charges\b/i.exec(plain);
    if (charges) c.charges = { amount: Number(charges[1]), ability: null, perLevel: null, description: charges[0] };
    if (/\b(?:is|are) cursed\b|^#+\s*Curse\b/im.test(plain)) c.cursed = true;
    if (/\b(?:is a|is) sentient\b/i.test(plain)) c.sentient = true;
  }
  if (['feat','race','subrace'].includes(record.type)) {
    const bonuses = [...plain.matchAll(/(?:Your\s+|Increase your\s+)(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score(?:\s+increases)?\s+by\s+(\d+)/gi)]
      .map(m => ({ abilities: [m[1]!.toLowerCase()], amount: Number(m[2]), choose: null, description: m[0] }));
    if (bonuses.length) c.abilityScoreBonuses = bonuses;
    const choice = /Increase your ([^.\n]+?) score by (\d+)/i.exec(plain);
    if (choice) {
      const choices = choice[1]!.split(/,\s*(?:or\s+)?|\s+or\s+/).map(s => s.toLowerCase().trim());
      if (choices.length > 1 && choices.every(s => abilities.includes(s))) {
        c.abilityScoreBonuses ??= [];
        c.abilityScoreBonuses.push({ abilities: choices, amount: Number(choice[2]), choose: 1, description: choice[0] });
      }
    }
  }
  if (record.type === 'background') {
    for (const [field, label] of Object.entries({ skillProficiencies: 'Skill Proficiencies', toolProficiencies: 'Tool Proficiencies' })) {
      const m = new RegExp(`${label}:\\s*([^\\n]+)`, 'i').exec(plain);
      if (m) c[field] = m[1]!.split(',').map(s => s.trim());
    }
    const equipment = /Equipment:\s*([^\n]+)/i.exec(plain); if (equipment) c.startingEquipment = [equipment[1]];
    for (const [field, heading] of Object.entries({ personalityTraits: 'Personality Trait', ideals: 'Ideal', bonds: 'Bond', flaws: 'Flaw' })) {
      const table = record.tables.find(t => t.columns.some(c => key(c) === key(heading)));
      if (table) c[field] = table.rows.map(row => row.slice(1).join(' | '));
    }
  }
  if (record.type === 'spell' && c.components.material) {
    const material = c.components.materialDescription ?? '';
    const cost = /(?:worth|costing|valued at)\s+(?:at least\s+)?([\d,]+(?:\.\d+)?)\s*(gp|sp|cp|pp)/i.exec(material);
    if (cost) c.components.materialCostGP = Number(cost[1]!.replaceAll(',', '')) * ({ gp: 1, sp: .1, cp: .01, pp: 10 } as any)[cost[2]!.toLowerCase()];
    if (/\bconsumes?\b/i.test(material)) c.components.materialConsumed = true;
  }
  if (record.type === 'spell') {
    const found = (pattern: RegExp) => [...new Set([...plain.matchAll(pattern)].map(m => m[1]!.toLowerCase()))];
    const damage = found(/\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder) damage\b/gi);
    if (damage.length) c.damageTypes = damage;
    const saves = found(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw\b/gi); if (saves.length) c.savingThrows = saves;
    const attack = /\b(melee|ranged) spell attack\b/i.exec(plain); if (attack) c.attackType = `${attack[1]!.toLowerCase()}-spell`;
  }
  if (['race', 'subrace'].includes(record.type)) {
    const size = /\bYour size is (Small|Medium)\b/i.exec(plain); if (size) c.sizes = [size[1]];
    const walk = /\bYour base walking speed is (\d+) feet/i.exec(plain); if (walk) c.speed = { walk: Number(walk[1]), fly: null, swim: null, climb: null, burrow: null };
    const language = /You can speak, read, and write ([^.]+)/i.exec(plain); if (language && !/choice|choose|extra/i.test(language[1]!)) c.languages = language[1]!.split(/,\s*|\s+and\s+/);
  }
}

export function enrichLibrary(input: Iterable<CatalogRecord>): Map<string, CatalogRecord> {
  const records = new Map<string, CatalogRecord>();
  for (const r of input) { if (records.has(r.id)) throw new Error(`duplicate id ${r.id}`); records.set(r.id, structuredClone(r)); }
  const originals = [...records.values()];
  const find = (type: string, name: string, book: string) => {
    const namedEquivalents: Record<string, string> = { tashashideouslaughter: 'hideouslaughter', evardsblacktentacles: 'blacktentacles', melfsacidarrow: 'acidarrow' };
    const wanted = namedEquivalents[key(name)] ?? key(name);
    const matches = originals.filter(r => r.type === type && (key(r.name) === key(name) || key(r.name) === wanted || r.aliases?.some(a => key(a) === key(name))));
    return matches.find(r => r.source.book === book) ?? matches.find(r => r.source.book === 'SRD 5.1') ?? (matches.length === 1 ? matches[0] : undefined);
  };
  function relate(r: CatalogRecord, type: CatalogRecord['relationships'][number]['type'], target: CatalogRecord, conditions: Expression[] = []) {
    if (!r.relationships.some(x => x.type === type && x.targetId === target.id && JSON.stringify(x.conditions) === JSON.stringify(conditions))) r.relationships.push({ type, targetId: target.id, conditions, external: false });
  }
  for (const record of originals) {
    const c: any = record.content, legacy: any = record.transcription;
    if (record.type === 'subclass') {
      const name = parentClassName(record), parent = name && find('class', name, record.source.book);
      if (name) c.selectionLevel = classDefinition(name)!.selectionLevel;
      if (parent) {
        c.parentClassId = parent.id; relate(record, 'belongs_to', parent);
        const proof = classInventory.sources.find(s => s.book === record.source.book && s.sourceHash === record.provenance?.revision);
        if (proof) {
          record.enrichment.verifiedFields.push('content.parentClassId');
          record.enrichment.evidence.push({ field:'content.parentClassId', sourceHash:proof.sourceHash,
            pages:proof.evidencePages, method:`${record.source.book}: resolved source-inventoried subclass ownership to the existing ${name} record ID` });
        }
      }
      const grants: any[] = [], expanded: string[] = [];
      for (const section of record.sections) for (const table of tables(section.markdown)) {
        if (!table.columns.some(col => /spells/i.test(col) && !/known|slots/i.test(col))) continue;
        let condition = section.heading;
        const expandedList = /expanded/i.test(section.heading);
        for (const row of table.rows) {
          if (!/^\d+(?:st|nd|rd|th)?$/.test(row[0] ?? '')) {
            if (row[0] && !/level/i.test(row[0])) condition = row[0];
            continue;
          }
          const names = row.slice(1).join(' ').replace(/\*/g, '').split(/,\s*/).map(s => s.trim()).filter(Boolean);
          if (!names.length || names.some(n => /^\d+$/.test(n))) continue;
          const ids: string[] = [];
          for (const name of names) {
            const spell = find('spell', name, record.source.book);
            const targetId = spell?.id ?? `unavailable-spell-${slug(name)}-2014`;
            ids.push(targetId);
            record.relationships.push({ type: expandedList ? 'available_to' : 'grants', targetId, external: !spell,
              conditions: [{ op: 'text', text: `${condition}: ${name}` }] });
          }
          if (expandedList) expanded.push(...ids);
          else grants.push({ level: parseInt(row[0]!), spellIds: ids, alwaysPrepared: /always[^.]{0,80}prepared/i.test(c.description) ? true : null,
            condition: { op: 'text', text: condition } });
        }
      }
      if (grants.length) c.spellGrants = grants;
      if (expanded.length) c.expandedSpellList = expanded;
    }
    if (record.type === 'class') {
      c.subclassSelectionLevel = classDefinition(record.name)?.selectionLevel ?? c.subclassSelectionLevel;
      const rules = originals.filter(r => r.type === 'rule' && key(r.name) === 'multiclassing');
      const multiclass = rules.find(r => r.source.book === record.source.book) ?? rules.find(r => r.source.book === 'SRD 5.1');
      const prerequisites = multiclass?.tables.find(t => t.columns.some(col => key(col) === 'abilityscoreminimum'));
      const row = prerequisites?.rows.find(row => key(row[0] ?? '') === key(record.name));
      if (row?.[1]) { c.multiclassRequirements = [parsePrerequisite(row[1])]; relate(record, 'references', multiclass!); }
      for (const overview of originals.filter(r => r.source.book === record.source.book)) for (const table of overview.tables) {
        const index = table.columns.findIndex(col => key(col) === 'primaryability');
        if (index < 0) continue;
        const entry = table.rows.find(row => key(row[0] ?? '') === key(record.name));
        if (entry?.[index]) { c.primaryAbilities = entry[index]!.split(/,\s*|\s+and\s+|\s+or\s+/).map(s => s.toLowerCase()); relate(record, 'references', overview); }
      }
    }
    if (record.type === 'spell' && legacy?.classes) {
      const parents = legacy.classes.map((name: string) => find('class', name, record.source.book));
      if (parents.every(Boolean)) c.classIds = parents.map((p: CatalogRecord) => p.id);
      for (const parent of parents.filter(Boolean)) relate(record, 'available_to', parent);
      for (const grant of legacy.availability ?? []) {
        if (grant.kind !== 'subclass' || !grant.grant) continue;
        const parent = find('subclass', grant.grant.split(':')[0], record.source.book);
        if (parent) { c.subclassIds ??= []; if (!c.subclassIds.includes(parent.id)) c.subclassIds.push(parent.id);
          relate(record, 'available_to', parent, [{ op: 'text', text: grant.grant }]); }
      }
    }
    for (const equivalent of legacy?.equivalentSources ?? []) {
      const other = originals.find(r => r.id !== record.id && r.type === record.type && r.source.book === equivalent.book && key(r.name) === key(equivalent.name));
      if (other) { relate(record, 'variant_of', other); relate(other, 'variant_of', record); }
    }
  }
  function derived(owner: CatalogRecord, type: CatalogRecord['type'], suffix: string, name: string, description: string): CatalogRecord {
    const record = structuredClone(owner) as CatalogRecord;
    record.id = `${owner.id}-${suffix}`; record.name = name; record.type = type;
    record.content = { ...emptyContent(type), description } as any;
    record.transcription = null; record.relationships = [{ type: 'belongs_to', targetId: owner.id, conditions: [], external: false }];
    record.aliases=[]; record.replaces=null; record.replacedBy=null;
    record.sections = sections(description); record.tables = tables(description); record.unknowns = {};
    record.enrichment = { version: 1, inputHash: owner.enrichment.inputHash, verifiedFields: [], evidence: [] };
    record.status.verified = false;
    if (records.has(record.id)) throw new Error(`derived id collision ${record.id}`);
    records.set(record.id, record); relate(owner, 'references', record);
    return record;
  }
  const subraceNames = new Set(['High Elf','Wood Elf','Dark Elf (Drow)','Dark Elf','Drow','Hill Dwarf','Mountain Dwarf','Rock Gnome','Forest Gnome','Lightfoot','Stout']);
  for (const owner of originals.slice()) {
    if (owner.type === 'race') {
      const subsections = owner.sections.filter(s => subraceNames.has(s.heading));
      if (subsections.length) {
        owner.content.subraceIds = [];
        for (const s of subsections) {
          const child = derived(owner, 'subrace', `subrace-${slug(s.heading)}`, s.heading, s.markdown);
          (child.content as any).parentRaceId = owner.id; enrichText(child); owner.content.subraceIds.push(child.id); originals.push(child);
        }
      }
    }
    if (owner.type === 'rule' && key(owner.name) === 'conditions') {
      for (const s of owner.sections) if (['blinded','charmed','deafened','exhaustion','frightened','grappled','incapacitated','invisible','paralyzed','petrified','poisoned','prone','restrained','stunned','unconscious'].includes(key(s.heading))) {
        const condition = derived(owner, 'condition', `condition-${slug(s.heading)}`, s.heading, s.markdown);
        Object.assign(condition.content, { parentSectionId: owner.id, category: 'condition', sections: sections(s.markdown), tables: tables(s.markdown) });
      }
    }
    if (owner.type === 'rule' && key(owner.name) === 'languages') {
      for (const [ti, table] of owner.tables.entries()) if (table.columns.some(c => key(c) === 'language')) for (const row of table.rows) {
        if (!row[0]) continue;
        const language = derived(owner, 'language', `language-${ti + 1}-${slug(row[0])}`, row[0],
          table.columns.map((column, i) => `**${column}:** ${row[i] ?? ''}`).join('\n\n'));
        Object.assign(language.content, { category: 'language', parentSectionId: owner.id, sections: [], tables: [] });
      }
    }
    if (owner.type !== 'equipment') continue;
    if (!['adventuringgear','weapons','armor','armorandshields','tools','mountsandvehicles','tradegoods'].includes(key(owner.name))) continue;
    for (const [ti, table] of owner.tables.entries()) {
      const columns = table.columns.map(key), costIndex = columns.findIndex(c => c === 'cost');
      if (costIndex < 0) continue;
      const heading = owner.sections.find(s => s.markdown.includes(table.markdown.trim()))?.heading ?? null;
      let category: string | null = heading;
      for (const row of table.rows) {
        const name = row[0]?.replace(/\*+/g, '').trim(); if (!name) continue;
        if (row.slice(1).every(c => !c)) { category = name; continue; }
        const type = columns.includes('damage') ? 'weapon' : columns.some(c => c === 'armorclassac' || c === 'armorclass') ? 'armor'
          : key(owner.name) === 'tools' ? 'tool' : /waterborne vehicles/i.test(heading ?? '') || /drawn vehicles/i.test(heading ?? '') && ['carriage','cart','chariot','sled','wagon'].includes(key(name)) ? 'vehicle' : 'equipment';
        const child = derived(owner, type, `${type}-${ti + 1}-${slug(name)}`, name,
          `| ${table.columns.join(' | ')} |\n| ${table.columns.map(() => '---').join(' | ')} |\n| ${row.join(' | ')} |`);
        const c: any = child.content; c.category = category;
        const cost = /^([\d,]+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)$/i.exec(row[costIndex] ?? '');
        if (cost) c.costGP = Number(cost[1]!.replaceAll(',', '')) * ({ cp: .01, sp: .1, ep: .5, gp: 1, pp: 10 } as any)[cost[2]!.toLowerCase()];
        const weight = row[columns.indexOf('weight')] ?? '', wm = /^(\d+(?:\.\d+)?)(?:\/(\d+))?\s*lb\.?$/i.exec(weight);
        if (wm) c.weight = Number(wm[1]) / Number(wm[2] ?? 1);
        if (type === 'weapon') {
          const damage = /^(\d+d\d+|\d+)\s+([a-z]+)$/i.exec(row[columns.indexOf('damage')] ?? '');
          if (damage) { c.damageDice = damage[1]; c.damageType = damage[2]; }
          c.weaponType = category && /melee/i.test(category) ? 'melee' : category && /ranged/i.test(category) ? 'ranged' : null;
          const properties = row[columns.indexOf('properties')] ?? '';
          if (properties) c.properties = /^[—–-]$/.test(properties) ? [] : properties.split(/,\s*(?![^()]*\))/);
          const range = /range\s+(\d+)\/(\d+)/i.exec(properties); if (range) { c.normalRange = Number(range[1]); c.longRange = Number(range[2]); }
          child.unknowns['content.mastery'] = 'not_applicable';
        }
        if (type === 'armor') {
          const acText = row[columns.findIndex(c => c.startsWith('armorclass'))] ?? '', ac = /^(\d+)/.exec(acText), max = /max\s*(\d+)/i.exec(acText);
          if (ac) c.baseArmorClass = Number(ac[1]);
          if (ac) c.addsDexterityModifier = /dex/i.test(acText);
          if (max) c.maximumDexterityModifier = Number(max[1]);
          const strength = row[columns.indexOf('strength')] ?? '', str = /Str\s*(\d+)/i.exec(strength);
          if (str) c.strengthRequirement = Number(str[1]); else if (/^[—–-]$/.test(strength)) c.strengthRequirement = 0;
          const stealth = row[columns.indexOf('stealth')] ?? '';
          if (/disadvantage/i.test(stealth)) c.stealthDisadvantage = true; else if (/^[—–-]$/.test(stealth)) c.stealthDisadvantage = false;
        }
      }
    }
  }
  // Equivalence comes from inventoried identities, never display names alone.
  for (const r of originals.filter(r => r.type === 'class' || r.type === 'subclass')) {
    for (const other of originals.filter(o => o.id !== r.id && o.type === r.type && o.origin === r.origin && (r.type === 'class' ? key(o.name) === key(r.name) :
      subclassDefinition(r.name, r.source.book)?.key === subclassDefinition(o.name, o.source.book)?.key))) {
      if (r.origin === 'official' && (r.type === 'class' && classDefinition(r.name) || r.type === 'subclass' &&
        subclassDefinition(r.name, r.source.book)?.key === subclassDefinition(other.name, other.source.book)?.key && subclassDefinition(r.name, r.source.book))) relate(r, 'variant_of', other);
    }
  }
  for (const record of originals) {
    const c: any = record.content;
    if (record.type === 'class') c.subclassIds = originals.filter(r => r.type === 'subclass' && (r.content.parentClassId === record.id ||
      parentClassName(r) === record.name)).map(r => r.id);
    if (!['class','subclass','race','subrace','background','feat'].includes(record.type)) continue;
    const links: { level: number | null; featureId: string }[] = [];
    const headings: CatalogRecord['sections'] = [];
    const raceBody = record.type === 'race' ? c.description.split(new RegExp(`^#### (?:${[...subraceNames].map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*$`, 'm'))[0] : c.description;
    let sourceSections = record.type === 'race' || record.type === 'subrace' ? boldSections(raceBody).filter(s => !/^(Age|Alignment|Size|Speed|Languages|Ability Score Increase)$/.test(s.heading))
      : record.type === 'background' ? record.sections.filter(s => /^Feature:/.test(s.heading))
      : record.type === 'feat' ? [{ heading: record.name, depth: 4, markdown: c.description }]
      : record.sections.filter(s => s.depth === 4);
    if (record.type === 'class' && c.progressionTable) {
      const featureNames = new Set<string>(c.progressionTable.flatMap((row: any) => Object.entries(row.cells).filter(([k]) => /^features$/i.test(k))
        .flatMap(([, v]) => String(v).split(/,\s*/).map(s => key(s.replace(/\([^)]*\)/g, ''))))));
      const primary: CatalogRecord['sections'] = [];
      for (const section of sourceSections) {
        if (featureNames.has(key(section.heading))) primary.push({ ...section });
        else if (primary.length && (/^(Cantrips|Spellcasting Ability|Ritual Casting|Spellcasting Focus|Preparing and Casting Spells|Spells Known|Spell Slots|Learning Spells|Beast Shapes)/i.test(section.heading) || section.markdown.startsWith('|'))) {
          primary.at(-1)!.markdown += `\n\n#### ${section.heading}\n\n${section.markdown}`;
        }
      }
      sourceSections = primary;
    }
    for (const section of sourceSections) {
      const previous = headings.find(s => s.heading === section.heading);
      // Table captions and later option lists may repeat their owning feature heading.
      if (previous?.heading === section.heading) previous.markdown += `\n\n${section.markdown}`;
      else headings.push({ ...section });
    }
    for (const section of headings) {
      if (/^(Hit Points|Proficiencies|Equipment|Class Features|.* Spell List|.* Traits)$/i.test(section.heading) || /^\|/.test(section.markdown)) continue;
      let levels: number[] = [];
      let levelEvidence: string | undefined;
      if (record.type === 'class' && c.progressionTable) {
        levels = c.progressionTable.filter((row: any) => Object.entries(row.cells).some(([k, v]) => /^features$/i.test(k) && (v as string).split(/,\s*/).some(f => key(f.replace(/\([^)]*\)/g, '')) === key(section.heading)))).map((row: any) => row.level);
        if(levels.length)levelEvidence='Exact class progression row in reviewed transcription';
      }
      if (!levels.length) {
        const openingParagraph = section.markdown.replace(/\*+/g, '').trim().split(/\n\s*\n/)[0] ?? '';
        const label = /^(\d+)(?:st|nd|rd|th)[–-]level\b/i.exec(openingParagraph);
        const m = /(?:at|reach)\s+(\d+)(?:st|nd|rd|th)(?:[–-]+|\s+)level/i.exec(openingParagraph);
        if(label){levels=[Number(label[1])];levelEvidence='Explicit subclass-feature level label in reviewed transcription';}
        else if (m) levels = [Number(m[1])];
        else {
          const sequence = /(?:^|[.!?]\s+)At\s+(\d+)(?:st|nd|rd|th),[^.]*\blevel/i.exec(openingParagraph);
          if (sequence) levels = [Number(sequence[1])];
        }
      }
      if (!levels.length) levels = [0];
      for (const level of levels) {
        const id = stableFeatureId(record.id,section.heading,level||null,levels.length);
        if (records.has(id)) throw new Error(`feature id collision ${id}`);
        const feature = structuredClone(record) as CatalogRecord;
        feature.id = id; feature.name = section.heading; feature.type = 'feature'; feature.transcription = null;
        feature.aliases=[]; feature.replaces=null; feature.replacedBy=null;
        feature.sections = []; feature.tables = tables(section.markdown); feature.relationships = [];
        feature.content = { ...emptyContent('feature'), parentClassId: record.type === 'class' ? record.id : c.parentClassId ?? null,
          parentSubclassId: record.type === 'subclass' ? record.id : null, requiredLevel: level || null, description: section.markdown } as any;
        const activation = [...new Set([...section.markdown.matchAll(/\b(?:as (?:an?|your)|use your) (bonus action|reaction|action)\b/gi)].map(m => m[1]!.toLowerCase().replace(' ', '_')))];
        if (activation.length === 1) (feature.content as any).activationType = activation[0];
        feature.unknowns = {}; feature.status = { transcribed: true, reviewed: record.status.reviewed, verified: false };
        feature.enrichment = { version: 1, inputHash: record.enrichment.inputHash, verifiedFields: [], evidence: [] };
        if(level&&levelEvidence&&record.status.reviewed&&record.provenance?.revision){
          feature.enrichment.verifiedFields.push('content.requiredLevel');
          feature.enrichment.evidence.push({field:'content.requiredLevel',sourceHash:String(record.provenance.revision),pages:record.source.pages??[],method:levelEvidence});
        }
        relate(feature, 'belongs_to', record); relate(record, 'grants', feature); markUnknowns(feature);
        records.set(id, feature); links.push({ level: level || null, featureId: id });
      }
    }
    if (links.length) c[record.type === 'race' || record.type === 'subrace' ? 'traits' : 'features'] = links;
  }
  for (const owner of originals) {
    for (const [index, table] of owner.tables.entries()) {
      const record = structuredClone(owner) as CatalogRecord;
      record.type = 'table'; record.id = `${owner.id}-table-${index + 1}`; record.name = `${owner.name}: table ${index + 1}`;
      record.aliases=[]; record.replaces=null; record.replacedBy=null;
      record.content = { ...table, parentSectionId: owner.id, description: table.markdown } as any;
      record.relationships = [{ type: 'belongs_to', targetId: owner.id, external: false, conditions: [] }];
      record.transcription = null; record.sections = []; record.tables = []; record.unknowns = {};
      record.enrichment = { version: 1, inputHash: owner.enrichment.inputHash, verifiedFields: [], evidence: [] };
      record.status.verified = false;
      if (records.has(record.id)) throw new Error(`table id collision ${record.id}`);
      records.set(record.id, record);
      relate(owner, 'references', record);
    }
  }
  for (const record of records.values()) { markUnknowns(record); validateCatalogRecord(record, record.id); }
  return records;
}
