import path from 'node:path';
import less from 'less';
import { hbfm } from 'marked-hbfm';
import { ROOT, readText } from './files.js';
import { htmlEscape } from './compile.js';
import type { Compilation } from './document.js';
import type { OfficialRequest } from './sourcebooks.js';

const styles = new Map<string, string>();
export async function renderHtml(compilation: Compilation, outDir: string, root = ROOT, requests: OfficialRequest[] = [], title = 'Tomeforge — 2014 Druid Reference'): Promise<string> {
  const vendor = path.join(root, 'vendor/homebrewery');
  if (!styles.has(root)) {
    const result = await less.render('@import "themes/V3/Blank/style.less";\n@import "themes/V3/5ePHB/style.less";',
      { paths: [vendor], filename: path.join(vendor, 'tomeforge-entry.less'), rewriteUrls: 'off', javascriptEnabled: false });
    styles.set(root, result.css);
  }
  const css = styles.get(root)!.replace(/url\((['"]?)(.*?)\1\)/g, (_match, _quote: string, url: string) => {
    if (url.startsWith('data:')) return `url("${url}")`;
    const match = /(?:^|\/)(fonts|assets)\/(.+)$/.exec(url);
    if (!match) throw new Error(`unrecognized upstream asset URL: ${url}`);
    const dest = path.join(vendor, 'themes', match[1]!, match[2]!);
    return `url("${path.relative(outDir, dest).split(path.sep).map(encodeURIComponent).join('/')}")`;
  });
  const overrides = await readText(path.join(root, 'templates/print.css'));
  const guideStyles = await readText(path.join(root, 'guides/shared/styles/introduction.css'));
  const attribution = (await readText(path.join(root, 'templates/attribution.txt'))).trim();
  let buffer = '', sourceHtml = '', officialIndex = 0;
  function flush() {
    if (!buffer.trim()) { buffer = ''; return; }
    const errors = hbfm.validate(buffer);
    if (errors.length) throw new Error(`Homebrewery validation failed: ${JSON.stringify(errors)}`);
    sourceHtml += hbfm.render(buffer, 0); buffer = '';
  }
  for (const node of compilation.nodes) {
    if (node.kind === 'markdown') { buffer += node.markdown; continue; }
    flush();
    if (node.kind === 'break') sourceHtml += `<div data-break="${node.break}"></div>`;
    else if (node.kind === 'sectionBreak') sourceHtml += '<div data-break="section"></div>';
    else if (node.kind === 'official') {
      const request = requests[officialIndex];
      if (!request) throw new Error(`unresolved official PDF insertion ${node.source}`);
      sourceHtml += `<div data-official="${officialIndex++}" data-source="${htmlEscape(request.source)}" data-printed="${request.printedPages.join(',')}"></div>`;
    } else sourceHtml += `<div data-navigation="${node.kind === 'toc' ? 'toc' : node.type}"></div>`;
  }
  flush();
  // Rebase project artwork for standard and temporary output directories.
  sourceHtml = sourceHtml.replace(/src="\/(assets\/[^"<>]+)"/g, (_match, asset: string) =>
    `src="${path.relative(outDir, path.join(root, asset)).split(path.sep).map(encodeURIComponent).join('/')}"`);
  sourceHtml += `<div data-break="page"></div><section class="credits" data-credits="true"><h1>Credits</h1><p>${htmlEscape(attribution)}</p>
<p>Text normalized and formatted by Tomeforge. SRD content uses Open5e data and official SRD transcriptions; presentation uses Homebrewery. Provider transcription corrections are recorded in the content provenance.</p>
<p>This reference uses the 2014 rules engine. Available SRD content and supplied sourcebook pages do not constitute an exhaustive inventory of every publication.</p></section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; font-src 'self' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${htmlEscape(title)}</title><style>${css}\n${overrides}\n${guideStyles}</style></head>
<body><div id="flow-source" hidden>${sourceHtml}</div><main id="pages"></main></body></html>\n`;
}
