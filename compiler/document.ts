export interface Location { file: string; line: number }
export interface Attributes { [name: string]: string }
export type SourceToken = ({ kind: 'text'; text: string } | { kind: 'component'; name: string; attrs: Attributes } |
  { kind: 'break'; break: 'page' | 'column'; raw?: string }) & Location;
export type DocumentNode = ({ kind: 'markdown'; markdown: string } |
  { kind: 'official'; source: string; pages: string } |
  { kind: 'sectionBreak' } | { kind: 'toc' } | { kind: 'index'; type: 'spells' | 'creatures' | 'magic-items' } |
  { kind: 'break'; break: 'page' | 'column'; raw?: string }) & Location;
export interface Reference extends Location { id: string; type?: import('./model.js').Content['kind']; anchor?: string; repeated?: boolean }
export interface Compilation {
  markdown: string;
  references: Reference[];
  nodes: DocumentNode[];
  includes: string[];
  warnings: string[];
  pageReferences?: import('./references.js').PageReference[];
  includedDependencies?: string[];
  /** Records actually rendered, including catalog-only entries. */
  contentRecords?: import('./model.js').Content[];
}
export interface BookConfig {
  referencePolicy?: import('./references.js').ReferencePolicy;
  referenceDependencyLimit?: number;
  referenceResolutions?: import('./references.js').ReferenceDecisions;

  /** Ordered publication codes/names used to resolve explicit equivalent versions. */
  sourcePriority?: string[];
  title?: string;
  tocDepth?: 1 | 2;
  includeRoots?: string[];
  privateLibraryRoots?: string[];
  sourceRegistry?: string;
  inventory?: string;
  /** @deprecated Source page insertions are always rejected. */
  allowOriginalPDF?: boolean;
}

/** Only native break lines outside literal code are interpreted as directives. */
export function scanSource(source: string, file: string): SourceToken[] {
  const tokens: SourceToken[] = [];
  let i = 0, start = 0;
  const lineAt = (offset: number) => source.slice(0, offset).split('\n').length;
  const fail = (offset: number, message: string): never => { throw new Error(`${file}:${lineAt(offset)}: ${message}`); };
  const flush = () => { if (i > start) tokens.push({ kind: 'text', text: source.slice(start, i), file, line: lineAt(start) }); };
  while (i < source.length) {
    const rest = source.slice(i);
    if (i === 0 || source[i - 1] === '\n') {
      const fence = /^( {0,3})(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(rest);
      if (fence) {
        const marker = fence[2]!;
        const end = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}[^\\S\\n]*(?:\\n|$)`, 'm').exec(rest.slice(fence[0].length));
        i += end ? fence[0].length + end.index + end[0].length : rest.length; continue;
      }
      const indented = /^(?: {4}|\t)[^\n]*(?:\n|$)/.exec(rest);
      if (indented) { i += indented[0].length; continue; }
      const br = /^\\(page(?:break)?|column(?:break)?)[ \t]*(?:\r?\n|$)/.exec(rest);
      if (br) {
        flush(); tokens.push({ kind: 'break', break: br[1]!.startsWith('page') ? 'page' : 'column', raw: br[0], file, line: lineAt(i) });
        i += br[0].length; start = i; continue;
      }
    }
    if (rest.startsWith('<!--')) { const end = source.indexOf('-->', i + 4); i = end < 0 ? source.length : end + 3; continue; }
    if (source[i] === '\\' && i + 1 < source.length) { i += 2; continue; }
    if (source[i] === '`') {
      const run = /^`+/.exec(rest)![0];
      const end = new RegExp(`(?<!\x60)${run}(?!\x60)`).exec(rest.slice(run.length));
      i += end ? run.length + end.index + run.length : run.length; continue;
    }
    const component = /^<\/?([A-Z][A-Za-z]*)\b/.exec(rest);
    if (!component) { i++; continue; }
    let end = i + component[0].length, quote = '';
    while (end < source.length) {
      const c = source[end]!;
      if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      end++;
    }
    if (end === source.length) fail(i, 'unterminated component');
    const tag = source.slice(i, end + 1);
    if (!tag.endsWith('/>') || tag.startsWith('</')) fail(i, 'expected a self-closing component');
    const attrs: Attributes = {};
    let input = tag.slice(component[0].length, -2);
    while (input.trim()) {
      const attr = /^\s+([A-Za-z][A-Za-z0-9]*)\s*=\s*(["'])([\s\S]*?)\2/.exec(input);
      if (!attr) fail(i, 'expected quoted component attributes');
      if (attr![1]! in attrs) fail(i, `duplicate attribute ${attr![1]}`);
      attrs[attr![1]!] = attr![3]!; input = input.slice(attr![0].length);
    }
    flush(); tokens.push({ kind: 'component', name: component[1]!, attrs, file, line: lineAt(i) });
    i = end + 1; start = i;
  }
  flush(); return tokens;
}
