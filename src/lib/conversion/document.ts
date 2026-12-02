import { convertDocumentContents } from './document-content';
import { loadDocumentFont } from './document-font-server';

export { getDocumentMimeType } from './document-content';

export function isDocumentFormat(format: string): boolean {
  const docFormats = ['pdf', 'docx', 'xlsx', 'csv', 'txt'];
  return docFormats.includes(format.toLowerCase());
}

export async function convertDocument(
  buffer: Buffer,
  inputFormat: string,
  outputFormat: string,
): Promise<Buffer> {
  const result = await convertDocumentContents(buffer, inputFormat, outputFormat, loadDocumentFont);
  return Buffer.from(result);
}
