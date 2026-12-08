import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFArray, PDFDict, PDFName, PDFNumber, PDFString, PDFHexString, StandardFonts, rgb } from 'pdf-lib';
import { ROOT, readJson, sha256 } from './files.js';
import type { Compilation } from './document.js';

export interface SourceBook {
  file: string;
  edition: '2014';
  label?: string;
  aliases?: string[];
  paperColor?: string;
  /** Badge bottom inset in PDF points; source footers vary by book. */
  folioBottom?: number;
  folioAlignment?: 'outer' | 'center';
  pageMap: { printedStart: number; printedEnd: number; pdfStart: number }[];
}
export type Registry = Record<string, SourceBook>;
export interface OfficialRequest { source: string; printedPages: number[]; pdfPages: number[]; file: string; hash: string; paperColor: string; folioBottom: number; folioAlignment: 'outer' | 'center' }
const DEFAULT_PAPER_COLOR = '#EEE5CE';
function paperColor(value: unknown): string {
  if (value === undefined) return DEFAULT_PAPER_COLOR;
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error('paperColor must be a #RRGGBB hex color');
  return value.toUpperCase();
}
function folioBottom(value: unknown): number {
  if (value === undefined) return 24;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 778) throw new Error('folioBottom must be a number from 0 to 778 PDF points');
  return value;
}
function folioAlignment(value: unknown): 'outer' | 'center' {
  if (value === undefined || value === 'outer') return 'outer';
  if (value === 'center') return 'center';
  throw new Error('folioAlignment must be outer or center');
}
export function parsePages(expression: string): number[] {
  const result: number[] = [];
  for (const part of expression.split(',')) {
    const match = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
    if (!match) throw new Error(`invalid printed page range: ${expression}`);
    const start = Number(match[1]), end = Number(match[2] ?? start);
    if (start < 1 || end < start || end - start > 5000) throw new Error(`invalid printed page range: ${part}`);
    for (let p = start; p <= end; p++) result.push(p);
  }
  if (!result.length) throw new Error('empty page range');
  return result;
}
export function mapPrinted(book: SourceBook, printed: number): number {
  const spans = book.pageMap.filter(m => printed >= m.printedStart && printed <= m.printedEnd);
  if (spans.length !== 1) throw new Error(`printed page ${printed} has ${spans.length ? 'ambiguous' : 'no'} PDF mapping`);
  const span = spans[0]!;
  if (![span.printedStart, span.printedEnd, span.pdfStart].every(Number.isInteger) || span.pdfStart < 1) throw new Error('invalid printed-to-PDF mapping');
  return span.pdfStart + printed - span.printedStart;
}
export async function resolveOfficial(compilation: Compilation, registryFile: string, root = ROOT): Promise<{ requests: OfficialRequest[]; documents: Map<string, PDFDocument> }> {
  const nodes = compilation.nodes.filter(n => n.kind === 'official');
  if (!nodes.length) return { requests: [], documents: new Map() };
  let registry: Registry;
  try { registry = await readJson<Registry>(registryFile); }
  catch (e) { throw new Error(`${registryFile}: cannot read source registry; configure your local PDFs before using OfficialPDF (${(e as Error).message})`); }
  const documents = new Map<string, PDFDocument>(), hashes = new Map<string, string>();
  const requests: OfficialRequest[] = [];
  for (const node of nodes) {
    try {
      const book = registry[node.source];
      if (!book) throw new Error('source is not configured');
      if (book.edition !== '2014') throw new Error('edition conflict: expected 2014-engine source');
      const background = paperColor(book.paperColor);
      const badgeBottom = folioBottom(book.folioBottom);
      const badgeAlignment = folioAlignment(book.folioAlignment);
      const file = path.resolve(path.dirname(registryFile), book.file);
      if (!documents.has(file)) {
        const bytes = await readFile(file);
        const pdf = await PDFDocument.load(bytes);
        if (pdf.isEncrypted) throw new Error('encrypted PDFs are unsupported');
        documents.set(file, pdf); hashes.set(file, sha256(bytes));
      }
      const printedPages = parsePages(node.pages), pdfPages = printedPages.map(p => mapPrinted(book, p));
      const pdf = documents.get(file)!;
      if (pdfPages.some(p => p < 1 || p > pdf.getPageCount())) throw new Error(`mapped PDF sheet is out of range (document has ${pdf.getPageCount()} sheets)`);
      requests.push({ source: node.source, printedPages, pdfPages, file, hash: hashes.get(file)!, paperColor: background, folioBottom: badgeBottom, folioAlignment: badgeAlignment });
    } catch (e) { throw new Error(`${node.file}:${node.line}: OfficialPDF ${node.source}: ${(e as Error).message}`); }
  }
  return { requests, documents };
}
export interface PhysicalPage { number: number; kind: 'generated' | 'official' | 'blank'; request?: number; index?: number; wide?: boolean }
export interface Bookmark { title: string; page: number; level: number; destination?: {x:number;y:number} }

export async function assemblePdf(bytes: Uint8Array, pages: PhysicalPage[], requests: OfficialRequest[], documents: Map<string, PDFDocument>, bookmarks: Bookmark[], title = 'Tomeforge Reference'): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes);
  if (pdf.getPageCount() !== pages.length) throw new Error('rendered page count differs from physical page map');
  const replacements = new Map<string, import('pdf-lib').PDFRef>();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const physical of pages.filter(p => p.kind === 'official')) {
    const request = requests[physical.request!]!;
    const source = documents.get(request.file)!, sourceIndex = request.pdfPages[physical.index!]! - 1;
    const oldRef = pdf.getPage(physical.number - 1).ref;
    // copy+embed handles original CropBox/rotation while preserving vector text.
    const copied = (await pdf.copyPages(source, [sourceIndex]))[0]!;
    const rotation = ((copied.getRotation().angle % 360) + 360) % 360;
    const crop = copied.getCropBox();
    const embedded = await pdf.embedPage(copied, { left: crop.x, bottom: crop.y, right: crop.x + crop.width, top: crop.y + crop.height });
    const width = embedded.width, height = embedded.height;
    const rotatedWidth = rotation % 180 ? height : width, rotatedHeight = rotation % 180 ? width : height;
    // Use the entire Letter sheet; any narrow unused strips blend into the
    // source's paper instead of adding a white frame or shrinking for a footer.
    const scale = Math.min(612 / rotatedWidth, 792 / rotatedHeight);
    pdf.removePage(physical.number - 1);
    const page = pdf.insertPage(physical.number - 1, [612, 792]);
    const x = (612 - rotatedWidth * scale) / 2;
    const y = (792 - rotatedHeight * scale) / 2;
    const hex = paperColor(request.paperColor);
    const paper = rgb(...[1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]);
    page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: paper });
    // PDF /Rotate is clockwise; page embedding ignores it, so compensate here.
    const { degrees } = await import('pdf-lib');
    page.drawPage(embedded, { x: x + (rotation === 90 ? 0 : rotation === 180 || rotation === 270 ? rotatedWidth * scale : 0),
      y: y + (rotation === 90 || rotation === 180 ? rotatedHeight * scale : 0),
      width: width * scale, height: height * scale, rotate: degrees(-rotation) });
    const folio = `Tomeforge ${physical.number}`, fontSize = 8;
    const badgeWidth = font.widthOfTextAtSize(folio, fontSize) + 8;
    const badgeX = folioAlignment(request.folioAlignment) === 'center' ? (612 - badgeWidth) / 2 : physical.number % 2 ? 612 - 12 - badgeWidth : 12;
    const badgeBottom = folioBottom(request.folioBottom);
    page.drawRectangle({ x: badgeX, y: badgeBottom, width: badgeWidth, height: 14, color: paper });
    page.drawText(folio, { x: badgeX + 4, y: badgeBottom + 3, font, size: fontSize, color: rgb(0.22, 0.21, 0.17) });
    replacements.set(oldRef.toString(), page.ref);
  }
  // Chromium's internal links to generated pages retain their existing refs;
  // destinations aimed at replaced placeholder pages need the new page ref.
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (const ref of annots.asArray()) {
      const annotation = pdf.context.lookup(ref);
      if (!(annotation instanceof PDFDict)) continue;
      const action = annotation.lookup(PDFName.of('A'));
      const destination = annotation.lookup(PDFName.of('Dest')) ?? (action instanceof PDFDict ? action.lookup(PDFName.of('D')) : undefined);
      if (destination instanceof PDFArray) {
        const replacement = replacements.get(destination.get(0)?.toString());
        if (replacement) destination.set(0, replacement);
      }
    }
  }
  // Build a hierarchical outline using final physical destinations.
  if (bookmarks.length) {
    const root = pdf.context.obj({ Type: PDFName.of('Outlines') });
    const rootRef = pdf.context.register(root);
    type Item = { ref: import('pdf-lib').PDFRef; dict: PDFDict; children: Item[]; level: number };
    const roots: Item[] = [], stack: Item[] = [];
    for (const b of bookmarks) {
      if (b.page < 1 || b.page > pages.length) throw new Error(`bookmark destination out of range: ${b.title}`);
      const dict = pdf.context.obj({ Title: PDFHexString.fromText(b.title), Dest: [pdf.getPage(b.page - 1).ref, PDFName.of('XYZ'), b.destination?.x ?? 54, b.destination?.y ?? 738, null] });
      const item: Item = { ref: pdf.context.register(dict), dict, children: [], level: b.level };
      while (stack.length && stack.at(-1)!.level >= b.level) stack.pop();
      (stack.at(-1)?.children ?? roots).push(item); stack.push(item);
    }
    const link = (items: Item[], parent: import('pdf-lib').PDFRef): number => {
      let count = 0;
      items.forEach((item, i) => {
        item.dict.set(PDFName.of('Parent'), parent);
        if (i) item.dict.set(PDFName.of('Prev'), items[i - 1]!.ref);
        if (i + 1 < items.length) item.dict.set(PDFName.of('Next'), items[i + 1]!.ref);
        const nested = link(item.children, item.ref); count += nested + 1;
        if (item.children.length) {
          item.dict.set(PDFName.of('First'), item.children[0]!.ref); item.dict.set(PDFName.of('Last'), item.children.at(-1)!.ref);
          item.dict.set(PDFName.of('Count'), PDFNumber.of(nested));
        }
      }); return count;
    };
    root.set(PDFName.of('First'), roots[0]!.ref); root.set(PDFName.of('Last'), roots.at(-1)!.ref);
    root.set(PDFName.of('Count'), PDFNumber.of(link(roots, rootRef)));
    pdf.catalog.set(PDFName.of('Outlines'), rootRef); pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  }
  pdf.setTitle(title);
  return pdf.save();
}

export async function loadReferenceAliases(root=ROOT,registryFile='sourcebooks/registry.local.json'):Promise<Record<string,string>> {
  let registry:import('./sourcebooks.js').Registry;
  try{registry=await readJson(path.resolve(root,registryFile));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return {};throw e;}
  return Object.fromEntries(Object.entries(registry).flatMap(([id,book])=>[id,book.label,...(book.aliases??[])].filter((name):name is string=>!!name).map(name=>[name,id])));
}
