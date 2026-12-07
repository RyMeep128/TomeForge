import type { ContentBlock, SubclassDraft } from '../compiler/homebrew-subclass-types.js';
export const featureProgressions: Record<string, number[]> = { Artificer: [3, 5, 9, 15], Barbarian: [3, 6, 10, 14], Bard: [3, 6, 14], Cleric: [1, 2, 6, 8, 17], Druid: [2, 6, 10, 14], Fighter: [3, 7, 10, 15, 18], Monk: [3, 6, 11, 17], Paladin: [3, 7, 15, 20], Ranger: [3, 7, 11, 15], Rogue: [3, 9, 13, 17], Sorcerer: [1, 6, 14, 18], Warlock: [1, 6, 10, 14], Wizard: [2, 6, 10, 14] };
export const cell = (value: string) => value.replace(/\|/g, '&#124;').replace(/\r?\n/g, '<br>');
export function tableMarkdown(headers: string[], rows: string[][], align: string[] = []) { return [headers.map(cell), headers.map((_, i) => align[i] === 'center' ? ':---:' : align[i] === 'right' ? '---:' : ':---'), ...rows.map(row => headers.map((_, i) => cell(row[i] ?? '')))].map(row => `| ${row.join(' | ')} |`).join('\n'); }
export function grantMarkdown(draft: SubclassDraft, lookup: (id: string) => string) { return tableMarkdown(['Class level', 'Spells', 'Preparation', 'Conditions'], draft.spellGrants.map(g => [String(g.level ?? '—'), g.spellIds.map(lookup).join(', '), g.behavior ? ({ 'prepared': 'Always prepared', 'known': 'Automatically known', 'prepared-free': 'Always prepared; does not count against prepared spells', 'known-free': 'Automatically known; does not count against known spells', 'available': 'Added to the available spell list', 'custom': 'As described' })[g.behavior] : g.alwaysPrepared ? 'Always prepared' : 'As described', g.condition])); }
export function blockMarkdown(block: ContentBlock, draft: SubclassDraft, lookup: (id: string) => string): string {
    switch (block.type) {
        case 'paragraph': return block.text;
        case 'subheading': return `##### ${block.text.replace(/[\r\n]/g, ' ')}`;
        case 'bullets':
        case 'numbered': return block.text.split('\n').map((line, i) => `${block.type === 'bullets' ? '-' : `${i + 1}.`} ${line}`).join('\n');
        case 'table': return tableMarkdown(block.headers, block.rows, block.align);
        case 'spells': {
            const g = draft.spellGrants[block.grantIndex];
            return g ? grantMarkdown({ ...draft, spellGrants: [g] }, lookup) : '';
        }
        case 'reference': return block.pageReference ? `<a href="#entry-${block.targetId}-1" data-page-ref="entry-${block.targetId}-1">${lookup(block.targetId)} — page …</a>` : lookup(block.targetId);
    }
}
export function featureBody(feature: SubclassDraft['features'][number], draft: SubclassDraft, lookup: (id: string) => string) { return [feature.description, ...(feature.blocks ?? []).map(b => blockMarkdown(b, draft, lookup))].filter(Boolean).join('\n\n'); }
export function generatedMarkdown(draft: SubclassDraft, lookup: (id: string) => string) { return [`### ${draft.name}`, draft.description, draft.spellGrants.length ? `#### Spell Grants\n\n${grantMarkdown(draft, lookup)}` : '', ...draft.features.map(f => `#### ${f.name}\n\n*Level ${f.level ?? '—'} ${draft.name} feature*\n\n${featureBody(f, draft, lookup)}`)].filter(Boolean).join('\n\n'); }
export function diagnostics(draft: SubclassDraft, recommended: number[], available?: Set<string>) {
    const errors: string[] = [], warnings: string[] = [];
    if (!draft.name.trim())
        errors.push('Enter a subclass name.');
    if (!draft.parentClassId)
        errors.push('Choose a parent class.');
    if (!draft.author.trim())
        errors.push('Enter an author.');
    const valid = (n: number | null) => n !== null && Number.isInteger(n) && n >= 1 && n <= 20;
    if (!valid(draft.selectionLevel))
        errors.push('Selection level must be between 1 and 20.');
    if (!draft.features.length)
        errors.push('Add at least one feature.');
    draft.features.forEach((f, i) => { if (!f.name.trim())
        errors.push(`Feature ${i + 1} needs a name.`); if (!f.description.trim() && !f.blocks?.length)
        errors.push(`Feature ${i + 1} needs a description.`); if (!valid(f.level))
        errors.push(`Feature ${i + 1} needs a level from 1 to 20.`);
    else if (!recommended.includes(f.level!))
        warnings.push(`${f.name || `Feature ${i + 1}`} uses a nonstandard level.`); for (const b of f.blocks ?? [])
        if (b.type === 'reference' && available && !available.has(b.targetId))
            errors.push('Unresolved content reference.');
        else if (b.type === 'spells' && !draft.spellGrants[b.grantIndex])
            errors.push('Spell table refers to a missing grant.'); });
    for (const level of recommended)
        if (!draft.features.some(f => f.level === level))
            warnings.push(`Recommended level ${level} has no feature.`);
    const grants = new Set<string>();
    for (const g of draft.spellGrants) {
        if (!valid(g.level) || !g.spellIds.length)
            errors.push('Spell grants need a class level and at least one spell.');
        for (const id of g.spellIds) {
            if (available && !available.has(id))
                errors.push('A granted spell is unavailable.');
            const key = `${g.level}:${id}`;
            if (grants.has(key))
                warnings.push('Duplicate spell grant at the same level.');
            grants.add(key);
        }
    }
    for (const markdown of [draft.description, ...draft.features.map(f => featureBody(f, draft, id => id))])
        for (const id of inlineReferenceIds(markdown))
            if (available && !available.has(id))
                errors.push('Unresolved inline content reference.');
    return { errors, warnings };
}
/** Unknown dialect extensions must never pass through a lossy rich text conversion. */
export function protectedMarkdown(markdown: string) { return /<[^>]+>|\{\{|\}\}|\\(?:page|column|[a-z]+)|^\s*\[[^\]]+\]:|!\[|\[\^|~~|^\s*[-*]\s+\[[ xX]\]|^::|^---\s*$|^\s*```/m.test(markdown); }
export function inlineReferenceIds(markdown: string) { return [...markdown.matchAll(/\]\(tomeforge:([a-z0-9]+(?:-[a-z0-9]+)*)\)/g)].map(m => m[1]!); }
