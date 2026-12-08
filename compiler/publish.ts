import { verifyPdfReferences, referenceAuditText } from './reference-pdf.js';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rename, rm, mkdtemp, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { ROOT, jsonFiles, loadContent, readJson, sha256, verifySources } from './files.js';
import { compileFile, loadBookConfig } from './compile.js';
import { renderHtml } from './render.js';
import { paginateInBrowser, stabilizePagination, type PageMap } from './paginate.js';
import { resolveOfficial, assemblePdf, type OfficialRequest } from './sourcebooks.js';
export { compileFile } from './compile.js';

export interface LayoutReport {
  pages: number;
  spells: { id: string; page: number; rects: number[][] }[];
  magicItems?: { id: string; page: number; rects: number[][] }[];
  rules?: { id: string; page: number; rects: number[][] }[];
  creatures: { id: string; page: number; rects: number[][] }[];
}

export async function validateLayout(page: Page): Promise<LayoutReport> {
  const report = await page.evaluate(() => {
    const problems: string[] = [];
    const spells: LayoutReport['spells'] = [], creatures: LayoutReport['creatures'] = [], magicItems: NonNullable<LayoutReport['magicItems']> = [], rules: NonNullable<LayoutReport['rules']> = [];
    const epsilon = 1.5;
    const pages = Array.from(document.querySelectorAll<HTMLElement>('#pages > .page'));
    for (const [index, sheet] of pages.entries()) {
      if (sheet.dataset.kind === 'official' || sheet.dataset.kind === 'blank') continue;
      for (const container of sheet.querySelectorAll<HTMLElement>('.column-content,.page-header')) {
        if (!container.children.length) continue;
        const box = (container.classList.contains('page-header') ? container : container.parentElement!).getBoundingClientRect();
        const allowed = (r: DOMRect) => r.left >= box.left - epsilon && r.right <= box.right + epsilon && r.top >= box.top - epsilon && r.bottom <= box.bottom + epsilon;
        const label = (el: Element) => {
          const c = el.closest<HTMLElement>('[data-content-id]');
          return c ? `${c.dataset.sourceFile}:${c.dataset.sourceLine}: ${c.dataset.contentId}` : el.tagName;
        };
        const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (!walker.currentNode.textContent?.trim()) continue;
          const range = document.createRange(); range.selectNodeContents(walker.currentNode);
          for (const rect of range.getClientRects()) if (rect.width && rect.height && !allowed(rect)) problems.push(`page ${index + 1}: text overflow at ${label(walker.currentNode.parentElement!)}`);
        }
        for (const el of container.querySelectorAll<HTMLElement>('img,svg,table,[data-content-id]')) {
          for (const rect of el.getClientRects()) if (rect.width && rect.height && !allowed(rect)) problems.push(`page ${index + 1}: element overflow at ${label(el)}`);
        }
      }
      const area = sheet.querySelector('.page-inner')!.getBoundingClientRect();
      const footer = sheet.querySelector('.publication-footer')!.getBoundingClientRect();
      if (sheet.classList.contains('cover-page')) {
        // Artwork intentionally extends behind the folio; live cover text must clear it.
        for (const text of sheet.querySelectorAll('.cover-titles,.cover-edition')) {
          if (text.getBoundingClientRect().bottom > footer.top - epsilon) problems.push(`page ${index + 1}: cover text overlaps footer`);
        }
      } else if (footer.top < area.bottom - epsilon) problems.push(`page ${index + 1}: footer overlaps content area`);
      for (const el of sheet.querySelectorAll<HTMLElement>('[data-content-id]')) {
        const item = { id: el.dataset.contentId!, page: index + 1,
          rects: Array.from(el.getClientRects()).map(r => [r.x - sheet.getBoundingClientRect().x, r.y - sheet.getBoundingClientRect().y, r.width, r.height].map(n => Math.round(n * 1000) / 1000)) };
        (el.dataset.kind === 'creature' ? creatures : el.dataset.kind === 'magic-item' ? magicItems : el.dataset.kind === 'spell' ? spells : rules).push(item);
      }
    }
    for (const img of document.images) if (!img.complete || !img.naturalWidth) problems.push(`missing image: ${img.src}`);
    return { problems: [...new Set(problems)], pages: pages.length, spells, creatures, magicItems, rules };
  });
  if (report.problems.length) throw new Error('Layout validation failed:\n' + report.problems.slice(0, 12).join('\n'));
  return { pages: report.pages, spells: report.spells, creatures: report.creatures, magicItems: report.magicItems, rules: report.rules };
}

const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
async function projectImages(dir: string): Promise<string[]> {
  const files: string[] = [];
  let items;
  try { items = await readdir(dir, { withFileTypes: true }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  for (const item of items) {
    const file = path.join(dir, item.name);
    if (item.isDirectory()) files.push(...await projectImages(file));
    else if (item.isFile() && /\.(png|jpe?g|webp|svg)$/i.test(item.name)) files.push(file);
  }
  return files.sort();
}
interface ExpectedEntry { name: string; kind: string; source: { book: string; page?: number } }
export function insertedIndexEntries(pageMap: PageMap | undefined, requests: OfficialRequest[], entries: ExpectedEntry[]) {
  if (!pageMap) return [];
  const result: { name: string; type: string; page: number }[] = [];
  for (const page of pageMap.pages.filter(p => p.kind === 'official')) {
    const request = requests[page.request!]!, printed = request.printedPages[page.index!]!;
    for (const entry of entries) if (entry.source.book === request.source && entry.source.page === printed) result.push({ name: entry.name, type: entry.kind, page: page.number });
  }
  return result;
}
export async function build(input: string, options: { outDir?: string; root?: string; contentRecords?: import('./model.js').Content[]; imageAssets?:string[]; bookConfig?: Partial<import('./document.js').BookConfig> } = {}) {
  const root = options.root ?? ROOT, outDir = options.outDir ?? path.join(root, 'output/pdf');
  const name = path.basename(input, path.extname(input));
  const sourceHashes = await verifySources(root);
  const config = {...await loadBookConfig(input, root),...options.bookConfig};
  await mkdir(outDir,{recursive:true});
  let compilation: Awaited<ReturnType<typeof compileFile>>;
  try { compilation = await compileFile(input, root, config, options.contentRecords, 'strict'); }
  catch(error) {
    let references:import('./references.js').PageReference[]=[];
    try { references=(await compileFile(input,root,config,options.contentRecords,'report')).pageReferences??[]; } catch { /* Preserve original compiler diagnostic. */ }
    const report={version:1,verified:false,phase:'preflight',message:(error as Error).message,references};
    await writeFile(path.join(outDir,`${name}.reference-audit.json`),JSON.stringify(report,null,2)+'\n');
    await writeFile(path.join(outDir,`${name}.reference-audit.txt`),`REFERENCE INTEGRITY AUDIT\nResult: FAIL (preflight)\n${report.message}\n`);
    throw error;
  }
  const { requests, documents } = await resolveOfficial(compilation, path.resolve(root, config.sourceRegistry ?? 'sourcebooks/registry.local.json'), root);
  const library = await loadContent(root, (config.privateLibraryRoots ?? []).map(p => path.resolve(root, p)));
  for (const record of compilation.contentRecords ?? []) library.set(record.id, record);
  const html = await renderHtml(compilation, outDir, root, requests, config.title);
  let inventory: ExpectedEntry[] = [];
  if (config.inventory) inventory = (await readJson<{ entries: ExpectedEntry[] }>(path.resolve(root, config.inventory))).entries;
  await mkdir(outDir, { recursive: true });
  const assets = new Map(Object.keys(sourceHashes).filter(p => p.startsWith('vendor/')).map(p => ['/' + p, path.join(root, p)]));
  const imageFiles = await projectImages(path.join(root, 'assets'));
  for(const asset of options.imageAssets??[]){
    const file=await realpath(asset),relative=path.relative(await realpath(outDir),file);
    if(relative.startsWith('..')||path.isAbsolute(relative)||!/^cover\.(png|jpg|webp)$/.test(path.basename(file)))throw new Error('Build cover artwork must be a raster image inside the build directory');
    imageFiles.push(file);
  }
  for (const file of imageFiles) assets.set('/' + path.relative(root, file).split(path.sep).join('/'), file);
  const htmlPath = '/' + path.relative(root, path.join(outDir, `${name}.html`)).split(path.sep).join('/');
  const server = createServer((req, res) => {
    void (async () => {
      const url = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      if (url === htmlPath) { res.writeHead(200, { 'Content-Type': mime['.html']! }); res.end(html); return; }
      const file = assets.get(url);
      if (!file) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' }); res.end(await readFile(file));
    })().catch(() => { res.writeHead(400); res.end('Invalid asset request'); });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('failed to bind local preview');
  const origin = `http://127.0.0.1:${address.port}`;
  const tempDir = await mkdtemp(path.join(outDir, '.build-'));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 816, height: 1056 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const networkErrors: string[] = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin && url.protocol !== 'data:') { networkErrors.push(`external request: ${url.href}`); await route.abort(); }
      else await route.continue();
    });
    const page = await context.newPage();
    await page.addInitScript('globalThis.__name = (fn) => fn;');
    page.on('response', response => { if (response.status() >= 400) networkErrors.push(`missing asset: ${response.url()}`); });
    page.on('requestfailed', request => networkErrors.push(`failed request: ${request.url()}`));
    page.on('pageerror', error => networkErrors.push(`page error: ${error.message}`));
    await page.emulateMedia({ media: 'print' });
    await page.goto(origin + htmlPath, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      // HBFM emits lazy images. Hidden source images must be made eager before
      // decoding, otherwise decode() can wait forever before pagination.
      for (const image of document.images) image.loading = 'eager';
      await Promise.all(Array.from(document.images, image => image.decode()));
      for (const font of ['10pt BookInsanityRemake', 'bold 10pt BookInsanityRemake', 'italic 10pt BookInsanityRemake', '19pt MrEavesRemake', '8pt ScalySansRemake']) {
        const loaded = await document.fonts.load(font);
        if (!loaded.length || !document.fonts.check(font)) throw new Error(`missing font: ${font}`);
      }
      await document.fonts.ready;
    });
    if (networkErrors.length) throw new Error(networkErrors.join('\n'));
    const stabilized = await stabilizePagination<PageMap>(previous => page.evaluate(paginateInBrowser, {
      previous, tocDepth: config.tocDepth, names: Object.fromEntries([...library].map(([id,r])=>[id,r.name])), inventoryEntries: insertedIndexEntries(previous, requests, inventory),
    }));
    const pageMap=stabilized.value, passes=stabilized.passes;
    await page.evaluate(() => {
      document.getElementById('flow-source')?.remove();
      if(document.querySelector('#pages contentref,#pages a[href^="tomeforge:"]'))throw new Error('Unresolved authored content reference remains in publication HTML');
      for (const ref of document.querySelectorAll<HTMLElement>('#pages [data-page-ref]')) {
        if (!document.getElementById(ref.dataset.pageRef!) || ref.closest<HTMLAnchorElement>('a')?.getAttribute('href')!=='#'+ref.dataset.pageRef || !/^pages? \d+(?:–\d+)?$/.test(ref.textContent ?? '')) {
          throw new Error(`Unresolved handbook page reference: ${ref.dataset.pageRef}`);
        }
      }
    });
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.waitForLoadState('networkidle');
    if (networkErrors.length) throw new Error(networkErrors.join('\n'));
    const layout = await validateLayout(page);
    const generated = await page.pdf({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
    const pdf = await assemblePdf(generated, pageMap.pages, requests, documents, pageMap.headings.map(h=>({...h,destination:pageMap!.destinations[h.id]?.destination})), config.title ?? `Tomeforge — ${name}`);
    const referenceAudit = await verifyPdfReferences(pdf, pageMap);
    await writeFile(path.join(outDir, `${name}.reference-audit.json`), JSON.stringify(referenceAudit,null,2)+'\n');
    await writeFile(path.join(outDir, `${name}.reference-audit.txt`), referenceAuditText(referenceAudit));
    if(!referenceAudit.verified) await writeFile(path.join(outDir, `${name}.failed.pdf`), pdf);
    if(!referenceAudit.verified) throw new Error(`Final PDF reference integrity failed: ${referenceAudit.issues.length} issue(s); ${referenceAudit.issues.slice(0,3).map(i=>i.category+': '+i.anchorId).join('; ')}. See ${name}.reference-audit.json`);
    const parsed = await PDFDocument.load(pdf);
    if (parsed.getPageCount() !== pageMap.pages.length || parsed.getPages().some(p => Math.abs(p.getWidth() - 612) > 0.1 || Math.abs(p.getHeight() - 792) > 0.1)) throw new Error('final PDF page count/Letter dimensions differ from physical page map');
    await writeFile(path.join(tempDir, `${name}.pdf`), pdf);
    // First-page print preview; the HTML contains every generated page and labels
    // private PDF insertions. Actual assembled PDF pages are verified with Poppler.
    await page.locator('#pages > .page').first().screenshot({ path: path.join(tempDir, `${name}.png`) });
    await writeFile(path.join(tempDir, `${name}.html`), await page.content());
    await writeFile(path.join(tempDir, `${name}.md`), compilation.markdown);
    const moduleFiles = (await readdir(path.join(root, 'compiler'))).filter(p => p.endsWith('.ts')).map(p => path.join(root, 'compiler', p));
    const inputs = [input, ...compilation.includes, ...await jsonFiles(path.join(root, 'library')), ...await jsonFiles(path.join(root, 'data/research')), ...moduleFiles,
      ...['templates/spell.md', 'templates/creature.md', 'templates/print.css', 'templates/attribution.txt', 'guides/shared/styles/introduction.css', 'package-lock.json', 'data/sources.lock.json'].map(p => path.join(root, p))];
    if (config.inventory) inputs.push(path.resolve(root, config.inventory));
    if (requests.length) inputs.push(path.resolve(root, config.sourceRegistry ?? 'sourcebooks/registry.local.json'));
    const configFile = input.replace(/\.brew$/, '.book.json');
    try { await readFile(configFile); inputs.push(configFile); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    for (const dir of config.privateLibraryRoots ?? []) {
      try { inputs.push(...await jsonFiles(path.resolve(root, dir))); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    }
    if (config.privateLibraryRoots?.length) {
      const privateReviews = path.join(root, 'private/reference/source-reviews.json');
      try { await readFile(privateReviews); inputs.push(privateReviews); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    }
    for(const relative of ['data/reference-resolutions.json', config.sourceRegistry??'sourcebooks/registry.local.json', ...(config.privateLibraryRoots?.length?['private/reference/reference-resolutions.json']:[])]) {
      const file=path.resolve(root,relative);try{await readFile(file);inputs.push(file);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    }
    const hashes: Record<string, string> = { ...sourceHashes };
    for (const file of [...inputs, ...imageFiles]) hashes[path.relative(root, file).split(path.sep).join('/')] = sha256(await readFile(file));
    for (const r of requests) hashes[path.relative(root, r.file).split(path.sep).join('/')] = r.hash;
    const manifest = {
      ...(options.contentRecords ? { selectionSnapshotHash: sha256(JSON.stringify(options.contentRecords)) } : {}),
      node: process.version, chromium: browser.version(), edition: '2014', externalNetwork: 'blocked',
      inputHashes: Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b))),
      pdfHash: sha256(pdf),
      expandedMarkdownHash: sha256(compilation.markdown), htmlHash: sha256(await page.content()),
      referenceAudit, pageReferences: compilation.pageReferences, includedDependencies: compilation.includedDependencies,
      references: compilation.references, warnings: compilation.warnings, layout, pageMap, paginationPasses: passes,
      contentReview: [...new Set(compilation.references.map(r => r.id))].map(id => {
        const record = library.get(id)!;
        return { id, source: record.source, sourcePages: record.sourcePages, status: record.reviewStatus ?? 'unverified', evidence: record.reviewEvidence, provenance: record.provenance };
      }),
      official: requests.map(r => ({ source: r.source, printedPages: r.printedPages, pdfPages: r.pdfPages, hash: r.hash, paperColor: r.paperColor, folioBottom: r.folioBottom, folioAlignment: r.folioAlignment })),
    };
    await writeFile(path.join(tempDir, `${name}.manifest.json`), JSON.stringify(manifest, null, 2) + '\n');
    const promoted:string[]=[],backups:string[]=[];
    try {
      for(const suffix of ['png','html','md','manifest.json','pdf']) {
        const target=path.join(outDir,`${name}.${suffix}`);
        try{await rename(target,path.join(tempDir,`previous.${suffix}`));backups.push(suffix);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
        await rename(path.join(tempDir,`${name}.${suffix}`),target);promoted.push(suffix);
      }
    }catch(error){
      for(const suffix of promoted)await rm(path.join(outDir,`${name}.${suffix}`),{force:true});
      for(const suffix of backups)await rename(path.join(tempDir,`previous.${suffix}`),path.join(outDir,`${name}.${suffix}`));
      throw error;
    }
    await rm(path.join(outDir, `${name}.failed.png`), { force: true });
    return { outDir, name, manifest };
  } catch (error) {
    try {
      const page = browser?.contexts()[0]?.pages()[0];
      if (page && await page.locator('#pages > .page').count()) await page.locator('#pages > .page').last().screenshot({ path: path.join(outDir, `${name}.failed.png`) });
    } catch { /* Preserve the original publishing error. */ }
    throw error;
  } finally {
    await browser?.close(); await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(tempDir, { recursive: true, force: true });
  }
}
