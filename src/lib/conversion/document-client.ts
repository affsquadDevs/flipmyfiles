import { getFileExtension } from '@/lib/validators';

export interface DocumentWorkerRequest {
  file: File;
  from: string;
  to: string;
}

export type DocumentWorkerResponse = { blob: Blob } | { error: string };

export async function convertDocumentClientSide(
  file: File,
  outputFormat: string,
): Promise<{ blob: Blob; filename: string }> {
  const from = getFileExtension(file.name);
  const to = outputFormat.toLowerCase();
  const worker = new Worker(new URL('./document-worker.ts', import.meta.url), { type: 'module' });

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<DocumentWorkerResponse>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.blob);
      };
      worker.onerror = () => reject(new Error('Could not start the browser document converter.'));
      worker.onmessageerror = () => reject(new Error('Could not read the converted document.'));
      worker.postMessage({ file, from, to } satisfies DocumentWorkerRequest);
    });
    return { blob, filename: `${file.name.replace(/\.[^.]+$/, '')}.${to}` };
  } finally {
    worker.terminate();
  }
}
