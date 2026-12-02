import { LIMITS } from '@/config/limits.config';
import type { ConversionOptions } from '@/types/formats';

const JPEG_HEADER_LIMIT = 1024 * 1024;
const IMAGE_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const;

type ImageFormat = keyof typeof IMAGE_TYPES;
type Dimensions = { width: number; height: number };

function getImageFormat(value: string): ImageFormat | undefined {
  const format = value.toLowerCase();
  if (format === 'jpeg') return 'jpg';
  if (format === 'jpg' || format === 'png' || format === 'webp') return format;
}

function getJpegDimensions(header: DataView): Dimensions | undefined {
  if (header.byteLength < 2 || header.getUint16(0) !== 0xffd8) return;

  for (let offset = 2; offset + 4 <= header.byteLength;) {
    if (header.getUint8(offset++) !== 0xff) return;
    while (offset < header.byteLength && header.getUint8(offset) === 0xff) offset++;
    if (offset + 3 > header.byteLength) return;

    const marker = header.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) return; // Scan or end before a frame header.
    if (marker === 0x01) continue; // TEM marker has no segment body.

    const length = header.getUint16(offset);
    if (length < 2 || offset + length > header.byteLength) return;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && length >= 8) {
      return { width: header.getUint16(offset + 5), height: header.getUint16(offset + 3) };
    }
    offset += length;
  }
}

async function getImageDimensions(file: File, format: ImageFormat): Promise<Dimensions | undefined> {
  if (format === 'jpg') {
    return getJpegDimensions(new DataView(await file.slice(0, JPEG_HEADER_LIMIT).arrayBuffer()));
  }

  const header = new DataView(await file.slice(0, 30).arrayBuffer());
  if (format === 'png') {
    if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a
        || header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) return;
    return { width: header.getUint32(16), height: header.getUint32(20) };
  }

  if (header.byteLength < 25 || header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57454250) return;

  const chunk = header.getUint32(12);
  if (chunk === 0x5650384c && header.getUint8(20) === 0x2f) { // VP8L
    const bits = header.getUint32(21, true);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
  if (header.byteLength < 30) return;

  if (chunk === 0x56503820 && header.getUint8(23) === 0x9d && header.getUint16(24) === 0x012a) { // VP8
    return { width: header.getUint16(26, true) & 0x3fff, height: header.getUint16(28, true) & 0x3fff };
  }
  if (chunk === 0x56503858) { // VP8X
    const width = header.getUint16(24, true) + header.getUint8(26) * 65536 + 1;
    const height = header.getUint16(27, true) + header.getUint8(29) * 65536 + 1;
    return { width, height };
  }
}

function validateDimensions(dimensions: Dimensions | undefined) {
  if (!dimensions || !dimensions.width || !dimensions.height) {
    throw new Error('Could not read the image dimensions. Check that the file matches its extension and is not damaged.');
  }
  if (dimensions.width * dimensions.height > LIMITS.maxBrowserImagePixels) {
    throw new Error(`This image exceeds the browser conversion limit of ${LIMITS.maxBrowserImagePixels / 1_000_000} megapixels. Resize it and try again.`);
  }
}

export async function convertImageClientSide(
  file: File,
  outputFormat: string,
  options: ConversionOptions = {},
): Promise<{ blob: Blob; filename: string }> {
  const input = getImageFormat(file.name.split('.').pop() || '');
  const output = getImageFormat(outputFormat);
  if (!input || !output || input === output) {
    throw new Error('This image conversion is unavailable in the browser.');
  }
  if (options.stripMetadata === false) {
    throw new Error(`To keep the image's original orientation, use a file up to ${LIMITS.maxServerFileSizeLabel} for server conversion.`);
  }
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser does not support large image conversion. Try an up-to-date browser.');
  }

  // Check encoded dimensions before allocating the decoded bitmap or canvas.
  validateDimensions(await getImageDimensions(file, input));

  const canvas = document.createElement('canvas');
  const mimeType = IMAGE_TYPES[output];

  try {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error('Could not decode the image. Check that the file is valid and try again.');
    });
    try {
      validateDimensions(bitmap);
      const widthScale = options.width && options.width > 0 ? options.width / bitmap.width : 1;
      const heightScale = options.height && options.height > 0 ? options.height / bitmap.height : 1;
      const scale = Math.min(1, widthScale, heightScale);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare this image for browser conversion.');

      if (output === 'jpg') {
        context.fillStyle = '#ffffff';
        if (options.backgroundColor) context.fillStyle = options.backgroundColor;
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }

    // Encode only the new pixels so the source file's EXIF and other metadata stay out of the result.
    const quality = Math.min(100, Math.max(1, options.quality || 85)) / 100;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
    if (!blob) throw new Error('This browser could not encode the image. Try resizing it first.');
    if (blob.type !== mimeType) {
      throw new Error(`This browser cannot create ${output.toUpperCase()} images. Try an up-to-date browser.`);
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'converted';
    return { blob, filename: `${baseName}.${output}` };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
