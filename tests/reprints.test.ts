import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesExpectedSource, type ExpectedEntry } from '../compiler/audit.js';
import { type Creature } from '../compiler/model.js';

test('coverage accepts only explicitly selected reprints and preserves original publication expectations', () => {
  const entry: ExpectedEntry = { name: 'Dolphin', kind: 'creature', category: 'wild-shape', status: 'guide-listed', source: { book: 'VGM', page: 208 } };
  const record = { name: 'Dolphin', kind: 'creature', source: { book: 'MotM', page: 97 } } as Creature;
  assert.equal(matchesExpectedSource(record, entry), false);
  const selected = { ...entry, acceptedReprints: [{ book: 'MotM', page: 97, note: 'Updated 2014-engine reprint.' }] };
  assert.equal(matchesExpectedSource(record, selected), true);
  assert.equal(entry.source.book, 'VGM');
  assert.equal(matchesExpectedSource({ ...record, name: 'Dolphin Delighter' }, selected), false);
  assert.equal(matchesExpectedSource({ ...record, source: { book: 'MM-2024' } }, selected), false);
  assert.equal(matchesExpectedSource({ ...record, kind: 'spell' } as unknown as Creature, selected), false);
});
