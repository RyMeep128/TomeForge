import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { materializeCatalog } from '../compiler/catalog-io.js';

const commands: Record<string, [string, string[]]> = {
  sample: [process.execPath, ['--import', 'tsx', 'scripts/import-sample.ts']],
  srd: [process.execPath, ['--import', 'tsx', 'scripts/import-srd.ts']],
  rules: ['python', ['scripts/import-rules.py']],
  'magic-items': ['python', ['scripts/import-magic-items.py']],
  'magic-item-rules': ['python', ['scripts/import-magic-item-rules.py']],
};
try {
  const [name, ...args] = process.argv.slice(2), command = commands[name ?? ''];
  if (!command) throw new Error('Unknown importer');
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(command[0], [...command[1], ...args], { stdio: 'inherit', shell: false });
    child.on('error', reject); child.on('exit', code => resolve(code ?? 1));
  });
  if (code) process.exitCode = code;
  else {
    const result = await materializeCatalog({ privateRoots: existsSync('private/content') ? ['private/content'] : [] });
    console.log(`Metadata catalog: ${result.report.records} records; ${result.entries.filter(e => e.changed).length} updated`);
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
