import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, mkdtemp, mkdir, cp, writeFile, rm } from 'node:fs/promises';
import { compile, renderSpell } from '../compiler/compile.js';
import { ROOT, indexSpells, loadLibrary, readJson, readText, sha256, verifySources } from '../compiler/files.js';
import { normalizeSpell, importSample, SAMPLE_NAMES } from '../scripts/import-sample.js';
import { hbfm } from 'marked-hbfm';

const library = await loadLibrary();
const template = await readText(path.join(ROOT, 'templates/spell.md'));
const guidance = library.get('guidance-srd51-2014')!;

test('pinned sources and normalized records match the raw five-spell fixture', async () => {
  await verifySources();
  const raw = await readJson<Parameters<typeof normalizeSpell>[0][]>(path.join(ROOT, 'data/open5e/spells.json'));
  assert.equal(raw.length, 5);
  assert.deepEqual(new Set(raw.map(r => r.fields.name)), new Set(SAMPLE_NAMES));
  for (const record of raw) {
    const normalized = normalizeSpell(record);
    const actual = library.get(normalized.id)!;
    const { kind: _kind, availability: _availability, reviewStatus: _status, reviewEvidence, sourcePages: _pages, ...legacyShape } = actual;
    assert.equal(actual.reviewStatus, 'reviewed');
    assert(reviewEvidence?.source.pages.includes(actual.source.page!));
    legacyShape.source = { book: legacyShape.source.book };
    assert.deepEqual({ ...normalized, classes: actual.classes }, legacyShape);
    const reviewedDescription = record.pk === 'srd_shillelagh'
      ? record.fields.desc.replace('club or a quarterstaff', 'club or quarterstaff') : record.fields.desc;
    assert.equal(normalized.description, reviewedDescription);
    assert.equal(normalized.provenance.corrections.length, record.pk === 'srd_shillelagh' ? 1 : 0);
    assert.equal(normalized.higherLevel, record.fields.higher_level);
    assert.equal(normalized.source.page, undefined);
  }
});

test('patched parser expression dependency preserves Homebrewery variable arithmetic', () => {
  assert.equal(hbfm.render('[tomeforgeArithmeticTest]: 4\n\nResult: $[tomeforgeArithmeticTest+2]'), '<p>Result: 6</p>\n');
});

test('metadata formatting preserves concentration, materials, casting time, and higher levels', () => {
  const resistance = renderSpell(library.get('resistance-srd51-2014')!, template);
  assert.match(resistance, /V, S, M \(A miniature cloak\.\)/);
  assert.match(resistance, /Concentration, up to 1 minute/);
  const healing = renderSpell(library.get('healing-word-srd51-2014')!, template);
  assert.match(healing, /1 bonus action/);
  assert.match(healing, /\*\*At Higher Levels\.\*\*/);
  assert.match(healing, /increases by 1d4 for each slot level above 1st/);
  assert.match(renderSpell({ ...guidance, ritual: true }, template), /\(ritual\)/);
});

test('expands exact reusable references, including multiline markup, with source locations', () => {
  const result = compile('# Title\n<Spell\n id="guidance-srd51-2014"\n />\n\n<Spell id=\'guidance-srd51-2014\' />', 'sample.brew', library, template);
  assert.equal(result.references.length, 2);
  assert.deepEqual(result.references.map(r => r.line), [2, 6]);
  assert.equal((result.markdown.match(/### Guidance/g) ?? []).length, 2);
  assert.match(result.markdown, /data-source-file="sample.brew" data-source-line="2"/);
});

test('preserves ordinary Markdown, Homebrewery directives, HTML, and literal code examples', () => {
  const input = '# Heading\n\n{{note\nText\n}}\n\\page\n\\column\n<div>Hi</div>\n' +
    '`<Spell id="missing" />`\n````md\n<Spell id="missing" />\n```\n````\n' +
    '~~~md\n<Creature id="missing" />\n~~~\n    <Spell id="missing" />\n' +
    '<!-- <Spell id="missing" /> -->\n\\<Spell id="missing" />\n';
  const result = compile(input, 'literal.brew', library, template);
  assert.equal(result.markdown, input);
  assert.equal(result.references.length, 0);
});

test('reports unresolved, malformed, unsupported, and unterminated components with lines', () => {
  for (const [markup, expected] of [
    ['<Spell id="missing" />', /bad.brew:2: unresolved spell missing/],
    ['<Spell id="guidance-srd51-2014" level="0" />', /bad.brew:2: unexpected Spell attribute/],
    ['<Spell id="x">', /bad.brew:2: expected a self-closing/],
    ['<Spell id="x"', /bad.brew:2: unterminated component/],
    ['<Include file="guide.md" />', /bad.brew:2: Include requires file compilation/],
  ] as const) assert.throws(() => compile('# Title\n' + markup, 'bad.brew', library, template), expected);
});

test('rejects duplicate IDs, invalid metadata, and edition conflicts', () => {
  assert.throws(() => indexSpells([{ spell: guidance, file: 'a.json' }, { spell: guidance, file: 'b.json' }]), /duplicate id.*a.json/);
  assert.throws(() => indexSpells([{ spell: { ...guidance, edition: '2024' }, file: 'wrong.json' }]), /edition conflict/);
  assert.throws(() => indexSpells([{ spell: { ...guidance, level: 10 }, file: 'wrong.json' }]), /level must be/);
  assert.throws(() => indexSpells([{ spell: { ...guidance, provenance: null }, file: 'wrong.json' }]), /missing provenance/);
});

test('import is deterministic, detects tampering, and never overwrites custom content', async () => {
  await mkdir(path.join(ROOT, 'tmp'), { recursive: true });
  const root = await mkdtemp(path.join(ROOT, 'tmp', 'import-test-'));
  try {
    await cp(path.join(ROOT, 'data/open5e'), path.join(root, 'data/open5e'), { recursive: true });
    const original = await readJson<{ files: Record<string, string> }>(path.join(ROOT, 'data/sources.lock.json'));
    const files = Object.fromEntries(Object.entries(original.files).filter(([p]) => p.startsWith('data/')));
    await writeFile(path.join(root, 'data/sources.lock.json'), JSON.stringify({ files }));
    await mkdir(path.join(root, 'library/custom'), { recursive: true });
    const custom = path.join(root, 'library/custom/personal-notes.md');
    await writeFile(custom, 'Keep my notes.');
    await importSample(root);
    const record = path.join(root, 'library/imported/open5e/spells/guidance-srd51-2014.json');
    const before = sha256(await readFile(record));
    await importSample(root);
    assert.equal(sha256(await readFile(record)), before);
    assert.equal(await readText(custom), 'Keep my notes.');
    await writeFile(path.join(root, 'data/open5e/spells.json'), '[]');
    await assert.rejects(importSample(root), /checksum mismatch/);
    assert.equal(sha256(await readFile(record)), before);
  } finally { await rm(root, { recursive: true, force: true }); }
});
