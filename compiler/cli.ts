import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { ROOT } from './files.js';
import { build, compileFile } from './publish.js';
import { auditBook } from './audit.js';

const [command, argument, ...extra] = process.argv.slice(2);
try {
  if (!['compile', 'build', 'audit'].includes(command ?? '') || !argument || extra.length) {
    throw new Error('Usage: npm run <compile|build> -- handbooks/druid.brew OR npm run audit -- druid');
  }
  if (command === 'audit') {
    const result = await auditBook(argument);
    console.log(`${result.report.title}: ${result.report.summary.expected} expectations, ${result.report.summary.missing} missing, ${result.report.summary.unverified} unverified.\nReports: ${result.outDir}\nResearch remains incomplete; consult category notes.`);
    process.exitCode = result.incomplete ? 1 : 0;
  } else {
    const input = path.resolve(argument);
    if (path.extname(input) !== '.brew') throw new Error('expected a .brew handbook');
    if (command === 'compile') {
      const compiled = await compileFile(input);
      const outDir = path.join(ROOT, 'output/pdf');
      await mkdir(outDir, { recursive: true });
      const file = path.join(outDir, `${path.basename(input, '.brew')}.md`);
      await writeFile(file, compiled.markdown);
      console.log(`Expanded ${compiled.references.length} content references: ${file}`);
    } else {
      const result = await build(input);
      console.log(`Built ${result.manifest.layout.pages} Letter page(s), ${result.manifest.references.length} content selections: ${path.join(result.outDir, result.name + '.pdf')}`);
      for (const warning of result.manifest.warnings) console.warn(`Coverage note: ${warning}`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
