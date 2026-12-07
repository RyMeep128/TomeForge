import path from 'node:path';
import { readdir } from 'node:fs/promises';
import { ROOT } from '../compiler/files.js';
import { build } from '../compiler/publish.js';

let failed = false;
for (const file of (await readdir(path.join(ROOT, 'handbooks'))).filter(f => f.endsWith('.brew')).sort()) {
  try {
    const result = await build(path.join(ROOT, 'handbooks', file));
    if (result.manifest.official.length) throw new Error('source-page insertion in generated handbook');
    console.log(`${file}: ${result.manifest.layout.pages} pages, no source-page insertions`);
  } catch (error) {
    failed = true;
    console.error(`${file}: ${(error as Error).message}`);
  }
}
process.exitCode = failed ? 1 : 0;
