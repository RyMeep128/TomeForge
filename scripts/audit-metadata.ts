import { loadCatalog, metadataReport } from '../compiler/catalog-io.js';
import { mkdir, writeFile } from 'node:fs/promises';
try {
  const catalog = await loadCatalog({ privateRoots: process.argv.includes('--private') ? ['private/content'] : [] });
  const report = metadataReport(catalog);
  await mkdir('output/audit', { recursive: true });
  await writeFile(`output/audit/metadata${process.argv.includes('--private') ? '-private' : ''}-coverage.json`, JSON.stringify(report, null, 2) + '\n');
  const coverage=report.subclassCoverage;
  const table=coverage.classes.map(c=>`| ${c.className} | ${c.available}/${c.expected} | ${c.linked} | ${c.missingVersions.length} | ${c.classAvailable?'Available':'MISSING'} |`).join('\n');
  const missing=coverage.classes.filter(c=>c.missing.length||c.unlinked.length).map(c=>`## ${c.className}\n\n`+
    c.missing.map(s=>`- Missing text: ${s.name} (${s.sources.map(source=>`${source.book} p.${source.page}`).join('; ')}).`).join('\n')+
    c.unlinked.map(s=>`\n- Metadata needs repair: ${s.name} (${s.id}).`).join('')).join('\n\n');
  await writeFile(`output/audit/subclasses${process.argv.includes('--private')?'-private':''}.md`,
    `# Subclass coverage\n\nScope: ${coverage.scope.join(', ')}. This is not an inventory of every 2014 publication.\n\n${coverage.available} of ${coverage.expected} distinct inventoried subclasses have transcribed records.\n\n| Class | Available / expected | Correctly linked | Missing publication versions | Base class text |\n|---|---|---|---|---|\n${table}\n\n${missing}\n`);
  console.log(JSON.stringify({ records: report.records, complete: report.complete, diagnostics: report.diagnostics.length,
    subclasses: { expected: report.subclassCoverage.expected, available: report.subclassCoverage.available, missing: report.subclassCoverage.expected-report.subclassCoverage.available, unclassified: report.subclassCoverage.unclassified.length },
    unextractedFields: Object.values(report.groups).reduce((n, g) => n + g.unextractedFields, 0),
    awaitingTextReview: Object.values(report.groups).reduce((n, g) => n + g.records - g.reviewed, 0),
    report: `output/audit/metadata${process.argv.includes('--private') ? '-private' : ''}-coverage.json` }, null, 2));
  if (!report.complete) process.exitCode = 1;
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
