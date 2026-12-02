import { convertDocumentContents, getDocumentMimeType } from './document-content';
import { convertEbookContents } from './ebook-content';
import { documentFontPath } from './text-to-pdf';
import type { DocumentWorkerRequest, DocumentWorkerResponse } from './document-client';

async function loadDocumentFont(): Promise<ArrayBuffer> {
  const response = await fetch(documentFontPath);
  if (!response.ok) throw new Error('The PDF font could not be loaded. Please try again.');
  return response.arrayBuffer();
}

self.onmessage = async ({ data }: MessageEvent<DocumentWorkerRequest>) => {
  try {
    const input = await data.file.arrayBuffer();
    const bytes = data.from === 'epub'
      ? await convertEbookContents(input, data.to, loadDocumentFont)
      : await convertDocumentContents(input, data.from, data.to, loadDocumentFont);
    // Uint8Array outputs are newly allocated by the document codecs.
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: getDocumentMimeType(data.to) });
    self.postMessage({ blob } satisfies DocumentWorkerResponse);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Document conversion failed.';
    self.postMessage({ error: message } satisfies DocumentWorkerResponse);
  }
};
