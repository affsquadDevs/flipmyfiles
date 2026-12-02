import type createAvifEncoder from '@jsquash/avif/codec/enc/avif_enc.js';
import { LIMITS } from '@/config/limits.config';
import type { ConversionOptions } from '@/types/formats';
import { readAvifDimensions, readSvgDimensions, type ImageDimensions } from './image-headers';
import { encodeBmpPixels, encodeIcoFromPng, encodeTiffPixels } from './raster-output';

const JPEG_HEADER_LIMIT = 1024 * 1024;
const IMAGE_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  tiff: 'image/tiff',
  avif: 'image/avif',
} as const;

type ImageFormat = keyof typeof IMAGE_TYPES;
type ImageSource = ImageFormat | 'gif' | 'svg' | 'heic';

let avifEncoder: ReturnType<typeof createAvifEncoder> | undefined;

const ORIENTATION_TRANSFORMS = [
  [1, 0, 0, 1, 0, 0],   // 1: normal
  [-1, 0, 0, 1, 1, 0],  // 2: horizontal mirror
  [-1, 0, 0, -1, 1, 1], // 3: 180°
  [1, 0, 0, -1, 0, 1],  // 4: vertical mirror
  [0, 1, 1, 0, 0, 0],   // 5: transpose
  [0, 1, -1, 0, 1, 0],  // 6: 90° clockwise
  [0, -1, -1, 0, 1, 1], // 7: transverse
  [0, -1, 1, 0, 0, 1],  // 8: 90° counterclockwise
] as const;

function getImageFormat(value: string): ImageSource | undefined {
  const format = value.toLowerCase();
  if (format === 'jpeg') return 'jpg';
  if (format === 'tif') return 'tiff';
  if (format === 'heif') return 'heic';
  if (format === 'gif' || format === 'svg' || format === 'heic' || Object.hasOwn(IMAGE_TYPES, format)) return format as ImageSource;
}

function getJpegDimensions(header: DataView): ImageDimensions | undefined {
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

async function getImageDimensions(file: File, format: ImageSource): Promise<ImageDimensions | undefined> {
  if (format === 'jpg') {
    return getJpegDimensions(new DataView(await file.slice(0, JPEG_HEADER_LIMIT).arrayBuffer()));
  }
  if (format === 'svg') return readSvgDimensions(file);
  if (format === 'avif') return readAvifDimensions(file);

  const header = new DataView(await file.slice(0, 30).arrayBuffer());
  if (format === 'png') {
    if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a
        || header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) return;
    return { width: header.getUint32(16), height: header.getUint32(20) };
  }
  if (format === 'gif') {
    if (header.byteLength < 10 || header.getUint32(0) !== 0x47494638) return;
    return { width: header.getUint16(6, true), height: header.getUint16(8, true) };
  }
  if (format === 'bmp') {
    if (header.byteLength < 26 || header.getUint16(0) !== 0x424d) return;
    if (header.getUint32(14, true) === 12) {
      return { width: header.getUint16(18, true), height: header.getUint16(20, true) };
    }
    return { width: header.getInt32(18, true), height: Math.abs(header.getInt32(22, true)) };
  }
  if (format !== 'webp') return;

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

function validateDimensions(dimensions: ImageDimensions | undefined) {
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
    throw new Error('Could not read the image dimensions. Check that the file matches its extension and is not damaged.');
  }
  if (dimensions.width * dimensions.height > LIMITS.maxBrowserImagePixels) {
    throw new Error(`This image exceeds the browser conversion limit of ${LIMITS.maxBrowserImagePixels / 1_000_000} megapixels. Resize it and try again.`);
  }
}

async function decodeBitmap(file: File, input: Exclude<ImageSource, 'tiff'>) {
  if (input === 'heic') {
    const { decodeHeic } = await import('./heic');
    const { data, width, height } = await decodeHeic(new Uint8Array(await file.arrayBuffer()), LIMITS.maxBrowserImagePixels);
    return createImageBitmap(new ImageData(data, width, height));
  }

  // Check encoded dimensions before allocating the decoded bitmap or canvas.
  validateDimensions(await getImageDimensions(file, input));

  if (input === 'svg') {
    const url = URL.createObjectURL(file.slice(0, file.size, 'image/svg+xml'));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      validateDimensions({ width: image.naturalWidth, height: image.naturalHeight });
      return await createImageBitmap(image);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  try {
    return await createImageBitmap(file);
  } catch {
    if (input === 'avif') {
      const { default: decode } = await import('@jsquash/avif/decode.js');
      const pixels = await decode(await file.arrayBuffer());
      if (!pixels) throw new Error('Could not decode this AVIF image. Check that the file is valid.');
      return createImageBitmap(pixels);
    }
    throw new Error('Could not decode the image. Check that the file is valid and try again.');
  }
}

async function decodeImage(file: File, input: ImageSource) {
  if (input === 'tiff') {
    const { decodeTiffForBrowser } = await import('./tiff-client');
    return decodeTiffForBrowser(file);
  }
  return { bitmap: await decodeBitmap(file, input), orientation: 1 };
}

async function encodeAvif(pixels: ImageData, quality: number) {
  // Our pages don't use cross-origin isolation, so load only the single-thread codec.
  const [{ default: createEncoder }, { defaultOptions }] = await Promise.all([
    import('@jsquash/avif/codec/enc/avif_enc.js'),
    import('@jsquash/avif/meta.js'),
  ]);
  avifEncoder ??= createEncoder().catch((error: unknown) => {
    avifEncoder = undefined;
    throw error;
  });
  const encoder = await avifEncoder;
  const rgba = new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength);
  const encoded = encoder.encode(rgba, pixels.width, pixels.height, { ...defaultOptions, quality, qualityAlpha: 100, speed: 8 });
  if (!encoded) throw new Error('Could not encode this AVIF image. Try resizing it first.');
  return new Uint8Array(encoded);
}

export async function convertImageClientSide(
  file: File,
  outputFormat: string,
  options: ConversionOptions = {},
): Promise<{ blob: Blob; filename: string }> {
  const input = getImageFormat(file.name.split('.').pop() || '');
  const output = getImageFormat(outputFormat);
  if (!input || input === 'ico' || !output || input === output || output === 'heic' || output === 'gif' || output === 'svg') {
    throw new Error('This image conversion is unavailable in the browser.');
  }
  if (options.stripMetadata === false) {
    throw new Error(`To keep the image's original orientation in this converter, choose a file up to ${LIMITS.serverConversionThresholdLabel}.`);
  }
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser does not support large image conversion. Try an up-to-date browser.');
  }

  const canvas = document.createElement('canvas');
  const mimeType = IMAGE_TYPES[output];

  try {
    const { bitmap, orientation } = await decodeImage(file, input);
    const context = canvas.getContext('2d');
    try {
      validateDimensions(bitmap);
      const swapped = orientation >= 5 && orientation <= 8;
      const width = swapped ? bitmap.height : bitmap.width;
      const height = swapped ? bitmap.width : bitmap.height;
      const widthScale = options.width && options.width > 0 ? options.width / width : 1;
      const heightScale = options.height && options.height > 0 ? options.height / height : 1;
      const iconScale = output === 'ico' ? 256 / Math.max(width, height) : 1;
      const scale = Math.min(1, widthScale, heightScale, iconScale);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      if (!context) throw new Error('Could not prepare this image for browser conversion.');

      if (output === 'jpg' || output === 'bmp') {
        context.fillStyle = '#ffffff';
        if (options.backgroundColor) context.fillStyle = options.backgroundColor;
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.imageSmoothingQuality = 'high';
      const [a, b, c, d, x, y] = ORIENTATION_TRANSFORMS[orientation - 1] ?? ORIENTATION_TRANSFORMS[0];
      context.setTransform(a, b, c, d, x * canvas.width, y * canvas.height);
      context.drawImage(bitmap, 0, 0, swapped ? canvas.height : canvas.width, swapped ? canvas.width : canvas.height);
    } finally {
      bitmap.close();
    }

    // Encode only the new pixels so the source file's EXIF and other metadata stay out of the result.
    const quality = Math.min(100, Math.max(1, options.quality || (output === 'avif' ? 65 : 85)));
    let blob: Blob | null;
    if (output === 'bmp' || output === 'tiff' || output === 'avif') {
      const { width, height } = canvas;
      const pixels = context.getImageData(0, 0, width, height);
      if (output === 'bmp') {
        blob = new Blob([encodeBmpPixels(pixels.data, width, height, 4)], { type: mimeType });
      } else if (output === 'tiff') {
        blob = encodeTiffPixels(pixels.data, width, height);
      } else {
        blob = new Blob([await encodeAvif(pixels, quality)], { type: mimeType });
      }
    } else {
      const canvasType = output === 'ico' ? 'image/png' : mimeType;
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, canvasType, quality / 100));
      if (output === 'ico' && blob?.type === canvasType) {
        const png = new Uint8Array(await blob.arrayBuffer());
        blob = new Blob([encodeIcoFromPng(png)], { type: mimeType });
      }
    }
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
