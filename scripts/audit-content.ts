import { auditContent } from '../compiler/content-audit.js';

try {
  const result = await auditContent(undefined, !process.argv.includes('--public'));
  console.log(JSON.stringify(result.report.summary));
  for (const diagnostic of result.report.diagnostics) console.error(diagnostic);
  process.exitCode = result.incomplete ? 1 : 0;
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
