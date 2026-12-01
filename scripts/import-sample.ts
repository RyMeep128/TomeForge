import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, readJson, verifySources } from '../compiler/files.js';
import { validateSpell, type Spell } from '../compiler/model.js';

interface Fixture {
  pk: string;
  fields: {
    name: string; document: string; level: number; school: string; classes: string[];
    casting_time: string; range_text: string; verbal: boolean; somatic: boolean;
    material: boolean; material_specified: string; duration: string;
    concentration: boolean; ritual: boolean; desc: string; higher_level: string;
  };
}

export const SAMPLE_NAMES = ['Druidcraft', 'Guidance', 'Resistance', 'Shillelagh', 'Healing Word'];
const REVISION = '7d21c969d9290259a04ab678addc6c758f4ffa03';
const corrections: Record<string, { from: string; to: string }[]> = {
  srd_shillelagh: [{ from: 'club or a quarterstaff', to: 'club or quarterstaff' }],
};

export function normalizeSpell(record: Fixture, sampleOnly = true): Spell {
  const f = record.fields;
  if (f.document !== 'srd-2014') throw new Error(`${record.pk}: expected srd-2014, received ${f.document}`);
  if (sampleOnly && !SAMPLE_NAMES.includes(f.name)) throw new Error(`${record.pk}: outside sample allowlist`);
  let description = f.desc;
  const applied: string[] = [];
  for (const correction of corrections[record.pk] ?? []) {
    if (!description.includes(correction.from)) throw new Error(`${record.pk}: expected correction target is absent`);
    description = description.replace(correction.from, correction.to);
    applied.push(`Corrected ${JSON.stringify(correction.from)} to ${JSON.stringify(correction.to)} against SRD 5.1.`);
  }
  const castingTimes: Record<string, string> = {
    action: '1 action', 'bonus-action': '1 bonus action', reaction: '1 reaction',
    '10minutes': '10 minutes', '12hours': '12 hours', '1hour': '1 hour', '1minute': '1 minute', '24hours': '24 hours', '8hours': '8 hours',
  };
  if (!castingTimes[f.casting_time]) throw new Error(`${record.pk}: unsupported sample casting time ${f.casting_time}`);
  return validateSpell({
    id: `${record.pk.replace(/^srd_/, '')}-srd51-2014`,
    name: f.name, edition: '2014', level: f.level,
    school: f.school[0]!.toUpperCase() + f.school.slice(1),
    classes: f.classes.map(c => c.replace(/^srd_/, '')).map(c => c[0]!.toUpperCase() + c.slice(1)),
    castingTime: castingTimes[f.casting_time], range: f.range_text,
    components: { verbal: f.verbal, somatic: f.somatic, material: f.material, description: f.material_specified },
    duration: f.duration === 'instantaneous' ? 'Instantaneous' : f.duration,
    concentration: f.concentration, ritual: f.ritual,
    description, higherLevel: f.higher_level, source: { book: 'SRD 5.1' },
    provenance: {
      provider: 'Open5e', upstreamId: record.pk,
      url: `https://github.com/open5e/open5e-api/blob/${REVISION}/data/v2/wizards-of-the-coast/srd-2014/Spell.json`,
      revision: REVISION, license: 'CC-BY-4.0', corrections: applied,
    },
  }, record.pk);
}

export async function importSample(root = ROOT): Promise<void> {
  await verifySources(root);
  const records = await readJson<Fixture[]>(path.join(root, 'data/open5e/spells.json'));
  const names = records.map(r => r.fields.name);
  if (names.length !== 5 || new Set(names).size !== 5 || SAMPLE_NAMES.some(n => !names.includes(n))) {
    throw new Error('sample fixture must contain exactly the five selected spells');
  }
  // Validate the entire import before writing; never touch manually maintained content.
  const spells = records.map(record => normalizeSpell(record));
  const dest = path.join(root, 'library/imported/open5e/spells');
  await mkdir(dest, { recursive: true });
  for (const spell of spells) await writeFile(path.join(dest, `${spell.id}.json`), JSON.stringify(spell, null, 2) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  importSample().then(() => console.log('Imported five 2014 spells from the verified local snapshot.')).catch(error => {
    console.error(error.message); process.exitCode = 1;
  });
}
