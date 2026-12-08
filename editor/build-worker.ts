import { readFile, writeFile } from 'node:fs/promises';
import { build } from '../compiler/publish.js';
import { validateContent } from '../compiler/model.js';
import path from 'node:path';
try {
  const directory = process.argv[2]; if (!directory) throw new Error('Build directory required');
  const snapshot = JSON.parse(await readFile(path.join(directory, 'snapshot.json'), 'utf8'));
  const records = snapshot.records.map((r: unknown) => validateContent(r, 'build snapshot'));
  const result = await build(path.join(directory, 'book.brew'), { root: snapshot.root, outDir: directory, contentRecords: records,
    imageAssets:snapshot.coverFile?[path.join(directory,snapshot.coverFile)]:[] });
  await writeFile(path.join(directory, 'result.json'), JSON.stringify({ referenceAudit: result.manifest.referenceAudit, pages: result.manifest.layout.pages, warnings: result.manifest.warnings }));
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
