import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export const documentFontPath = '/fonts/NotoSans-Regular.ttf';
export type LoadDocumentFont = () => Promise<Uint8Array | ArrayBuffer>;

/** Render extracted text as a paginated A4 document. */
export async function textToPdf(text: string, loadFont: LoadDocumentFont): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await loadFont(), { subset: true });

  const pageSize: [number, number] = [595, 842];
  const margin = 50;
  const fontSize = 11;
  const lineHeight = 16;
  const maxWidth = pageSize[0] - 2 * margin;
  const linesPerPage = Math.floor((pageSize[1] - 2 * margin) / lineHeight) + 1;
  const supported = new Set(font.getCharacterSet());
  const widths = new Map<string, number>();
  const source = text.replace(/^\uFEFF/, '').normalize('NFC');
  const pageLines: string[] = [];

  const measure = (token: string) => {
    const cached = widths.get(token);
    if (cached !== undefined) return cached;
    const width = font.widthOfTextAtSize(token, fontSize);
    if (widths.size < 2_048 && token.length <= 64) widths.set(token, width);
    return width;
  };
  const flushPage = () => {
    const page = pdf.addPage(pageSize);
    const content = pageLines.join('\n');
    if (content.trim()) {
      page.drawText(content, { x: margin, y: pageSize[1] - margin, size: fontSize, font, lineHeight });
    }
    pageLines.length = 0;
  };
  const writeLine = (line: string) => {
    pageLines.push(line);
    if (pageLines.length === linesPerPage) flushPage();
  };

  for (const rawLine of source.split(/\r\n?|\n/)) {
    const visible = rawLine.replace(/[^\u0020-\u007E]/gu, char => {
      if (char === '\t') return '    ';
      const codePoint = char.codePointAt(0)!;
      if (codePoint < 32) return '';
      // Make characters outside the embedded font's coverage visible as their
      // Unicode code points instead of silently printing a blank glyph.
      return supported.has(codePoint) ? char : `[U+${codePoint.toString(16).toUpperCase()}]`;
    });

    let line = '';
    let lineWidth = 0;
    for (const token of visible.match(/\S+|\s+/gu) ?? []) {
      const tokenWidth = measure(token);
      if (lineWidth + tokenWidth <= maxWidth) {
        line += token;
        lineWidth += tokenWidth;
        continue;
      }

      if (line.trim()) writeLine(line.trimEnd());
      line = '';
      lineWidth = 0;
      if (!token.trim()) continue;
      if (tokenWidth <= maxWidth) {
        line = token;
        lineWidth = tokenWidth;
        continue;
      }

      // Split long paths, URLs, and unspaced text inside the printable area.
      for (const char of token) {
        const charWidth = measure(char);
        if (lineWidth + charWidth > maxWidth) {
          writeLine(line);
          line = '';
          lineWidth = 0;
        }
        line += char;
        lineWidth += charWidth;
      }
    }
    writeLine(line);
  }

  if (pageLines.length > 0) flushPage();
  // The worker already yields the page thread, without pdf-lib's serialization
  // timers accumulating browser background-tab throttling on long documents.
  return pdf.save({ objectsPerTick: Number.MAX_SAFE_INTEGER });
}
