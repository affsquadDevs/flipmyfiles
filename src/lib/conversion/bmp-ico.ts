import { encodeBmpPixels, encodeIcoFromPng } from './raster-output';

/**
 * Minimal, dependency-free BMP and ICO codecs.
 *
 * sharp/libvips in this build cannot read or write BMP, nor write ICO, so we
 * bridge those formats to sharp via raw RGB(A) pixels:
 *   - BMP input:  decodeBMP() -> raw RGBA -> sharp({ raw })
 *   - BMP output: sharp -> raw RGB -> encodeBMP()
 *   - ICO output: sharp -> PNG -> wrapPngInIco()
 *
 * Supports uncompressed indexed and truecolor Windows BMPs, both bottom-up and top-down.
 */

export function isBmp(buffer: Buffer): boolean {
  return buffer.length > 2 && buffer[0] === 0x42 && buffer[1] === 0x4d; // "BM"
}

export interface RawImage {
  data: Buffer; // RGBA, row-major, top-down
  width: number;
  height: number;
}

function readBitfield(pixel: number, mask: number): number {
  const shift = 31 - Math.clz32(mask & -mask);
  return Math.round(((pixel & mask) >>> shift) * 255 / (mask >>> shift));
}

/** Decode an uncompressed BMP into top-down RGBA pixels. */
export function decodeBMP(buffer: Buffer): RawImage {
  if (!isBmp(buffer) || buffer.length < 54) throw new Error('Invalid BMP header.');
  const pixelOffset = buffer.readUInt32LE(10);
  const dibSize = buffer.readUInt32LE(14);
  if (dibSize < 40 || pixelOffset < 14 + dibSize || pixelOffset > buffer.length) {
    throw new Error('Unsupported or invalid BMP header.');
  }
  const width = buffer.readInt32LE(18);
  const heightRaw = buffer.readInt32LE(22);
  const topDown = heightRaw < 0;
  const height = Math.abs(heightRaw);
  const bpp = buffer.readUInt16LE(28);
  const compression = buffer.readUInt32LE(30);

  if (width <= 0 || height <= 0 || buffer.readUInt16LE(26) !== 1) throw new Error('Invalid BMP dimensions or plane count.');
  if (![1, 4, 8, 16, 24, 32].includes(bpp)) throw new Error(`Unsupported BMP bit depth: ${bpp}.`);
  // BI_RGB, BI_BITFIELDS and BI_ALPHABITFIELDS are the uncompressed variants.
  const usesBitfields = compression === 3 || compression === 6;
  if (compression !== 0 && !(usesBitfields && (bpp === 16 || bpp === 32))) {
    throw new Error(`Unsupported BMP compression: ${compression}.`);
  }

  const rowSize = Math.ceil(width * bpp / 32) * 4;
  if (rowSize > Math.floor((buffer.length - pixelOffset) / height)) throw new Error('Truncated BMP pixel data.');

  const paletteOffset = 14 + dibSize;
  const paletteSize = bpp <= 8 ? buffer.readUInt32LE(46) || (1 << bpp) : 0;
  if (paletteSize > (1 << bpp) || paletteOffset + paletteSize * 4 > pixelOffset) {
    throw new Error('Invalid BMP color table.');
  }

  let redMask = 0x7c00;
  let greenMask = 0x03e0;
  let blueMask = 0x001f;
  let alphaMask = 0;
  if (usesBitfields) {
    const hasAlphaMask = dibSize >= 56 || compression === 6;
    if (pixelOffset < (hasAlphaMask ? 70 : 66)) throw new Error('Missing BMP channel masks.');
    redMask = buffer.readUInt32LE(54);
    greenMask = buffer.readUInt32LE(58);
    blueMask = buffer.readUInt32LE(62);
    alphaMask = hasAlphaMask ? buffer.readUInt32LE(66) : 0;
    if (!redMask || !greenMask || !blueMask || (redMask & greenMask) || (redMask & blueMask) || (greenMask & blueMask)
      || (alphaMask & (redMask | greenMask | blueMask))) {
      throw new Error('Invalid BMP channel masks.');
    }
  }

  const out = Buffer.alloc(width * height * 4);

  for (let y = 0; y < height; y++) {
    const srcRow = topDown ? y : height - 1 - y;
    const rowStart = pixelOffset + srcRow * rowSize;
    let dst = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (bpp <= 8) {
        const bit = x * bpp;
        const index = (buffer[rowStart + Math.floor(bit / 8)] >>> (8 - bpp - bit % 8)) & ((1 << bpp) - 1);
        if (index >= paletteSize) throw new Error('Invalid BMP palette index.');
        const color = paletteOffset + index * 4;
        out[dst] = buffer[color + 2];
        out[dst + 1] = buffer[color + 1];
        out[dst + 2] = buffer[color];
        out[dst + 3] = 255;
      } else {
        const src = rowStart + x * (bpp / 8);
        if (bpp === 16 || usesBitfields) {
          const pixel = bpp === 16 ? buffer.readUInt16LE(src) : buffer.readUInt32LE(src);
          out[dst] = readBitfield(pixel, redMask);
          out[dst + 1] = readBitfield(pixel, greenMask);
          out[dst + 2] = readBitfield(pixel, blueMask);
          out[dst + 3] = alphaMask ? readBitfield(pixel, alphaMask) : 255;
        } else {
          out[dst] = buffer[src + 2];
          out[dst + 1] = buffer[src + 1];
          out[dst + 2] = buffer[src];
          out[dst + 3] = 255; // BI_RGB's fourth byte is reserved.
        }
      }
      dst += 4;
    }
  }
  return { data: out, width, height };
}

/** Encode top-down RGB (or RGBA) pixels into a 24-bit uncompressed BMP. */
export function encodeBMP(rgb: Buffer, width: number, height: number, channels: number): Buffer {
  return Buffer.from(encodeBmpPixels(rgb, width, height, channels).buffer);
}

/** Wrap a PNG buffer (<= 256x256) in an ICO container. */
export function wrapPngInIco(png: Buffer): Buffer {
  return Buffer.from(encodeIcoFromPng(png).buffer);
}
