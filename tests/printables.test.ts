import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, PDFTextField } from 'pdf-lib';
import { ROOT } from '../compiler/files.js';
import { buildPrintable } from '../compiler/printables.js';

test('parchment printable preserves every page and fillable field through editing', async () => {
  const source = await PDFDocument.load(await readFile(path.join(ROOT, 'assets/printables/5e-character-sheet-fillable.pdf')));
  const result = await PDFDocument.load(await buildPrintable('5e-character-sheet'));
  assert.equal(result.getPageCount(), 3);
  assert.deepEqual(result.getPages().map(p => p.getSize()), source.getPages().map(p => p.getSize()));
  const describe = (pdf: PDFDocument) => pdf.getForm().getFields().map(f => [f.getName(), f.constructor.name, f.acroField.getWidgets().length]);
  assert.deepEqual(describe(result), describe(source));
  const text = result.getForm().getFields().find(f => f instanceof PDFTextField) as PDFTextField;
  text.setText('Parchment test');
  const reopened = await PDFDocument.load(await result.save());
  assert.equal(reopened.getForm().getTextField(text.getName()).getText(), 'Parchment test');
  await assert.rejects(buildPrintable('../missing'), /Unknown printable/);
});
