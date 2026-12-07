import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { ROOT, jsonFiles, readJson } from './files.js';
import { validateContent, type Content } from './model.js';
import { compileFile, loadBookConfig } from './compile.js';
import { mapPrinted, parsePages, type Registry } from './sourcebooks.js';
import { loadSourceReviews, applySourceReview } from './review.js';

export interface ExpectedEntry {
  kind: string; name: string; category: string; status: string;
  source: { book: string; page?: number; pages?: string };
  acceptedReprints?: { book: string; page: number; note: string }[];
  /** Explicit components for an aggregate expectation such as Combat rules. */
  recordIds?: string[];
}
export function matchesExpectedSource(record: Content, entry: ExpectedEntry): boolean {
  if (entry.recordIds) return entry.recordIds.includes(record.id);
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (record.kind ?? 'spell') === entry.kind && key(record.name) === key(entry.name) &&
    [entry.source, ...(entry.acceptedReprints ?? [])].some(source => record.source.book === source.book ||
      record.source.book === 'SRD 5.1' && source.book === 'PHB-2014') ||
    (record.kind ?? 'spell') === entry.kind && !!record.equivalentSources?.some(s => s.book === entry.source.book && key(s.name) === key(entry.name));
}
export interface Inventory {
  title: string; edition: string; evidence: unknown[]; research: Record<string, string>; entries: ExpectedEntry[];
}
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export async function auditBook(book: string, root = ROOT) {
  const input = book.endsWith('.brew') ? path.resolve(root, book) : path.join(root, 'handbooks', `${book}.brew`);
  const config = await loadBookConfig(input, root);
  const reviews = await loadSourceReviews(root, !!config.privateLibraryRoots?.length);
  const file = path.resolve(root, config.inventory ?? `manifests/${path.basename(input, '.brew')}.json`);
  const inventory = await readJson<Inventory>(file);
  if (inventory.edition !== '2014' || !Array.isArray(inventory.entries) || !inventory.research || !inventory.evidence?.length) throw new Error(`${file}: expected an independently sourced 2014 inventory with research status`);
  const diagnostics: string[] = [], records: Content[] = [], ids = new Set<string>();
  for (const dir of [path.join(root, 'library/imported'), path.join(root, 'library/custom'), ...(config.privateLibraryRoots ?? []).map(p => path.resolve(root, p))]) {
    let files: string[];
    try { files = await jsonFiles(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; throw e; }
    for (const recordFile of files) {
      try {
        const c = validateContent(applySourceReview(validateContent(await readJson(recordFile), recordFile), reviews), recordFile);
        if (ids.has(c.id)) diagnostics.push(`duplicate id ${c.id}: ${recordFile}`);
        ids.add(c.id); records.push(c);
      } catch (e) { diagnostics.push((e as Error).message); }
    }
  }
  let compilation: Awaited<ReturnType<typeof compileFile>> | undefined;
  try { compilation = await compileFile(input, root, config); diagnostics.push(...compilation.warnings); }
  catch (e) { diagnostics.push((e as Error).message); }
  const registryFile = path.resolve(root, config.sourceRegistry ?? 'sourcebooks/registry.local.json');
  let registry: Registry = {};
  try { registry = await readJson<Registry>(registryFile); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') diagnostics.push(`source registry: ${(e as Error).message}`); }
  const pageCounts = new Map<string, number>();
  const used = new Set(compilation?.references.map(r => r.id));
  const supplied = new Map<string, Set<number>>();
  for (const node of compilation?.nodes ?? []) if (node.kind === 'official') {
    try { const set = supplied.get(node.source) ?? new Set<number>(); parsePages(node.pages).forEach(p => set.add(p)); supplied.set(node.source, set); }
    catch (e) { diagnostics.push(`${node.file}:${node.line}: ${(e as Error).message}`); }
  }
  const seenExpected = new Set<string>();
  const coverage = [];
  for (const entry of inventory.entries) {
    if (!entry.name || !entry.kind || !entry.source?.book || !entry.category) { diagnostics.push('invalid expected-content entry: missing name/kind/source/category'); continue; }
    const expectedKey = `${entry.kind}:${key(entry.name)}:${entry.source.book}`;
    if (seenExpected.has(expectedKey)) diagnostics.push(`duplicate expectation ${entry.name} (${entry.source.book})`);
    seenExpected.add(expectedKey);
    const candidates = records.filter(r => matchesExpectedSource(r, entry));
    const expectedPages = entry.source.pages ? parsePages(entry.source.pages) : entry.source.page ? [entry.source.page] : [];
    const source = registry[entry.source.book];
    let availableSourcePages = false;
    if (source && expectedPages.length) {
      try {
        if (source.edition !== '2014') throw new Error('edition conflict');
        const pdfFile = path.resolve(path.dirname(registryFile), source.file);
        if (!pageCounts.has(pdfFile)) pageCounts.set(pdfFile, (await PDFDocument.load(await readFile(pdfFile))).getPageCount());
        availableSourcePages = expectedPages.every(p => { const sheet = mapPrinted(source, p); return sheet >= 1 && sheet <= pageCounts.get(pdfFile)!; });
      } catch (e) { diagnostics.push(`${entry.source.book}: ${(e as Error).message}`); }
    }
    const availableStructured = entry.recordIds ? entry.recordIds.length > 0 && entry.recordIds.every(id => candidates.some(r => r.id === id)) : !!candidates.length;
    coverage.push({ ...entry, structuredSources: [...new Set(candidates.map(r => r.source.book))], availableStructured, availableSourcePages,
      includedStructured: availableStructured && (entry.recordIds ? candidates.every(r => used.has(r.id)) : candidates.some(r => used.has(r.id))),
      includedSourcePages: availableSourcePages && expectedPages.every(p => supplied.get(entry.source.book)?.has(p)),
      missing: !availableStructured,
      unverified: entry.status === 'unverified' || !expectedPages.length || candidates.some(r => r.reviewStatus === 'transcribed' || r.kind === 'magic-item' && r.reviewStatus !== 'reviewed'),
    });
  }
  const review = await readJson<{ excludedCreatureIds: { id: string; reason: string }[] }>(path.join(root, 'data/research/import-review.json'));
  const report = {
    title: inventory.title, edition: inventory.edition, research: inventory.research, evidence: inventory.evidence,
    summary: { expected: coverage.length, availableStructured: coverage.filter(e => e.availableStructured).length,
      availableSourcePages: coverage.filter(e => e.availableSourcePages).length, missing: coverage.filter(e => e.missing).length,
      included: coverage.filter(e => e.includedStructured || e.includedSourcePages).length, unverified: coverage.filter(e => e.unverified).length },
    diagnostics: [...new Set(diagnostics)], sourceReview: review, coverage,
  };
  const escape = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
  const markdown = `# ${report.title}\n\n${report.summary.expected} recorded expectations; ${report.summary.availableStructured} available as structured content; ${report.summary.availableSourcePages} available in local PDFs; ${report.summary.missing} missing; ${report.summary.unverified} unverified.\n\nAvailability and inclusion are separate. These counts do not establish exhaustive coverage.\n\n## Research status\n\n` +
    Object.entries(report.research).map(([k, v]) => `- **${k}:** ${v}`).join('\n') + '\n\n## Expected content\n\n| Name | Type | Source | Available | Included | Review |\n|---|---|---|---|---|---|\n' +
    coverage.map(e => `| ${escape(e.name)} | ${e.kind} | ${e.source.book} ${e.source.pages ?? e.source.page ?? 'page unknown'} | ${e.availableStructured ? 'structured (' + e.structuredSources.map(escape).join(', ') + ')' : e.availableSourcePages ? 'local PDF' : 'MISSING'} | ${e.includedStructured ? 'structured' : e.includedSourcePages ? 'PDF pages' : 'no'} | ${e.unverified ? 'UNVERIFIED' : e.acceptedReprints?.length ? 'accepted reprint; see notes' : 'inventory-listed'} |`).join('\n') +
    '\n\n## Accepted reprints\n\n' + (coverage.flatMap(e => (e.acceptedReprints ?? []).map(r => `- **${escape(e.name)}:** ${r.book} p. ${r.page} — ${r.note}`)).join('\n') || 'No alternate publications configured.') +
    '\n\n## Diagnostics\n\n' + (report.diagnostics.map(d => '- ' + d).join('\n') || 'No component/library validation errors.') +
    '\n\n## Incomplete upstream rows excluded from printing\n\n' + review.excludedCreatureIds.map(r => `- **${r.id}:** ${r.reason}`).join('\n') + '\n';
  const outDir = path.join(root, 'output/audit'); await mkdir(outDir, { recursive: true });
  const name = path.basename(input, '.brew');
  await writeFile(path.join(outDir, `${name}.json`), JSON.stringify(report, null, 2) + '\n');
  await writeFile(path.join(outDir, `${name}.md`), markdown);
  return { report, markdown, incomplete: report.summary.missing > 0 || report.summary.unverified > 0 || report.diagnostics.length > 0, outDir };
}
