import { LIMITS } from '@/config/limits.config';

export async function decodeTiffForBrowser(file: File): Promise<{ bitmap: ImageBitmap; orientation: number }> {
  const { fromBlob } = await import('geotiff');
  const image = await (await fromBlob(file)).getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const { maxBrowserImagePixels: maxPixels } = LIMITS;
  if (width <= 0 || height <= 0 || width * height > maxPixels || image.getTileWidth() * image.getTileHeight() > maxPixels) {
    throw new Error(`TIFF images and tiles must be at most ${maxPixels / 1_000_000} megapixels.`);
  }

  const tags = image.getFileDirectory();
  const sampleFormat = tags.getValue('SampleFormat');
  if (sampleFormat?.some((format) => format !== 1)) {
    throw new Error('This TIFF uses a sample format that cannot be converted in the browser.');
  }
  const photometric = tags.getValue('PhotometricInterpretation');
  if ((photometric === 0 || photometric === 1) && image.getBitsPerSample(0) < 8) {
    throw new Error('This TIFF uses low-bit grayscale that cannot be converted in the browser.');
  }

  const samples = await image.readRGB({ interleave: true, enableAlpha: true }).catch(() => {
    throw new Error('Could not decode this TIFF image. Try an uncompressed, LZW, or Deflate TIFF.');
  });
  const channels = samples.length / (width * height);
  const alphaType = tags.getValue('ExtraSamples')?.[0];
  if ((channels !== 3 && channels !== 4) || (channels !== 4 && (alphaType === 1 || alphaType === 2))) {
    throw new Error('This TIFF uses a color layout that cannot be converted in the browser.');
  }

  const pixels = new Uint8ClampedArray(width * height * 4);
  const is8Bit = samples.BYTES_PER_ELEMENT === 1;
  const scales = Array.from({ length: channels }, (_, channel) =>
    is8Bit ? 1 : 255 / (2 ** image.getBitsPerSample(channel) - 1),
  );
  for (let src = 0, dest = 0; dest < pixels.length; src += channels, dest += 4) {
    const alpha = channels === 4 ? samples[src + 3] * scales[3] : 255;
    const multiplier = alphaType === 1 && alpha > 0 ? 255 / alpha : 1;
    pixels[dest] = samples[src] * scales[0] * multiplier;
    pixels[dest + 1] = samples[src + 1] * scales[1] * multiplier;
    pixels[dest + 2] = samples[src + 2] * scales[2] * multiplier;
    pixels[dest + 3] = alpha;
  }

  const orientation = (await tags.loadValue('Orientation')) ?? 1;
  return { bitmap: await createImageBitmap(new ImageData(pixels, width, height)), orientation };
}
