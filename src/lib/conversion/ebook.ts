import { convertEbookContents } from './ebook-content';
import { loadDocumentFont } from './document-font-server';

export function isEbookFormat(format: string): boolean {
  return format.toLowerCase() === 'epub';
}

export function getEbookMimeType(format: string): string {
  const mimeMap: Record<string, string> = {
    epub: 'application/epub+zip',
    txt: 'text/plain',
    pdf: 'application/pdf',
  };
  return mimeMap[format.toLowerCase()] || 'application/octet-stream';
}

export async function convertEbook(
  buffer: Buffer,
  inputFormat: string,
  outputFormat: string,
): Promise<Buffer> {
  if (!isEbookFormat(inputFormat)) {
    throw new Error(`Unsupported eBook format: ${inputFormat.toUpperCase()}.`);
  }
  return Buffer.from(await convertEbookContents(buffer, outputFormat, loadDocumentFont));
}
