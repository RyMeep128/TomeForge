import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { ROOT, loadContent, readJson } from './files.js';
import type { Content } from './model.js';

export interface ContentExpectation {
  name: string;
  kind: NonNullable<Content['kind']>;
  source: { book: string; page: number };
  recordId?: string;
  extraction: string;
}
export function assessContent(entries: ContentExpectation[], library: Map<string, Content>) {
  return entries.map(entry => {
    const record = entry.recordId ? library.get(entry.recordId) : undefined;
    const available = !!record && (record.kind ?? 'spell') === entry.kind;
    return { ...entry, available, reviewed: available && record.reviewStatus === 'reviewed',
      issue: !record ? 'missing reusable record' : !available ? 'content kind mismatch' :
        record.reviewStatus !== 'reviewed' ? 'source-image verification pending' : undefined };
  });
}

export async function auditContent(root = ROOT, includePrivate = true) {
  const file = path.join(root, includePrivate ? 'private/reference/core-content-inventory.json' : 'data/research/srd-content-inventory.json');
  const inventory = await readJson<{ title: string; entries: ContentExpectation[] }>(file);
  const library = await loadContent(root, includePrivate ? [path.join(root, 'private/content')] : []);
  const coverage = assessContent(inventory.entries, library);
  const counts = (book: string, kind: string) => new Set(coverage.filter(e => e.source.book === book && e.kind === kind).map(e => e.name.toLowerCase())).size;
  // Independent known core inventories prevent an empty/truncated extraction
  // report from declaring itself complete merely because all its rows resolved.
  const diagnostics: string[] = [];
  for (const [book, kind, expected] of [['SRD 5.1', 'spell', 319], ['SRD 5.1', 'class', 12], ['SRD 5.1', 'race', 9],
    ['SRD 5.1', 'creature', 322], ['SRD 5.1', 'magic-item', 240],
    ...(includePrivate ? [['PHB-2014', 'spell', 361], ['PHB-2014', 'class', 12], ['PHB-2014', 'race', 9], ['PHB-2014', 'subclass', 40], ['PHB-2014', 'background', 13], ['PHB-2014', 'feat', 42]] : [])] as [string, string, number][]) {
    if (counts(book, kind) !== expected) diagnostics.push(`${book} ${kind}: expected ${expected}, inventoried ${counts(book, kind)}`);
  }
  const summary = { expected: coverage.length, available: coverage.filter(e => e.available).length,
    missing: coverage.filter(e => !e.available).length, pendingReview: coverage.filter(e => !e.reviewed).length };
  const incomplete = summary.missing > 0 || summary.pendingReview > 0 || diagnostics.length > 0;
  const report = { title: inventory.title, summary, complete: !incomplete, diagnostics, coverage };
  const outDir = path.join(root, 'output/audit');
  await mkdir(outDir, { recursive: true });
  const name = includePrivate ? 'core-content' : 'srd-content';
  await writeFile(path.join(outDir, name + '.json'), JSON.stringify(report, null, 2) + '\n');
  const escape = (s: string) => s.replaceAll('|', '\\|');
  await writeFile(path.join(outDir, name + '.md'), `# ${inventory.title}\n\n${summary.expected} expectations; ${summary.available} available; ${summary.missing} missing; ${summary.pendingReview} awaiting source-image verification.\n\nComplete: ${!incomplete}. PDF availability does not count as reusable content.\n\n` +
    diagnostics.map(d => '- ' + d).join('\n') + '\n\n| Content | Kind | Source | Record | Review |\n|---|---|---|---|---|\n' +
    coverage.map(e => `| ${escape(e.name)} | ${e.kind} | ${e.source.book} p.${e.source.page} | ${e.available ? e.recordId : 'MISSING'} | ${e.issue ?? 'reviewed'} |`).join('\n') + '\n');
  return { report, incomplete, outDir };
}
