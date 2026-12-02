import { LIMITS } from '@/config/limits.config';
import { getFileExtension } from '@/lib/validators';
import type { ConversionOptions } from '@/types/formats';
import { getConversionFileLimit, supportsBrowserMediaConversion, supportsLargeBrowserImage } from './processing';

export async function convertFileForDownload(
  file: File,
  outputFormat: string,
  options: ConversionOptions = {},
  report: (progress: number, message?: string) => void = () => {},
): Promise<{ blob: Blob; filename: string }> {
  const input = getFileExtension(file.name);
  const output = outputFormat.toLowerCase();
  const limit = getConversionFileLimit(input, output);

  if (file.size > limit.size) {
    throw new Error(`File is too large. Maximum size is ${limit.label}.`);
  }

  if (supportsBrowserMediaConversion(input, output)) {
    report(5, 'Loading FFmpeg engine (first time may take a moment)...');
    const { convertMediaClientSide } = await import('./ffmpeg-client');
    report(15, 'Processing your file...');
    return convertMediaClientSide(file, output, options, progress => report(15 + Math.round(progress * 0.8)));
  }

  if (file.size > LIMITS.maxServerFileSize && supportsLargeBrowserImage(input, output)) {
    report(15, 'Processing your image on your device...');
    const { convertImageClientSide } = await import('./image-client');
    return convertImageClientSide(file, output, options);
  }

  report(10, 'Uploading file...');
  const formData = new FormData();
  formData.append('file', file);
  formData.append('outputFormat', output);
  formData.append('options', JSON.stringify(options));

  report(30, 'Converting...');
  const response = await fetch('/api/convert', { method: 'POST', body: formData });
  if (response.status === 413) {
    throw new Error(`File is too large to upload. Maximum size is ${LIMITS.maxServerFileSizeLabel}.`);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Conversion failed (${response.status})`);
  }

  report(70);
  const disposition = response.headers.get('Content-Disposition');
  const filename = disposition?.match(/filename="?([^";\n]+)"?/)?.[1] ?? `converted.${output}`;
  return { blob: await response.blob(), filename };
}
