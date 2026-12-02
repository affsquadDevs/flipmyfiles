import JSZip from 'jszip';
import { DOMParser, type Node } from '@xmldom/xmldom';
import { textToPdf, type LoadDocumentFont } from './text-to-pdf';

const parser = new DOMParser({ onError: () => {} });
const ignoredTags = new Set(['head', 'style', 'script', 'nav']);
const blockTags = new Set(['article', 'blockquote', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'p', 'pre', 'section', 'tr']);
const archiveOrigin = 'https://epub.invalid';

function chapterPath(href: string, packagePath: string): string | undefined {
  try {
    const url = new URL(href, `${archiveOrigin}/${encodeURI(packagePath)}`);
    return url.origin === archiveOrigin ? decodeURIComponent(url.pathname.slice(1)) : undefined;
  } catch {
    return undefined;
  }
}

async function findReadingOrder(zip: JSZip): Promise<string[]> {
  const containerFile = zip.file('META-INF/container.xml');
  let packagePath: string | null = null;
  if (containerFile) {
    const container = parser.parseFromString(await containerFile.async('text'), 'application/xml');
    packagePath = container.getElementsByTagNameNS('*', 'rootfile').item(0)?.getAttribute('full-path') ?? null;
  }
  packagePath ||= Object.keys(zip.files).find(name => name.toLowerCase().endsWith('.opf')) ?? null;
  if (!packagePath) return [];

  const packageFile = zip.file(packagePath);
  if (!packageFile) return [];
  const opf = parser.parseFromString(await packageFile.async('text'), 'application/xml');
  const manifest = new Map<string, string>();
  for (const item of Array.from(opf.getElementsByTagNameNS('*', 'item'))) {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (!id || !href) continue;

    const path = chapterPath(href, packagePath);
    if (path && zip.file(path)) manifest.set(id, path);
    else {
      // Some producers store the percent escapes literally in the ZIP name.
      const rawPath = chapterPath(href.replace(/%/g, '%25'), packagePath);
      if (rawPath && zip.file(rawPath)) manifest.set(id, rawPath);
    }
  }

  const paths: string[] = [];
  for (const item of Array.from(opf.getElementsByTagNameNS('*', 'itemref'))) {
    const id = item.getAttribute('idref');
    const path = id ? manifest.get(id) : undefined;
    if (path) paths.push(path);
  }
  return paths;
}

function chapterText(html: string): string {
  const document = parser.parseFromString(html, 'text/html');
  const parts: string[] = [];

  const visit = (node: Node) => {
    const name = node.nodeName.toLowerCase().split(':').pop()!;
    if (ignoredTags.has(name)) return;
    if (node.nodeType === 3 || node.nodeType === 4) {
      parts.push((node.nodeValue ?? '').replace(/\s+/gu, ' '));
      return;
    }
    if (name === 'br' || blockTags.has(name)) parts.push('\n');
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child);
    if (blockTags.has(name)) parts.push('\n');
  };

  const body = document.getElementsByTagNameNS('*', 'body').item(0);
  visit(body ?? document);
  return parts.join('').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function extractEpubText(input: Uint8Array | ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(input);
  const spine = await findReadingOrder(zip);
  const paths = spine.length > 0
    ? spine
    : Object.keys(zip.files).filter(name => /\.(?:x?html?|htm)$/i.test(name) && !zip.files[name].dir);

  const parts: string[] = [];
  for (const path of paths) {
    const file = zip.file(path);
    if (!file) continue;
    const text = chapterText(await file.async('text'));
    if (text) parts.push(text);
  }
  if (parts.length === 0) throw new Error('No readable text was found in the EPUB.');
  return parts.join('\n\n');
}

export async function convertEbookContents(
  input: Uint8Array | ArrayBuffer,
  outputFormat: string,
  loadFont: LoadDocumentFont,
): Promise<Uint8Array> {
  const to = outputFormat.toLowerCase();
  if (to !== 'pdf' && to !== 'txt') {
    throw new Error(`eBook conversion from EPUB to ${to.toUpperCase()} is not supported.`);
  }
  const text = await extractEpubText(input);
  return to === 'pdf' ? textToPdf(text, loadFont) : new TextEncoder().encode(text);
}
