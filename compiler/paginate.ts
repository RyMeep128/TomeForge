import type { PhysicalPage } from './sourcebooks.js';

export interface ReferenceDestination {
  contentId?: string; occurrenceId: string; sectionId?: string; heading: string;
  physicalPageIndex: number; physicalPageNumber: number; displayedPageNumber: string; physicalPageEndNumber?: number;
  anchorId: string;
  /** PDF points, origin bottom-left; physicalPageIndex is zero-based. */
  destination: { x: number; y: number };
}
export interface PublicationLink {
  originContentId?: string; pageIndex: number; anchorId: string; text: string;
  category: 'toc' | 'index' | 'inline' | 'repeated';
  /** PDF points, bottom-left origin. */
  rects: number[][];
  displayedPages: number[]; indexPage?: boolean;
}
export interface PageMap {
  destinations: Record<string, ReferenceDestination>;
  links: PublicationLink[];
  citations: {pageIndex:number;text:string;sourceId:string;rect:number[]}[];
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
  const headingIds = new Map<string, number>();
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
      const sortedPages=[...new Set(row.pages)].sort((a,b)=>a-b);
      if(kind!=='toc'&&sortedPages.length>1) {
        p.classList.add('index-reference-row');
        const name=document.createElement('a');name.href='#'+row.anchor;name.textContent=row.title;p.append(name);
        const numbers=document.createElement('span');numbers.className='index-pages';p.append(numbers);
        const contentId=input.previous?.destinations[row.anchor]?.contentId;
        for(const [i,number] of sortedPages.entries()) {
          const target=Object.values(input.previous?.destinations??{}).find(d=>d.contentId===contentId&&d.physicalPageNumber===number);
          if(!target)throw new Error(`Missing index occurrence ${row.title} on page ${number}`);
          if(i)numbers.append(document.createTextNode(', '));
          const link=document.createElement('a');link.href='#'+target.anchorId;link.dataset.indexPage=String(number);link.textContent=String(number);numbers.append(link);
        }
        place(p);continue;
      }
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
    // Homebrewery derives identical heading IDs for repeated spells. The content
    // occurrence anchors remain authoritative; retain the first heading alias.
    for(const heading of [el,...el.querySelectorAll<HTMLElement>('[id]')].filter(h=>/^H[1-6]$/.test(h.tagName)&&h.id)) {
      const id=heading.id,n=(headingIds.get(id)??0)+1;headingIds.set(id,n);if(n>1)heading.id=`${id}-occurrence-${n}`;
    }
    for (const a of [el, ...el.querySelectorAll<HTMLElement>('[data-page-ref]')].filter(a=>a.hasAttribute('data-page-ref'))) {
      const anchor=a.dataset.pageRef!,start=input.previous?.anchors[anchor],end=input.previous?.destinations[anchor]?.physicalPageEndNumber;
      a.textContent = a.dataset.pageRange==='true'&&start&&end&&end>start?`pages ${start}–${end}`:'page '+(start??'…');
    }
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
    place(el);
  }
  if (pending.length) { for (const h of pending) header(h); pending = []; }
  if (current && !hasContent()) current.remove();
  const result: PageMap = { pages: [], anchors: {}, headings: [], entries: {}, destinations: {}, links: [], citations: [] };
  let currentSectionId: string | undefined;
  for (const [index, sheet] of (Array.from(sheets.children) as HTMLElement[]).entries()) {
    const number = index + 1;
    sheet.dataset.page = String(number); sheet.id = `p${number}`;
    const page: PhysicalPage = { number, kind: sheet.dataset.kind as PhysicalPage['kind'], wide: sheet.dataset.wide === 'true' };
    if (page.kind === 'official') { page.request = Number(sheet.dataset.request); page.index = Number(sheet.dataset.index); }
    result.pages.push(page); result.anchors[sheet.id] = number;
    for (const el of sheet.querySelectorAll<HTMLElement>('[id]')) {
      if (result.destinations[el.id]) throw new Error(`Duplicate destination anchor ${el.id}`);
      result.anchors[el.id] = number;
      const box = el.getBoundingClientRect(), sheetBox = sheet.getBoundingClientRect();
      const owner = el.closest<HTMLElement>('[data-content-id]');
      const headingText = el.matches('h1,h2,h3,h4,h5,h6') ? el.textContent : el.querySelector('h1,h2,h3,h4,h5,h6')?.textContent;
      if(headingNames.has(el.id))currentSectionId=el.id;
      result.destinations[el.id] = { sectionId:currentSectionId, contentId: owner?.dataset.contentId, occurrenceId: owner?.dataset.continuationOf ?? owner?.id ?? el.id,
        heading: headingText?.trim() ?? el.textContent?.trim().slice(0,100) ?? '', anchorId: el.id,
        physicalPageIndex: index, physicalPageNumber: number, displayedPageNumber: String(number),
        destination: { x: Math.round((box.left-sheetBox.left)*0.75*100)/100, y: Math.round((1056-(box.top-sheetBox.top))*0.75*100)/100 } };
      const heading = headingNames.get(el.id); if (heading) result.headings.push({ id: el.id, ...heading, page: number });
    }
    for(const citation of sheet.querySelectorAll<HTMLElement>('[data-external-citation]')) {
      const r=citation.getBoundingClientRect(),b=sheet.getBoundingClientRect();
      result.citations.push({pageIndex:index,text:citation.textContent??'',sourceId:citation.dataset.sourceBook??'',rect:[(r.left-b.left)*.75,(1056-r.bottom+b.top)*.75,(r.right-b.left)*.75,(1056-r.top+b.top)*.75]});
    }
    for (const a of sheet.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
      const sheetBox=sheet.getBoundingClientRect();
      const displayedPages = a.dataset.indexPage?[Number(a.dataset.indexPage)]:a.querySelector('.page-number')?.textContent?.match(/\d+/g)?.map(Number) ?? Array.from(a.querySelectorAll<HTMLElement>('[data-page-ref]')).flatMap(el=>el.textContent?.match(/\d+/g)?.map(Number)??[]);
      if(a.hasAttribute('data-page-ref'))displayedPages.push(...(a.textContent?.match(/\d+/g)?.map(Number)??[]));
      const nav=a.closest('.navigation-row');
      result.links.push({originContentId:a.closest<HTMLElement>('[data-content-id]')?.dataset.contentId,pageIndex:index,anchorId:decodeURIComponent(a.getAttribute('href')!.slice(1)),text:a.textContent??'',
        category:nav?(a.closest('.page')?.querySelector('h1')?.textContent==='Contents'?'toc':'index'):a.closest('.cross-reference')?'repeated':'inline',
        displayedPages, ...(a.dataset.indexPage?{indexPage:true}:{}), rects:Array.from(a.getClientRects()).filter(r=>r.width&&r.height).map(r=>[(r.left-sheetBox.left)*.75,(1056-(r.bottom-sheetBox.top))*.75,(r.right-sheetBox.left)*.75,(1056-(r.top-sheetBox.top))*.75])});
    }
    for (const el of sheet.querySelectorAll<HTMLElement>('[data-content-id]')) {
      const id = el.dataset.contentId!;
      const primary=result.destinations[el.dataset.continuationOf??el.id];
      if(primary)primary.physicalPageEndNumber=number;
      const entry = result.entries[id] ??= { name: input.names[id] ?? id, type: el.dataset.kind ?? (el.classList.contains('creature') ? 'creature' : 'spell'), anchor: el.dataset.continuationOf ?? el.id, pages: [] };
      if (!entry.pages.includes(number)) entry.pages.push(number);
    }
  }
  return result;
}

/** Compare complete measured geometry and link labels, not just page counts. */
export async function stabilizePagination<T>(measure:(previous:T|undefined)=>Promise<T>,limit=8):Promise<{value:T;passes:number}> {
  let previous:T|undefined;
  const seen=new Map<string,number>();
  for(let pass=1;pass<=limit;pass++) {
    const value=await measure(previous),signature=JSON.stringify(value);
    if(previous!==undefined&&signature===JSON.stringify(previous))return {value,passes:pass};
    if(seen.has(signature))throw new Error(`Pagination did not converge: layout cycle between passes ${seen.get(signature)} and ${pass}; inspect reference text widths, contents/index expansion and explicit breaks`);
    seen.set(signature,pass);previous=value;
  }
  throw new Error(`Pagination did not converge after ${limit} navigation passes; inspect reference text widths, contents/index expansion and explicit breaks`);
}
