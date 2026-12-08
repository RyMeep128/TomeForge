import type { Catalog } from './catalog.js';
import type { CatalogRecord } from './catalog-types.js';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').replace(/\s+/g, ' ');

/** Resolve actual grants, not incidental references to spells or spell immunity.
 * Named grants in older transcriptions can be read without rewriting review evidence.
 * Open spell choices must be selected by the author; they never grant an entire list.
 */
export function grantedSpells(catalog: Catalog, roots: CatalogRecord[], priority: string[]) {
  const spells = [...catalog.records.values()].filter(r => r.type === 'spell');
  const named = spells.flatMap(spell => [spell.name,...spell.aliases??[]].map(name=>({spell,name,pattern:new RegExp('^'+escape(name)+'\\b','i')}))).sort((a,b)=>b.name.length-a.name.length);
  const found = new Map<string, CatalogRecord>(), visited = new Set<string>(), warnings = new Set<string>();
  const add = (id: string) => {
    const record = catalog.get(id);
    if (record.type !== 'spell') throw new Error(`Granted spell is not a spell: ${id}`);
    found.set(id, record);
  };
  function visit(record: CatalogRecord) {
    if (visited.has(record.id)) return;
    visited.add(record.id);
    if ('grantedSpellIds' in record.content) for (const id of record.content.grantedSpellIds ?? []) add(id);
    if ('spellGrants' in record.content) for (const grant of record.content.spellGrants ?? []) for (const id of grant.spellIds) add(id);
    const features = 'features' in record.content ? record.content.features : 'traits' in record.content ? record.content.traits : [];
    for (const ref of features ?? []) {
      if (!('featureId' in ref)) continue;
      const feature = catalog.get(ref.featureId);
      if (feature.type !== 'feature') throw new Error(`Invalid feature grant: ${ref.featureId}`);
      visit(feature);
    }
    for (const edge of record.relationships) {
      if (edge.type !== 'grants') continue;
      if (edge.external) { warnings.add(`${record.name}: grant ${edge.targetId} is unavailable in the library.`); continue; }
      const target = catalog.get(edge.targetId);
      if (target.type === 'spell') add(target.id);
      else if (target.type === 'feature') visit(target);
    }
    // A subrace inherits its parent, but selecting a race doesn't select every subrace.
    if (record.type === 'subrace' && record.content.parentRaceId) visit(catalog.get(record.content.parentRaceId));
    let description = record.content.description;
    if (record.type === 'race') {
      for (const id of record.content.subraceIds ?? []) {
        const name = catalog.get(id).name;
        description = description.split(new RegExp(`^#{1,6} ${escape(name)}\\s*$`, 'm'))[0]!;
      }
    }
    const text = plain(description);
    // All of these constructions explicitly give the reader a named spell.
    const prefix = /\byou (?:(?:can|may) (?:also )?cast|(?:also )?(?:know|learn)|gain the ability to cast) (?:the )?/gi;
    for (const match of text.matchAll(prefix)) {
      let remaining = text.slice(match.index! + match[0].length).replace(/^(?:each of )?(?:the )?following spells?(?: with this (?:ability|trait|feat))?:\s*/i,'');
      while (remaining) {
        const matches = named.filter(({pattern}) => pattern.test(remaining));
        if (!matches.length) break;
        const length=matches[0]!.name.length;
        for (const {spell,name} of matches) if(name.length===length)found.set(spell.id,spell);
        remaining=remaining.slice(length).replace(/^\s+(?:spells?|cantrips?)\b/i,'');
        const next=/^(?:,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+)(?:the\s+)?/i.exec(remaining);
        if (!next) break;
        remaining=remaining.slice(next[0].length);
      }
    }
    if (/\b(?:spell|cantrip)s?[^.!?]{0,100}\b(?:your choice|choose)|\bchoose[^.!?]{0,100}\b(?:spell|cantrip)/i.test(text)) {
      warnings.add(`${record.name}: choose any optional spells below; only named grants and your selections are added automatically.`);
    }
  }
  for (const root of roots) visit(root);
  // Legacy prose can mention multiple publications of a spell; prefer one explicit version.
  const byName = new Map<string, CatalogRecord[]>();
  for (const spell of found.values()) {
    const key = spell.name.toLowerCase(), group = byName.get(key) ?? [];
    group.push(spell); byName.set(key, group);
  }
  const resolved = [...byName.values()].flatMap(group => group.length === 1 ? group :
    catalog.resolveVersions(group, priority));
  return { spells: resolved, warnings: [...warnings] };
}
