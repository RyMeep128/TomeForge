import { materializeCatalog } from '../compiler/catalog-io.js';
try {
  const args = process.argv.slice(2);
  if (args.some(a => !['--dry-run', '--private'].includes(a))) throw new Error('Usage: npm run metadata:migrate -- [--dry-run] [--private]');
  const result = await materializeCatalog({ dryRun: args.includes('--dry-run'), privateRoots: args.includes('--private') ? ['private/content'] : [] });
  console.log(JSON.stringify({ records: result.report.records, changed: result.entries.filter(e => e.changed).length, complete: result.report.complete, dryRun: args.includes('--dry-run') }));
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
