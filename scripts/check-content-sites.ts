import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { ROOT } from '../compiler/files.js';
import { auditBook, type ExpectedEntry } from '../compiler/audit.js';

type Site = 'dndbeyond' | 'roll20';
type Status = 'candidate' | 'purchase-required' | 'not-found' | 'blocked' | 'error' | 'review';
export interface Result {
  site: Site; status: Status; checkedAt: string; requestedUrl: string; finalUrl?: string;
  httpStatus?: number; candidates: { name: string; url: string; source?: string; legacy?: boolean }[];
  note: string;
}
export const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const plain = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&#(?:x([0-9a-f]+)|(\d+));/gi,
  (_, hex, dec) => String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)))
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function requestUrl(site: Site, entry: ExpectedEntry) {
  if (site === 'roll20') return `https://roll20.net/compendium/dnd5e/${encodeURIComponent(entry.name)}`;
  return `https://www.dndbeyond.com/${entry.kind === 'spell' ? 'spells' : 'monsters'}?filter-search=${encodeURIComponent(entry.name)}`;
}

// Record discovery metadata only. A matching name is not proof of edition, source, or usable text.
export function classify(site: Site, entry: ExpectedEntry, httpStatus: number, finalUrl: string, html: string): Result {
  const result: Result = { site, status: 'review', checkedAt: new Date().toISOString(),
    requestedUrl: requestUrl(site, entry), finalUrl, httpStatus, candidates: [], note: '' };
  const host = new URL(finalUrl).hostname;
  if ([401, 403, 429].includes(httpStatus) || /just a moment|verify you are human|cf-chl-/i.test(html)) {
    return { ...result, status: 'blocked', note: 'Sign-in, rate limit, or access challenge; no bypass attempted.' };
  }
  if (httpStatus === 404 || httpStatus === 410) return { ...result, status: 'not-found', note: 'Requested endpoint returned not found; this does not establish absence from the site.' };
  if (httpStatus < 200 || httpStatus >= 300) return { ...result, status: 'error', note: `HTTP ${httpStatus}` };
  if (site === 'roll20' && host === 'marketplace.roll20.net') {
    return { ...result, status: 'purchase-required', note: 'Compendium request redirected to a marketplace product. Entry text and edition were not verified.' };
  }
  if (site === 'dndbeyond' && host === 'www.dndbeyond.com') {
    const section = entry.kind === 'spell' ? 'spells' : 'monsters';
    const links = new RegExp(`<a\\b[^>]*href=["']((?:https://www\\.dndbeyond\\.com)?/${section}/\\d+[^"']*)["'][^>]*>([\\s\\S]*?)</a>`, 'gi');
    for (const m of html.matchAll(links)) {
      const name = plain(m[2]!);
      if (normalize(name.replace(/\s*\(legacy\)|\s+legacy$/gi, '')) !== normalize(entry.name)) continue;
      const tail = html.slice(m.index! + m[0].length, m.index! + m[0].length + 1000);
      const source = /<span\b[^>]*class=["']source["'][^>]*>([\s\S]*?)<\/span>/i.exec(tail)?.[1];
      const url = new URL(m[1]!, finalUrl).href;
      if (!result.candidates.some(c => c.url === url)) result.candidates.push({ name, url,
        ...(source ? { source: plain(source) } : {}), legacy: /legacy/i.test(m[0] + tail.slice(0, tail.indexOf('monster-type') >= 0 ? tail.indexOf('monster-type') : 300)) });
    }
    result.status = result.candidates.length ? 'candidate' : 'review';
    result.note = result.candidates.length ? 'Exact-name listing candidates; compare sourcebook and 2014 rules manually. Reprints are separate candidates.' : 'No exact-name link parsed from the first filtered listing page. Check aliases, later pages, and site markup manually.';
  } else if (site === 'roll20' && host === 'roll20.net' && new URL(finalUrl).pathname.startsWith('/compendium/dnd5e/')) {
    const headings = [...html.matchAll(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/gi)].map(m => plain(m[1]!));
    if (headings.some(h => normalize(h) === normalize(entry.name))) {
      result.status = 'candidate'; result.candidates.push({ name: entry.name, url: finalUrl });
      result.note = 'Matching compendium heading; source, edition, and availability of complete text require review.';
    } else result.note = 'No exact heading parsed; login, alias, missing entry, or site markup may require manual review.';
  } else result.note = 'Unexpected redirect; manual review required.';
  return result;
}

export async function main(args = process.argv.slice(2)) {
  let book = 'druid-with-sourcebooks', limit = Infinity, refresh = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--refresh') refresh = true;
    else if (arg === '--limit') { limit = Number(args[++i]); if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit requires a positive integer'); }
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else book = arg;
  }
  const { report } = await auditBook(book);
  const entries = report.coverage.filter(e => e.missing && ['spell', 'creature'].includes(e.kind)).slice(0, limit);
  const dir = path.join(ROOT, 'output/research'); await mkdir(dir, { recursive: true });
  const cacheFile = path.join(dir, 'content-sites-cache.json');
  let cache: Record<string, Result> = {};
  try { cache = JSON.parse(await readFile(cacheFile, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  const stopped = new Set<Site>();
  const rows = [];
  for (const entry of entries) {
    const checks: Result[] = [];
    for (const site of ['dndbeyond', 'roll20'] as const) {
      const url = requestUrl(site, entry), cacheKey = `${site}:${entry.kind}:${entry.name}`;
      const previous = cache[cacheKey];
      if (!refresh && previous && ['candidate', 'purchase-required', 'not-found', 'review'].includes(previous.status) && Date.now() - Date.parse(previous.checkedAt) < 7 * 86400000) { checks.push(previous); continue; }
      if (stopped.has(site)) { checks.push({ site, status: 'blocked', checkedAt: new Date().toISOString(), requestedUrl: url, candidates: [], note: 'Skipped after an earlier access challenge or rate limit on this site.' }); continue; }
      let result: Result;
      try {
        const response = await fetch(url, { headers: { 'User-Agent': 'Tomeforge/0.2 (content inventory research)', Accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
        result = classify(site, entry, response.status, response.url, await response.text());
      } catch (e) { result = { site, status: 'error', checkedAt: new Date().toISOString(), requestedUrl: url, candidates: [], note: (e as Error).message }; }
      if (result.status === 'blocked') stopped.add(site);
      cache[cacheKey] = result; checks.push(result);
      await writeFile(cacheFile, JSON.stringify(cache, null, 2) + '\n');
      await pause(1000);
    }
    rows.push({ name: entry.name, kind: entry.kind, expectedSource: entry.source, unverified: entry.unverified, checks });
    console.log(`${rows.length}/${entries.length} ${entry.name}: ${checks.map(c => `${c.site}=${c.status}`).join(', ')}`);
  }
  const name = path.basename(book, '.brew');
  const summary: Record<string, Record<string, number>> = {};
  for (const row of rows) for (const check of row.checks) {
    const counts = summary[check.site] ??= {};
    counts[check.status] = (counts[check.status] ?? 0) + 1;
  }
  const research = { generatedAt: new Date().toISOString(), book, totalMissing: report.summary.missing, checked: rows.length, summary,
    note: 'Discovery metadata only. Candidates do not change coverage or validate 2014 eligibility. No descriptions or stat blocks imported. Cached checks expire after seven days.', entries: rows };
  await writeFile(path.join(dir, `${name}-sites.json`), JSON.stringify(research, null, 2) + '\n');
  const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
  const md = `# Missing content: site checks\n\n${research.checked} of ${research.totalMissing} missing expectations checked. ${research.note}\n\n` +
    '| Name | Expected source | Site | Result | Candidate / lookup |\n|---|---|---|---|---|\n' + rows.flatMap(r => r.checks.map(c =>
      `| ${cell(r.name)} | ${cell(r.expectedSource.book)} ${r.expectedSource.pages ?? r.expectedSource.page ?? '(page unknown)'} | ${c.site} | ${c.status} | ${c.candidates.length ? c.candidates.map(m => `[${cell(m.name)}](${m.url})${m.source ? ` — ${cell(m.source)}` : ''}`).join('; ') : `[lookup](${c.finalUrl ?? c.requestedUrl})`} |`)).join('\n') +
    '\n\n## Check details\n\n' + rows.flatMap(r => r.checks.map(c => `- **${r.name} / ${c.site}** (${c.checkedAt}): ${c.note}`)).join('\n') + '\n';
  await writeFile(path.join(dir, `${name}-sites.md`), md);
  console.log(`Reports: output/research/${name}-sites.{json,md}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(e => { console.error((e as Error).message); process.exitCode = 1; });
}
