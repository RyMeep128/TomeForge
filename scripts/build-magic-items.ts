import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { ROOT, readText, readJson } from '../compiler/files.js';
import { build } from '../compiler/publish.js';
import type { BookConfig } from '../compiler/document.js';

const args = process.argv.slice(2);
let group = 'letter', sort = 'name';
for (let i = 0; i < args.length; i++) {
  const flag = args[i], value = args[++i];
  if (flag === '--group' && value && ['letter', 'category', 'rarity', 'source', 'none'].includes(value)) group = value;
  else if (flag === '--sort' && value && ['name', 'rarity'].includes(value)) sort = value;
  else throw new Error('Usage: npm run build:magic-items -- [--group letter|category|rarity|source|none] [--sort name|rarity]');
}
if (group === 'letter' && sort === 'name') {
  const result = await build(path.join(ROOT, 'handbooks/magic-items.brew'));
  console.log(`Built ${path.join(result.outDir, result.name + '.pdf')}`);
} else {
  const label = `${group === 'none' ? 'ungrouped' : 'by-' + group}${sort === 'rarity' && group !== 'rarity' ? '-rarity-order' : ''}`;
  const name = `magic-items-${label}`;
  const dir = path.join(ROOT, 'tmp/magic-item-compositions'); await mkdir(dir, { recursive: true });
  const source = (await readText(path.join(ROOT, 'handbooks/magic-items.brew')))
    .replace('<MagicItemList edition="2014" sortBy="name" groupBy="letter" />', `<MagicItemList edition="2014" sortBy="${sort}"${group === 'none' ? '' : ` groupBy="${group}"`} />`)
    .replace('# Magic Items A-Z', `# Magic Items${group === 'none' ? '' : ' by ' + group[0]!.toUpperCase() + group.slice(1)}`);
  await writeFile(path.join(dir, name + '.brew'), source);
  const config = await readJson<BookConfig>(path.join(ROOT, 'handbooks/magic-items.book.json'));
  await writeFile(path.join(dir, name + '.book.json'), JSON.stringify(config, null, 2));
  const result = await build(path.join(dir, name + '.brew'));
  console.log(`Built ${path.join(result.outDir, result.name + ".pdf")}`);
}
