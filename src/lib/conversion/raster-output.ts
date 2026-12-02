export function encodeBmpPixels(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, channels: number) {
  const rowSize = Math.ceil(width * 3 / 4) * 4;
  const pixelSize = rowSize * height;
  const file = new Uint8Array(54 + pixelSize);
  const header = new DataView(file.buffer);
  header.setUint16(0, 0x424d); // BM
  header.setUint32(2, file.length, true);
  header.setUint32(10, 54, true);
  header.setUint32(14, 40, true);
  header.setInt32(18, width, true);
  header.setInt32(22, height, true);
  header.setUint16(26, 1, true);
  header.setUint16(28, 24, true);
  header.setUint32(34, pixelSize, true);
  header.setInt32(38, 2835, true); // 72 dpi
  header.setInt32(42, 2835, true);

  for (let y = 0; y < height; y++) {
    let src = (height - 1 - y) * width * channels;
    let dst = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      file[dst++] = pixels[src + 2];
      file[dst++] = pixels[src + 1];
      file[dst++] = pixels[src];
      src += channels;
    }
  }
  return file;
}

export function encodeIcoFromPng(png: Uint8Array) {
  const ihdr = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = ihdr.getUint32(16);
  const height = ihdr.getUint32(20);
  const file = new Uint8Array(22 + png.length);
  const header = new DataView(file.buffer);
  header.setUint16(2, 1, true); // Icon file
  header.setUint16(4, 1, true); // Image count
  header.setUint8(6, width >= 256 ? 0 : width);
  header.setUint8(7, height >= 256 ? 0 : height);
  header.setUint16(10, 1, true); // Color planes
  header.setUint16(12, 32, true);
  header.setUint32(14, png.length, true);
  header.setUint32(18, 22, true);
  file.set(png, 22);
  return file;
}

export function encodeTiffPixels(pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number) {
  const ifdOffset = 8;
  const tags = [
    [256, 4, 1, width], // ImageWidth
    [257, 4, 1, height], // ImageLength
    [258, 3, 4, 0], // BitsPerSample, patched below
    [259, 3, 1, 1], // Compression: none
    [262, 3, 1, 2], // PhotometricInterpretation: RGB
    [273, 4, 1, 0], // StripOffsets, patched below
    [277, 3, 1, 4], // SamplesPerPixel
    [278, 4, 1, height], // RowsPerStrip
    [279, 4, 1, pixels.length], // StripByteCounts
    [284, 3, 1, 1], // PlanarConfiguration: contiguous
    [338, 3, 1, 2], // ExtraSamples: unassociated alpha
  ];
  const bitsOffset = ifdOffset + 2 + tags.length * 12 + 4;
  const pixelOffset = bitsOffset + 8;
  const header = new DataView(new ArrayBuffer(pixelOffset));
  header.setUint16(0, 0x4949); // Little endian (II)
  header.setUint16(2, 42, true);
  header.setUint32(4, ifdOffset, true);
  header.setUint16(ifdOffset, tags.length, true);
  tags.forEach(([tag, type, count, value], index) => {
    const offset = ifdOffset + 2 + index * 12;
    header.setUint16(offset, tag, true);
    header.setUint16(offset + 2, type, true);
    header.setUint32(offset + 4, count, true);
    header.setUint32(offset + 8, tag === 258 ? bitsOffset : tag === 273 ? pixelOffset : value, true);
  });
  for (let i = 0; i < 4; i++) header.setUint16(bitsOffset + i * 2, 8, true);
  return new Blob([header.buffer, pixels], { type: 'image/tiff' });
}
