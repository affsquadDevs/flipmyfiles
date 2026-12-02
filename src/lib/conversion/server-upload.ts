import { NextResponse } from 'next/server';
import { LIMITS } from '@/config/limits.config';
import { attachmentHeader } from './download-name';

const MAX_MULTIPART_BYTES = 4_500_000;
const DOWNLOAD_CHUNK_BYTES = 64 * 1024;

function fileTooLarge() {
  return NextResponse.json(
    { error: `File is too large to upload. Maximum size is ${LIMITS.maxServerFileSizeLabel}.` },
    { status: 413 },
  );
}

export async function readServerUpload(request: Request) {
  if (Number(request.headers.get('content-length')) > MAX_MULTIPART_BYTES) return fileTooLarge();

  const contentType = request.headers.get('content-type');
  if (!request.body || !contentType?.toLowerCase().startsWith('multipart/form-data;')) {
    return NextResponse.json({ error: 'Expected a multipart file upload.' }, { status: 400 });
  }

  // Bound requests without Content-Length as well, including local installations.
  let bytesRead = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytesRead += chunk.byteLength;
      if (bytesRead > MAX_MULTIPART_BYTES) {
        controller.error(new Error('Multipart payload exceeds the upload limit.'));
        return;
      }
      controller.enqueue(chunk);
    },
  }));

  let formData: FormData;
  try {
    formData = await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    return bytesRead > MAX_MULTIPART_BYTES
      ? fileTooLarge()
      : NextResponse.json({ error: 'Could not read the file upload.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }
  if (file.size > LIMITS.maxServerFileSize) return fileTooLarge();

  return { file, formData };
}

export function streamConversionDownload(buffer: Buffer, mimeType: string, filename: string) {
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const end = Math.min(offset + DOWNLOAD_CHUNK_BYTES, buffer.length);
      if (end > offset) controller.enqueue(buffer.subarray(offset, end));
      offset = end;
      if (offset >= buffer.length) controller.close();
    },
  });

  return new NextResponse(body, {
    headers: {
      'Content-Type': mimeType,
      'Content-Disposition': attachmentHeader(filename),
    },
  });
}
