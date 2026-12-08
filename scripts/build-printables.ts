import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from '../compiler/files.js';
import { buildPrintable, printables } from '../compiler/printables.js';

const directory = path.join(ROOT, 'output/pdf');
await mkdir(directory, { recursive: true });
for (const item of printables) {
  const file = path.join(directory, item.filename);
  await writeFile(file, await buildPrintable(item.id));
  console.log(file);
}
