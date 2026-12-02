import type createLibheif from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

let libheif: ReturnType<typeof createLibheif> | undefined;

export async function decodeHeic(input: Uint8Array, maxPixels: number) {
  if (!libheif) {
    const { default: createDecoder } = await import('libheif-js/libheif-wasm/libheif-bundle.mjs');
    libheif ??= createDecoder();
  }

  const decoder = new libheif.HeifDecoder();
  const images: ReturnType<typeof decoder.decode> = [];

  try {
    images.push(...decoder.decode(input));
    const image = images.find((entry) => entry.is_primary()) ?? images[0];
    if (!image) throw new Error('Could not read this HEIC image. Check that the file is valid.');

    const width = image.get_width();
    const height = image.get_height();
    if (width <= 0 || height <= 0 || width * height > maxPixels) {
      throw new Error(`HEIC images must be at most ${maxPixels / 1_000_000} megapixels.`);
    }

    const pixels = { data: new Uint8ClampedArray(width * height * 4), width, height };
    return await new Promise<typeof pixels>((resolve, reject) => {
      image.display(pixels, (result) => {
        if (result) resolve(result);
        else reject(new Error('Could not decode this HEIC image. Check that the file is valid.'));
      });
    });
  } finally {
    for (const image of images) image.free();
    if (decoder.decoder) libheif.heif_context_free(decoder.decoder);
  }
}
