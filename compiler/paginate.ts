import type { PhysicalPage } from './sourcebooks.js';

export interface PageMap {
  pages: PhysicalPage[];
  anchors: Record<string, number>;
  headings: { id: string; title: string; level: number; page: number }[];
  entries: Record<string, { name: string; type: string; anchor: string; pages: number[] }>;
}
export interface PaginationInput {
  tocDepth?: 1 | 2;
  previous?: PageMap;
  names: Record<string, string>;
  inventoryEntries: { name: string; type: string; page: number }[];
}

/** Runs inside Chromium. Every placement is measured using the final print CSS. */
export function paginateInBrowser(input: PaginationInput): PageMap {
  const source = document.getElementById('flow-source')!;
  const sheets = document.getElementById('pages')!;
  sheets.replaceChildren();
  const eps = 1.5;
  let current: HTMLElement | undefined, columnIndex = 0;
  let pending: HTMLElement[] = [];
  let sectionPending = false;
  function alignSection() {
    if (!sectionPending) return;
    sectionPending = false;
    if (sheets.children.length % 2 === 1) {
      const blank = document.createElement('article');
      blank.className = 'page blank-page'; blank.dataset.kind = 'blank';
      sheets.append(blank);
    }
  }
  let sectionSerial = 0;
  let tableSerial = 0;
  const headingNames = new Map<string, { title: string; level: number }>();
  const reserved = (globalThis as typeof globalThis & { __navigationReserve?: Record<string, number> }).__navigationReserve ??= {};
  function footer(number: number): HTMLElement {
    const el = document.createElement('footer'); el.className = 'publication-footer';
    el.innerHTML = `<div class="folio"><span>TOMEFORGE · 2014 RULES</span><span>${number}</span></div>`;
    return el;
  }
  function makePage(wide = false): HTMLElement {
    alignSection();
    const el = document.createElement('article'); el.className = 'page';
    el.dataset.page = String(sheets.children.length + 1); el.dataset.kind = 'generated'; el.dataset.wide = String(wide);
    el.id = `p${el.dataset.page}`;
    el.innerHTML = '<div class="page-inner"><header class="page-header"></header><div class="columns"><div class="column"><div class="column-content"></div></div><div class="column"><div class="column-content"></div></div></div></div>';
    el.append(footer(Number(el.dataset.page))); sheets.append(el); current = el; columnIndex = 0; return el;
  }
  function page(): HTMLElement { return current ?? makePage(); }
  function cols(): HTMLElement[] { return Array.from(page().querySelectorAll<HTMLElement>('.column')); }
  function target(): HTMLElement { return cols()[columnIndex]!.querySelector<HTMLElement>('.column-content')!; }
  function hasContent(sheet = current): boolean { return !!sheet && !!sheet.querySelector('.page-header')?.childElementCount || !!sheet && Array.from(sheet.querySelectorAll('.column-content')).some(c => c.childElementCount > 0); }
  function columnEmpty(): boolean { return target().childElementCount === 0; }
  function nextColumn() { if (current?.dataset.wide === 'true' || columnIndex === 1) { current = undefined; columnIndex = 0; } else columnIndex = 1; }
  function newPage() { if (current && !hasContent()) current.remove(); current = undefined; columnIndex = 0; }
  function fits(container = target()): boolean {
    const box = container.parentElement!.getBoundingClientRect();
    if (container.getBoundingClientRect().bottom > box.bottom + eps) return false;
    const range = document.createRange();
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent?.trim()) continue;
      range.selectNodeContents(walker.currentNode);
      for (const r of range.getClientRects()) if (r.width && r.height &&
        (r.left < box.left - eps || r.right > box.right + eps || r.top < box.top - eps || r.bottom > box.bottom + eps)) return false;
    }
    for (const child of container.querySelectorAll<HTMLElement>('img,table,svg')) {
      const r = child.getBoundingClientRect();
      if (r.left < box.left - eps || r.right > box.right + eps || r.top < box.top - eps || r.bottom > box.bottom + eps) return false;
    }
    return true;
  }
  function describe(el: HTMLElement): string {
    return `${el.dataset.sourceFile ?? 'document'}:${el.dataset.sourceLine ?? '?'}: ${el.dataset.contentId ?? el.textContent?.slice(0, 75) ?? el.tagName}`;
  }
  function tryPlace(el: HTMLElement): boolean {
    const dest = target(); dest.append(...pending, el);
    if (fits(dest)) { pending = []; return true; }
    el.remove(); for (const h of pending) h.remove(); return false;
  }
  function prepareHeading(el: HTMLElement) {
    if (/^H[12]$/.test(el.tagName) && !el.closest('.spell,.creature,.magic-item,.rules')) {
      const id = el.id = `section-${++sectionSerial}`;
      headingNames.set(id, { title: el.textContent ?? '', level: Number(el.tagName[1]) });
    }
  }
  function unitsFor(el: HTMLElement): HTMLElement[] {
    if (el.matches('ul,ol')) return Array.from(el.children).map((li, i) => {
      const part = el.cloneNode(false) as HTMLElement; part.removeAttribute('id');
      if (el.tagName === 'OL') part.setAttribute('start', String(Number(el.getAttribute('start') ?? 1) + i));
      part.append(li.cloneNode(true)); return part;
    });
    if (el.tagName === 'TABLE') {
      const rows = Array.from(el.querySelectorAll('tbody > tr'));
      const tableId = `table-${++tableSerial}`;
      return rows.map(row => {
        const table = el.cloneNode(false) as HTMLTableElement; table.removeAttribute('id');
        table.dataset.splitTable = tableId;
        const head = el.querySelector('thead'); if (head) table.append(head.cloneNode(true));
        const body = document.createElement('tbody'); body.append(row.cloneNode(true)); table.append(body); return table;
      });
    }
    if (el.matches('.spell,.creature,.magic-item,.rules')) {
      const children = Array.from(el.children) as HTMLElement[];
      return children.flatMap(child => child.matches('ul,ol,table') ? unitsFor(child) : [child.cloneNode(true) as HTMLElement]);
    }
    return [];
  }
  // Row-sized table units are merged inside each fragment. Headers therefore
  // repeat once per continuation page, rather than once for every table row.
  function attachUnits(fragment: HTMLElement, units: HTMLElement[]): () => void {
    const undo: (() => void)[] = [];
    for (const unit of units) {
      const last = fragment.lastElementChild as HTMLElement | null;
      if (unit.tagName === 'TABLE' && unit.dataset.splitTable && last?.dataset.splitTable === unit.dataset.splitTable) {
        const rows = Array.from(unit.querySelector('tbody')!.children);
        last.querySelector('tbody')!.append(...rows);
        undo.push(() => unit.querySelector('tbody')!.append(...rows));
      } else { fragment.append(unit); undo.push(() => unit.remove()); }
    }
    return () => { undo.reverse().forEach(fn => fn()); };
  }
  function place(el: HTMLElement) {
    // First try the current column, then the next empty column/page at normal width.
    if (tryPlace(el)) return;
    if (!columnEmpty()) { nextColumn(); if (tryPlace(el)) return; }
    // A reduced column below a page title is not the full available height.
    if (current && (hasContent(current) || current.querySelector('.page-header')!.childElementCount)) {
      newPage(); if (tryPlace(el)) return;
    }
    if (current && !hasContent()) current.remove();
    current = undefined; makePage(true);
    if (tryPlace(el)) { newPage(); return; }
    const units = unitsFor(el);
    if (!units.length) throw new Error(`Unplaceable content: ${describe(el)}; an indivisible paragraph/layout exceeds a full page`);
    const component = el.matches('.spell,.creature,.magic-item,.rules');
    const title = component ? el.querySelector('h3')?.textContent ?? '' : '';
    let fragment = el.cloneNode(false) as HTMLElement, continuation = 0, placedUnits = 0;
    // Split only at explicit semantic units. Never silently slice text or scale fonts.
    if (!component) fragment = document.createElement('div');
    const begin = () => {
      if (continuation) {
        fragment = component ? el.cloneNode(false) as HTMLElement : document.createElement('div');
        fragment.removeAttribute('id');
        if (component) {
          fragment.id = `${el.id}-continued-${continuation}`;
          fragment.dataset.continuationOf = el.id;
          const h = document.createElement('h3'); h.textContent = title; fragment.append(h);
          const p = document.createElement('p'); p.className = 'continuation-label'; p.textContent = 'continued'; fragment.append(p);
        }
      }
      target().append(...pending, fragment); pending = []; placedUnits = 0;
    };
    begin();
    for (let i = 0; i < units.length; i++) {
      const unit = units[i]!;
      const group = [unit];
      if (/^H[1-6]$/.test(unit.tagName) && i + 1 < units.length) group.push(units[++i]!);
      const undo = attachUnits(fragment, group);
      if (!fits()) {
        undo();
        if (!placedUnits) throw new Error(`Unplaceable content: ${describe(el)}; a paragraph/action/row exceeds a full page`);
        newPage(); makePage(true); continuation++; begin(); attachUnits(fragment, group);
        if (!fits()) throw new Error(`Unplaceable content: ${describe(el)}; a paragraph/action/row exceeds a continuation page`);
      }
      placedUnits++;
    }
    if (!fits()) throw new Error(`Layout overflow after continuation: ${describe(el)}`);
    newPage();
  }
  function header(el: HTMLElement) {
    page().querySelector('.page-header')!.append(el);
    if (page().querySelector('.columns')!.getBoundingClientRect().height < 40) throw new Error(`Unplaceable page heading: ${describe(el)}`);
  }
  function navigation(kind: string) {
    if (pending.length) { for (const h of pending) header(h); pending = []; }
    newPage();
    alignSection();
    const start = sheets.children.length;
    const title = document.createElement('h1'); title.textContent = kind === 'toc' ? 'Contents' : kind === 'spells' ? 'Spell Index' : kind === 'magic-items' ? 'Magic Item Index' : 'Creature Index';
    title.id = `navigation-${kind}`; headingNames.set(title.id, { title: title.textContent, level: 1 }); header(title);
    type Row = { title: string; anchor: string; pages: number[]; level?: number };
    const rows: Row[] = kind === 'toc' ? (input.previous?.headings ?? []).filter(h => h.id !== 'navigation-toc' && h.level <= (input.tocDepth ?? 2)).map(h => ({ title: h.title, anchor: h.id, pages: [h.page], level: h.level })) :
      Object.values(input.previous?.entries ?? {}).filter(e => e.type === (kind === 'spells' ? 'spell' : kind === 'magic-items' ? 'magic-item' : 'creature')).map(e => ({ title: e.name, anchor: e.anchor, pages: e.pages }));
    if (kind !== 'toc') {
      for (const e of input.inventoryEntries.filter(e => e.type === (kind === 'spells' ? 'spell' : kind === 'magic-items' ? 'magic-item' : 'creature'))) {
        const existing = rows.find(r => r.title.toLowerCase() === e.name.toLowerCase());
        if (existing) { if (!existing.pages.includes(e.page)) existing.pages.push(e.page); }
        else rows.push({ title: e.name, anchor: `p${e.page}`, pages: [e.page] });
      }
      rows.sort((a, b) => a.title.localeCompare(b.title, 'en'));
    }
    for (const row of rows) {
      const p = document.createElement('p'); p.className = `navigation-row${row.level === 2 ? ' nested' : ''}`;
      const a = document.createElement('a'); a.href = '#' + row.anchor;
      const label = document.createElement('span'); label.textContent = row.title;
      const number = document.createElement('span'); number.className = 'page-number'; number.textContent = [...new Set(row.pages)].sort((a, b) => a - b).join(', ');
      a.append(label, number); p.append(a); place(p);
    }
    if (!rows.length) { const p = document.createElement('p'); p.textContent = 'Preparing page references…'; place(p); }
    // Balance a single-sheet contents page instead of leaving two or three
    // orphaned entries in its second column. Keep measured flow as a fallback.
    if (kind === 'toc' && sheets.children.length - start === 1 && current?.dataset.wide === 'false') {
      const containers = cols().map(c => c.querySelector<HTMLElement>('.column-content')!);
      const original = containers.map(c => Array.from(c.children));
      const entries = original.flat();
      const midpoint = Math.ceil(entries.length / 2);
      containers[0]!.replaceChildren(...entries.slice(0, midpoint));
      containers[1]!.replaceChildren(...entries.slice(midpoint));
      if (!containers.every(c => fits(c))) containers.forEach((c, i) => c.replaceChildren(...original[i]!));
    }
    if (current && !hasContent()) { current.remove(); current = undefined; }
    const count = sheets.children.length - start;
    reserved[kind] = Math.max(reserved[kind] ?? 1, count);
    while (sheets.children.length - start < reserved[kind]!) { newPage(); makePage(); header(Object.assign(document.createElement('h2'), { textContent: 'Reference notes' })); }
    newPage();
  }
  for (const original of Array.from(source.children) as HTMLElement[]) {
    const el = original.cloneNode(true) as HTMLElement;
    if (el.dataset.break) {
      // Trailing explicit breaks do not create empty sheets.
      if (el.dataset.break === 'section') {
        if (pending.length) throw new Error('SectionBreak must precede the section heading');
        newPage(); sectionPending = true;
      } else if (el.dataset.break === 'page') newPage(); else if (current) nextColumn();
      continue;
    }
    if (el.dataset.navigation) { navigation(el.dataset.navigation); continue; }
    if (el.hasAttribute('data-cover')) {
      if (pending.length) throw new Error('A cover must not follow an unfinished heading');
      newPage();
      const sheet = makePage(true); sheet.classList.add('cover-page');
      target().append(el);
      newPage(); continue;
    }
    if (el.dataset.official !== undefined) {
      const detached: HTMLElement[] = [...pending]; pending = [];
      // A heading directly before an inserted source packet labels that packet,
      // rather than creating a mostly blank generated title sheet.
      if (current && !Array.from(current.querySelectorAll('.column-content')).some(c => c.childElementCount)) {
        detached.unshift(...Array.from(current.querySelector('.page-header')!.children) as HTMLElement[]); current.remove(); current = undefined;
      }
      newPage();
      const printed = el.dataset.printed!.split(',');
      printed.forEach((number, i) => {
        const sheet = makePage(true); sheet.dataset.kind = 'official'; sheet.dataset.request = el.dataset.official; sheet.dataset.index = String(i);
        sheet.classList.add('official-placeholder');
        if (i === 0) for (const h of detached) header(h);
        const p = document.createElement('p'); p.textContent = `${el.dataset.source} — printed page ${number}`; p.className = 'source-placeholder';
        target().append(p); newPage();
      }); continue;
    }
    if (el.dataset.credits) {
      sectionPending = false;
      newPage(); makePage(true); const h = el.querySelector('h1')!; h.id = 'credits-title';
      headingNames.set(h.id, { title: 'Credits', level: 1 });
      place(el); newPage(); continue;
    }
    prepareHeading(el);
    if (el.tagName === 'H1') {
      if (current && Array.from(current.querySelectorAll('.column-content')).some(c => c.childElementCount)) newPage();
      header(el); continue;
    }
    if (el.matches('.eyebrow,.deck,.wide')) {
      if (current && target().childElementCount) newPage(); header(el); continue;
    }
    if (/^H[2-6]$/.test(el.tagName) || el.matches('.section-label')) { pending.push(el); continue; }
    // Cross references are resolved from the previous complete physical page map.
    for (const a of el.querySelectorAll<HTMLElement>('[data-page-ref]')) {
      a.textContent = 'page ' + (input.previous?.anchors[a.dataset.pageRef!] ?? '…');
    }
    place(el);
  }
  if (pending.length) { for (const h of pending) header(h); pending = []; }
  if (current && !hasContent()) current.remove();
  const result: PageMap = { pages: [], anchors: {}, headings: [], entries: {} };
  for (const [index, sheet] of (Array.from(sheets.children) as HTMLElement[]).entries()) {
    const number = index + 1;
    sheet.dataset.page = String(number); sheet.id = `p${number}`;
    const page: PhysicalPage = { number, kind: sheet.dataset.kind as PhysicalPage['kind'], wide: sheet.dataset.wide === 'true' };
    if (page.kind === 'official') { page.request = Number(sheet.dataset.request); page.index = Number(sheet.dataset.index); }
    result.pages.push(page); result.anchors[sheet.id] = number;
    for (const el of sheet.querySelectorAll<HTMLElement>('[id]')) {
      result.anchors[el.id] = number;
      const heading = headingNames.get(el.id); if (heading) result.headings.push({ id: el.id, ...heading, page: number });
    }
    for (const el of sheet.querySelectorAll<HTMLElement>('[data-content-id]')) {
      const id = el.dataset.contentId!;
      const entry = result.entries[id] ??= { name: input.names[id] ?? id, type: el.dataset.kind ?? (el.classList.contains('creature') ? 'creature' : 'spell'), anchor: el.dataset.continuationOf ?? el.id, pages: [] };
      if (!entry.pages.includes(number)) entry.pages.push(number);
    }
  }
  return result;
}
