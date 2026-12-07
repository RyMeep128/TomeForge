import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, realpath, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { hbfm } from 'marked-hbfm';
import { pathToFileURL } from 'node:url';
import { ROOT, readJson, readText } from '../compiler/files.js';
import { loadCatalog, toLegacyContent } from '../compiler/catalog-io.js';
import { expandTokens, htmlEscape } from '../compiler/compile.js';
import { scanSource } from '../compiler/document.js';
import type { Relations } from '../compiler/filters.js';
import { ProjectStore, newProject, validateProject, resolveProject, writeComposition, summarize } from './project.js';
import { introductions, type BookProject, type BuildJob } from './types.js';
import { subclassDefinition } from '../compiler/class-metadata.js';

export async function startGui(options: { root?: string; port?: number; projectDirectory?: string; appDirectory?: string } = {}) {
  const root = options.root ?? ROOT, token = randomBytes(32).toString('hex');
  const store = new ProjectStore(options.projectDirectory ?? path.join(root, 'private/gui/projects'));
  const appDirectory = options.appDirectory ?? path.join(root, 'output/gui-app');
  const privateAvailable = existsSync(path.join(root, 'private/content'));
  let publicCatalog = await loadCatalog({ root }), privateCatalog = privateAvailable ? await loadCatalog({ root, privateRoots: ['private/content'] }) : publicCatalog;
  // A restarted server conservatively marks earlier previews out of date.
  let catalogVersion = Date.now();
  const relations = await readJson<Relations>(path.join(root, 'data/research/druid-relations.json'));
  const template = await readText(path.join(root, 'templates/spell.md'));
  const catalogFor = (includePrivate: boolean) => includePrivate ? privateCatalog : publicCatalog;
  const jobs = new Map<string, BuildJob>(), queue: { job: BuildJob; project: BookProject }[] = [];
  const jobIndex = path.join(path.dirname(store.directory), 'jobs.json');
  try {
    for (const job of await readJson<BuildJob[]>(jobIndex)) {
      if (!/^[a-z0-9-]+$/.test(job.id) || !/^[a-z0-9-]+$/.test(job.projectId)) continue;
      if (['building','queued'].includes(job.state)) { job.state = 'failed'; job.error = 'This build was interrupted. Generate a new preview.'; }
      jobs.set(job.id, job);
    }
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  let jobSave = Promise.resolve();
  function persistJobs() {
    const text = JSON.stringify([...jobs.values()], null, 2);
    jobSave = jobSave.catch(() => undefined).then(async () => { await mkdir(path.dirname(jobIndex), { recursive: true }); await writeFile(jobIndex+'.stage', text); await rename(jobIndex+'.stage',jobIndex); });
    return jobSave;
  }
  let busy = false, closing = false, child: ReturnType<typeof spawn> | undefined;
  async function nextJob() {
    if (closing || busy || !queue.length) return; busy = true;
    const { job, project } = queue.shift()!; job.state = 'building';
    const directory = path.join(root, 'output/gui', project.id, job.id);
    try {
      await persistJobs();
      const resolved = resolveProject(project, catalogFor(project.settings.includePrivate), relations);
      await writeComposition(project, resolved, directory, root);
      await writeFile(path.join(directory, 'project.json'), JSON.stringify(project));
      await writeFile(path.join(directory, 'snapshot.json'), JSON.stringify({ root, records: resolved.selected }));
      let stderr = '';
      const code = await new Promise<number>((resolve, reject) => {
        child = spawn(process.execPath, ['--import', 'tsx', path.join(ROOT, 'editor/build-worker.ts'), directory], { cwd: root, stdio: ['ignore','ignore','pipe'], windowsHide: true });
        child.stderr!.on('data', data => { stderr = (stderr + data.toString()).slice(-16000); });
        child.on('error', reject); child.on('exit', code => resolve(code ?? 1));
      });
      if (code) throw new Error(stderr.trim() || 'The publishing worker failed');
      const result = await readJson<{ pages: number; warnings: string[] }>(path.join(directory, 'result.json'));
      job.pages = result.pages; job.warnings = [...resolved.resolution.warnings, ...result.warnings]; job.state = 'succeeded';
    } catch (e) { job.state = 'failed'; job.error = (e as Error).message; }
    finally { try { await persistJobs(); } catch(e) { job.state='failed';job.error=`Unable to save build status: ${(e as Error).message}`; } child = undefined; busy = false; void nextJob(); }
  }
  function json(res: ServerResponse, value: unknown, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
  async function body(req: IncomingMessage): Promise<any> {
    let text = ''; for await (const chunk of req) { text += chunk.toString(); if (Buffer.byteLength(text) > 2_000_000) throw new Error('Request too large'); }
    return text ? JSON.parse(text) : {};
  }
  const mime: Record<string,string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2' };
  async function sendFile(res: ServerResponse, file: string) {
    if (path.extname(file) === '.svg') res.setHeader('Content-Security-Policy', "script-src 'none'; object-src 'none'; base-uri 'none'");
    const bytes = await readFile(file); res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(bytes);
  }
  const server = createServer((req, res) => { void (async () => {
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('Server not ready');
    const host = req.headers.host;
    if (host !== `127.0.0.1:${address.port}` && host !== `localhost:${address.port}`) return json(res, { error: 'Invalid host' }, 403);
    const origin = `http://${host}`, url = new URL(req.url ?? '/', origin), pathname = decodeURIComponent(url.pathname);
    const cookieName = `tomeforge_${address.port}`;
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Referrer-Policy', 'no-referrer');
    if (pathname === '/' && req.method === 'GET') {
      res.setHeader('Set-Cookie', `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`);
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'");
      return sendFile(res, path.join(ROOT, 'editor/index.html'));
    }
    if (pathname.startsWith('/app/') && req.method === 'GET') {
      const name = pathname.slice(5); if (!['app.js','types.js','style.css'].includes(name)) return json(res, { error: 'Not found' }, 404);
      return sendFile(res, path.join(name === 'style.css' ? path.join(ROOT, 'editor') : appDirectory, name));
    }
    if (!req.headers.cookie?.split(';').some(c => c.trim() === `${cookieName}=${token}`)) return json(res, { error: 'Open the local TomeForge home page first' }, 403);
    if (!['GET','HEAD'].includes(req.method ?? '') && req.headers.origin !== origin) return json(res, { error: 'Invalid request origin' }, 403);
    if (pathname === '/api/bootstrap') {
      const usePrivate = url.searchParams.get('private') !== 'false';
      const current = catalogFor(usePrivate), coverage = current.inventoryCoverage();
      return json(res, { introductions: introductions.map(({ id,name }) => ({ id,name })), privateAvailable, catalogVersion,
      classCoverage:coverage.classes, inventoryScope:coverage.scope,
      types: [...new Set([...current.records.values()].map(r => r.type))].sort(), sources: [...new Set([...current.records.values()].map(r => r.source.book))].sort(),
      classes: [...new Set([...current.records.values()].filter(r => r.type === 'class').map(r => r.name).concat(coverage.classes.map(c=>c.className)))].sort(),
      subclasses: [...current.records.values()].filter(r => r.type === 'subclass').map(r => ({ ...summarize(r), canonicalName:subclassDefinition(r.name,r.source.book)?.name??r.name, parentClassId: r.content.parentClassId })),
      classIds: [...current.records.values()].filter(r => r.type === 'class').map(r => ({ id: r.id, name: r.name })) });
    }
    if (pathname === '/api/library/refresh' && req.method === 'POST') {
      const pub = await loadCatalog({ root }), priv = privateAvailable ? await loadCatalog({ root, privateRoots: ['private/content'] }) : pub;
      publicCatalog = pub; privateCatalog = priv; catalogVersion++; return json(res, { catalogVersion });
    }
    if (pathname === '/api/library') {
      const catalog = catalogFor(url.searchParams.get('private') === 'true');
      const type = url.searchParams.get('type'), source = url.searchParams.get('source'), search = url.searchParams.get('search') ?? '';
      const matches = catalog.query({ search, filters: { ...(type ? { type } : {}), ...(source ? { 'source.book': source } : {}) } }).records;
      const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
      return json(res, { records: matches.slice(offset, offset + 50).map(summarize), total: matches.length });
    }
    if (pathname.startsWith('/api/records/')) {
      const preview = pathname.endsWith('/preview');
      const recordId = pathname.slice('/api/records/'.length).replace(/\/preview$/, '');
      const catalog = catalogFor(url.searchParams.get('private') === 'true'), record = catalog.get(recordId);
      let html: string;
      try {
        const legacy = toLegacyContent(record), compiled = expandTokens(scanSource(`<Entry id="${record.id}" />`, 'Library'), new Map([[record.id,legacy]]), template);
        html = hbfm.render(compiled.markdown, 0);
      } catch { html = `<p>${htmlEscape(record.content.description)}</p>`; }
      const document = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>body{font:16px/1.6 Georgia,serif;color:#293d36;padding:18px}table{border-collapse:collapse;font:13px system-ui;width:100%}td,th{padding:5px;border-bottom:1px solid #ddd}h3{font-size:24px}a{color:inherit}</style>${html}`;
      if (preview) { res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' }); return res.end(document); }
      return json(res, { record });
    }
    if (pathname === '/api/projects' && req.method === 'GET') return json(res, await store.list());
    if (pathname.startsWith('/api/project-builds/') && req.method === 'GET') return json(res, [...jobs.values()].filter(j => j.projectId === pathname.slice('/api/project-builds/'.length)).reverse());
    if (pathname === '/api/projects' && req.method === 'POST') {
      const input = await body(req); const p = input.copy ? validateProject(input.copy) : newProject(typeof input.title === 'string' ? input.title : undefined);
      if (input.copy) { p.id = randomUUID(); p.revision = 0; p.title = `${p.title} — copy`; }
      return json(res, await store.create(p), 201);
    }
    if (pathname.startsWith('/api/projects/')) {
      const id = pathname.slice('/api/projects/'.length);
      if (req.method === 'GET') return json(res, await store.get(id));
      if (req.method === 'PUT') { const p = validateProject(await body(req)); if (p.id !== id) throw new Error('Project ID mismatch'); return json(res, await store.save(p)); }
    }
    if (pathname === '/api/resolve' && req.method === 'POST') {
      const p = validateProject(await body(req)); return json(res, resolveProject(p, catalogFor(p.settings.includePrivate), relations).resolution);
    }
    if (pathname === '/api/builds' && req.method === 'POST') {
      const { projectId } = await body(req), project = await store.get(projectId);
      if (!resolveProject(project, catalogFor(project.settings.includePrivate), relations).resolution.valid) throw new Error('Resolve section errors or add content before building');
      if ([...jobs.values()].some(j => j.projectId === projectId && ['queued','building'].includes(j.state))) throw new Error('This project already has a build in progress');
      const job: BuildJob = { id: randomUUID(), projectId, revision: project.revision, catalogVersion, state: 'queued' };
      jobs.set(job.id, job); queue.push({ job, project: structuredClone(project) }); await persistJobs(); void nextJob(); return json(res, job, 202);
    }
    if (pathname.startsWith('/api/builds/')) { const job = jobs.get(pathname.slice('/api/builds/'.length)); if (!job) return json(res,{error:'Build not found'},404); return json(res, job); }
    const artifact = /^\/artifacts\/([a-z0-9-]+)\/([a-z0-9-]+)\/(book\.(?:html|pdf|png|md|manifest\.json))$/.exec(pathname);
    if (artifact) {
      const job = jobs.get(artifact[2]!); if (!job || job.projectId !== artifact[1] || job.state !== 'succeeded') return json(res,{error:'Artifact unavailable'},404);
      return sendFile(res, path.join(root,'output/gui',artifact[1]!,artifact[2]!,artifact[3]!));
    }
    // Saved HTML rebases its vendor/art URLs relative to its build directory.
    const asset = /^\/(vendor\/homebrewery\/themes\/(?:fonts|assets)\/.+|assets\/.+)$/.exec(pathname);
    if (asset && mime[path.extname(pathname)] && !pathname.endsWith('.pdf')) {
      const base = path.join(root, pathname.startsWith('/vendor/') ? 'vendor/homebrewery/themes' : 'assets');
      const file = await realpath(path.join(root, asset[1]!)), relative = path.relative(await realpath(base), file);
      if (relative.startsWith('..') || path.isAbsolute(relative)) return json(res,{error:'Invalid asset'},403);
      return sendFile(res,file);
    }
    return json(res, { error: 'Not found' }, 404);
  })().catch(e => json(res, { error: (e as Error).message }, (e as any).status ?? ((e as any).code === 'ENOENT' ? 404 : 400))); });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(options.port ?? 0, '127.0.0.1', resolve); });
  const address = server.address() as import('node:net').AddressInfo;
  return { server, url: `http://127.0.0.1:${address.port}`, close: async () => {
    closing = true;
    for (const { job } of queue.splice(0)) { job.state='failed'; job.error='The application stopped before this build started.'; }
    child?.kill(); await persistJobs(); await new Promise<void>(resolve => server.close(() => resolve()));
  } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const gui = await startGui({ port: process.env.TOMEFORGE_PORT ? Number(process.env.TOMEFORGE_PORT) : 0 });
  console.log(`TomeForge is ready: ${gui.url}\nPress Ctrl+C to stop.`);
  for (const signal of ['SIGINT','SIGTERM'] as const) process.on(signal, () => { void gui.close().then(() => process.exit(0)); });
}
