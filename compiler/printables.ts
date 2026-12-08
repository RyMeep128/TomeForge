import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BlendMode, PDFDocument } from 'pdf-lib';
import { ROOT } from './files.js';

export const printables = [{
  id: '5e-character-sheet',
  name: '5e Character Sheet',
  description: 'Three-page fillable character, background, and spellcasting sheets on TomeForge parchment.',
  filename: '5e-character-sheet-parchment.pdf',
}] as const;

/** Multiply the paper over the existing artwork so white areas take its color
 * while black rules stay sharp. Loading the document preserves its AcroForm. */
export async function buildPrintable(id: string, root = ROOT): Promise<Uint8Array> {
  if (!printables.some(item => item.id === id)) throw new Error('Unknown printable');
  const [source, paper] = await Promise.all([
    readFile(path.join(root, 'assets/printables/5e-character-sheet-fillable.pdf')),
    readFile(path.join(root, 'vendor/homebrewery/themes/assets/parchmentBackground.jpg')),
  ]);
  const pdf = await PDFDocument.load(source);
  const texture = await pdf.embedJpg(paper);
  for (const page of pdf.getPages()) {
    page.drawImage(texture, { x: 0, y: 0, ...page.getSize(), blendMode: BlendMode.Multiply });
  }
  return pdf.save({ updateFieldAppearances: false });
}
