import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { ROOT, loadContent, readJson } from '../compiler/files.js';
import { isMagicItem } from '../compiler/model.js';
import { compileFile } from '../compiler/compile.js';

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const library = await loadContent(ROOT, ['private/content/magic-items', 'private/content/magic-item-rules'].map(p => path.join(ROOT, p)));
const items = [...library.values()].filter(isMagicItem);
const research = await readJson<{ sources: { code: string; title: string; status: string; access: string; url: string; itemChapters?: { access: string }[] }[]; limitations: string[]; dmgIndex: { url: string; names: string[] } }>(path.join(ROOT, 'data/research/magic-item-sources.json'));
const aliases: Record<string, string> = {
  'apparatusofkwalish': 'Apparatus of the Crab', 'daernsinstantfortress': 'Instant Fortress',
  'hewardshandyhaversack': 'Handy Haversack', 'keoghtomsointment': 'Restorative Ointment',
  'quiverofehlonna': 'Efficient Quiver', 'nolzursmarvelouspigments': 'Marvelous Pigments',
  'stoneofgoodluckluckstone': 'Stone of Good Luck (Luckstone)',
  'ironbandsofbilarro': 'Iron Bands of Binding', 'quaalsfeathertoken': 'Feather Token',
};
function matchDmg(name: string) {
  const normalized = key(name);
  const alias = aliases[normalized];
  const direct = items.find(r => key(r.name) === key(alias ?? name));
  if (direct) return direct;
  const base = name.replace(/\s*\([^)]*\)/g, '').trim();
  const family = ['Ammunition', 'Armor', 'Shield', 'Weapon', 'Wand of the war mage'].find(f => new RegExp(`^${f} \\+[123]$`, 'i').test(base));
  if (family) return items.find(r => key(r.name).startsWith(key(family)) && r.name.includes('+1'));
  if (/^Spell scroll \(/i.test(name)) return items.find(r => r.name === 'Spell Scroll');
  if (/^Potion of (greater|superior|supreme) healing$/i.test(base)) return items.find(r => r.name === 'Potion of Healing');
  if (base !== name && ['Belt of giant strength', 'Potion of giant strength', 'Figurine of wondrous power', 'Horn of valhalla', 'Ioun stone', 'Crystal ball'].some(n => key(n) === key(base))) return items.find(r => key(r.name) === key(base));
  return undefined;
}
const dmg = research.dmgIndex.names.map(name => {
  const match = matchDmg(name);
  return { name, canonicalId: match?.id ?? null, status: match ? 'represented-family-or-alias' : 'missing-text', evidence: research.dmgIndex.url };
});
const guide = await readJson<{ evidence: string; sources: { book: string; items: { name: string; page?: number }[] }[] }>(path.join(ROOT, 'data/research/magic-item-guide-expectations.json'));
const guideGaps = guide.sources.flatMap(s => s.items.map(item => ({ ...item, book: s.book,
  status: items.some(r => key(r.name) === key(item.name)) ? 'candidate-reprint-unverified' : 'missing-text',
  evidence: guide.evidence })));
const entries = items.map(r => ({ kind: 'magic-item', name: r.name, category: 'magic-items', source: r.source, status: r.reviewStatus === 'reviewed' ? 'source-reviewed' : 'unverified' }));
entries.push(...dmg.filter(r => !r.canonicalId).map(r => ({ kind: 'magic-item', name: r.name, category: 'magic-items', source: { book: 'DMG-2014' }, status: 'unverified' })));
entries.push(...guideGaps.map(r => ({ kind: 'magic-item', name: r.name, category: 'magic-items', source: { book: r.book, page: r.page }, status: 'unverified' })));
const inventory = {
  title: 'Magic Item Compendium - 2014 Coverage Inventory', edition: '2014',
  evidence: [{ url: 'https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf', note: 'Pinned SRD data and source-located official PDF headings.' },
    { book: 'XGtE', pages: '136-140', note: 'Supplied PDF item headings and complete section transcribed; editorial verification pending.' },
    { book: 'TCoE', pages: '119-137', note: 'Supplied PDF section including Teeth table continuations; editorial verification pending.' },
    { url: research.dmgIndex.url, note: 'Official names/variants checklist, not item descriptions or a printed-page index.' }],
  research: { baseline: 'SRD 5.1 only; 2014 engine; publications through December 2023.',
    completeness: 'Incomplete outside SRD, Xanathar and Tasha. Publication-level gaps are recorded separately from named-item expectations.',
    transcription: 'Records marked transcribed require editorial verification; source PDF availability never counts as JSON coverage.',
    artifactRules: 'DMG random artifact property tables are missing; the SRD does not contain those tables.' }, entries,
};
await mkdir(path.join(ROOT, 'manifests'), { recursive: true });
await writeFile(path.join(ROOT, 'manifests/magic-items.json'), JSON.stringify(inventory, null, 2) + '\n');
const compilation = await compileFile(path.join(ROOT, 'handbooks/magic-items.brew'));
const used = new Set(compilation.references.map(r => r.id));
const pending = items.filter(r => r.reviewStatus !== 'reviewed');
const sourceGaps = research.sources.filter(s => !['XGtE', 'TCoE'].includes(s.code));
const report = {
  edition: '2014', baseline: 'SRD 5.1', cutoff: '2023-12-31', complete: false,
  summary: { transcribed: items.length, reviewed: items.length - pending.length, included: items.filter(r => used.has(r.id)).length,
    bySource: Object.fromEntries([...new Set(items.map(r => r.source.book))].map(b => [b, items.filter(r => r.source.book === b).length])),
    missingDmgNamesOrVariants: dmg.filter(r => !r.canonicalId).length, additionalGuideExpectations: guideGaps.length, unauditedPublications: sourceGaps.length },
  originalPdfInsertions: compilation.nodes.filter(n => n.kind === 'official').length,
  items: items.map(r => ({ id: r.id, name: r.name, source: r.source, reviewStatus: r.reviewStatus, srd51Status: r.srd51Status, included: used.has(r.id) })),
  dmgCrosswalk: dmg, guideGaps, sourceGaps, editorialReview: pending.map(r => r.id), limitations: research.limitations,
};
const out = path.join(ROOT, 'output/audit'); await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'magic-items-coverage.json'), JSON.stringify(report, null, 2) + '\n');
const markdown = `# Magic Item Coverage\n\n${report.summary.transcribed} transcribed; ${report.summary.reviewed} editorially reviewed; ${report.summary.included} included. No original PDF pages.\n\n` +
  `**Incomplete collection.** ${report.summary.missingDmgNamesOrVariants} DMG names/variants lack text; ${sourceGaps.length} publications remain unaudited. Named gaps are not an exhaustive missing-item count.\n\n` +
  `## Included sources\n\n${Object.entries(report.summary.bySource).map(([b,n]) => `- ${b}: ${n}`).join('\n')}\n\n` +
  `## Missing DMG text\n\n${dmg.filter(r => !r.canonicalId).map(r => `- ${r.name}`).join('\n')}\n\n` +
  `## Other named expectations from the guide\n\nThese names/page claims are unverified; they do not establish complete source inventories.\n\n${guideGaps.map(r => `- **${r.name}** (${r.book}${r.page ? ' p. ' + r.page : ''}): ${r.status}`).join('\n')}\n\n` +
  `## Publication research queue\n\n${sourceGaps.map(s => `- **${s.title}:** ${s.access}${s.itemChapters?.length ? '; item chapters: ' + s.itemChapters.map(c => c.access).join(', ') : ''}`).join('\n')}\n\n` +
  `## Editorial verification\n\n${pending.length} item records await full source comparison. Generated JSON remains marked transcribed. Raw OCR uncertainty must be resolved before promoting a record to reviewed.\n\n` +
  `## Limitations\n\n${research.limitations.map(l => '- ' + l).join('\n')}\n- Artifact random property tables require an additional source.\n`;
await writeFile(path.join(out, 'magic-items-coverage.md'), markdown);
const dataOut = path.join(ROOT, 'output/data'); await mkdir(dataOut, { recursive: true });
await writeFile(path.join(dataOut, 'magic-items.json'), JSON.stringify({ schemaVersion: 1, edition: '2014', baseline: 'SRD 5.1', complete: false,
  items: [...items].sort((a, b) => a.name.localeCompare(b.name)),
  rules: [...library.values()].filter(r => r.kind === 'rules' && ['SRD 5.1', 'XGtE'].includes(r.source.book) && r.id.includes('2014') &&
    ['using-magic-items', 'sentient-magic-items', 'buying-magic-items', 'crafting-magic-items', 'scribing-spell-scrolls', 'selling-magic-items'].some(prefix => r.id.startsWith(prefix)))
    .sort((a, b) => a.name.localeCompare(b.name)),
  coverage: report.summary, limitations: report.limitations }, null, 2) + '\n');
console.log(JSON.stringify(report.summary, null, 2));
