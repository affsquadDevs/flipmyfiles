import { NextResponse } from 'next/server';
import { attachmentHeader } from './download-name';
import { getServerUploadLimits } from './server-upload-limits';

const DOWNLOAD_CHUNK_BYTES = 64 * 1024;

function fileTooLarge(fileSizeLabel: string) {
  return NextResponse.json(
    { error: `File is too large to upload. Maximum size is ${fileSizeLabel}.` },
    { status: 413 },
  );
}

export async function readServerUpload(request: Request) {
  const { fileSize, fileSizeLabel, multipartSize } = getServerUploadLimits();
  if (Number(request.headers.get('content-length')) > multipartSize) return fileTooLarge(fileSizeLabel);

  const contentType = request.headers.get('content-type');
  if (!request.body || !contentType?.toLowerCase().startsWith('multipart/form-data;')) {
    return NextResponse.json({ error: 'Expected a multipart file upload.' }, { status: 400 });
  }

  // Bound requests without Content-Length as well, including local installations.
  let bytesRead = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytesRead += chunk.byteLength;
      if (bytesRead > multipartSize) {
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
    return bytesRead > multipartSize
      ? fileTooLarge(fileSizeLabel)
      : NextResponse.json({ error: 'Could not read the file upload.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }
  if (file.size > fileSize) return fileTooLarge(fileSizeLabel);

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
