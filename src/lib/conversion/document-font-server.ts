import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

let fontBytes: Promise<Buffer> | undefined;

export function loadDocumentFont(): Promise<Buffer> {
  // Keep the asset path literal so standalone/serverless output tracing
  // includes the font alongside the conversion function.
  fontBytes ??= readFile(join(process.cwd(), 'public', 'fonts', 'NotoSans-Regular.ttf'));
  return fontBytes;
}
