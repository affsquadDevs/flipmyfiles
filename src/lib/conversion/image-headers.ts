export interface ImageDimensions {
  width: number;
  height: number;
}

const JPEG_READ_SIZE = 16 * 1024;

export async function readJpegDimensions(file: Blob): Promise<ImageDimensions | undefined> {
  let start = 0;
  let header = new DataView(await file.slice(0, JPEG_READ_SIZE).arrayBuffer());
  if (header.byteLength < 2 || header.getUint16(0) !== 0xffd8) return;

  for (let offset = 2; offset + 2 <= file.size;) {
    // Keep the marker and frame fields in one small read, even across a window boundary.
    const end = start + header.byteLength;
    if (offset + 10 > end && end < file.size) {
      start = offset;
      header = new DataView(await file.slice(start, start + JPEG_READ_SIZE).arrayBuffer());
    }

    const index = offset - start;
    if (header.getUint8(index) !== 0xff) return;
    const marker = header.getUint8(index + 1);
    if (marker === 0xff) {
      offset++; // Marker fill byte.
      continue;
    }
    // Stuffed bytes, restart markers, a duplicate SOI, EOI, or SOS cannot precede the frame.
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xda)) return;
    if (marker === 0x01) {
      offset += 2; // TEM has no segment body.
      continue;
    }

    const lengthOffset = index + 2;
    if (lengthOffset + 2 > header.byteLength) return;
    const length = header.getUint16(lengthOffset);
    if (length < 2 || offset + 2 + length > file.size) return;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 8) return;
      return { width: header.getUint16(lengthOffset + 5), height: header.getUint16(lengthOffset + 3) };
    }
    offset += 2 + length;
  }
}

interface Box {
  type: number;
  content: number;
  end: number;
}

async function* readBoxes(file: File, start: number, end: number): AsyncGenerator<Box> {
  for (let offset = start, count = 0; offset + 8 <= end && count < 512; count++) {
    const header = new DataView(await file.slice(offset, Math.min(offset + 16, end)).arrayBuffer());
    const size = header.getUint32(0);
    const type = header.getUint32(4);
    const headerSize = size === 1 ? 16 : 8;
    if (header.byteLength < headerSize) return;
    const boxSize = size === 0 ? end - offset : size === 1 ? Number(header.getBigUint64(8)) : size;
    if (boxSize < headerSize || boxSize > end - offset) return;
    yield { type, content: offset + headerSize, end: offset + boxSize };
    offset += boxSize;
  }
}

async function findBox(file: File, start: number, end: number, type: number) {
  for await (const box of readBoxes(file, start, end)) {
    if (box.type === type) return box;
  }
}

export async function readAvifDimensions(file: File): Promise<ImageDimensions | undefined> {
  const meta = await findBox(file, 0, file.size, 0x6d657461); // meta
  if (!meta) return;
  const properties = await findBox(file, meta.content + 4, meta.end, 0x69707270); // iprp after FullBox header
  if (!properties) return;
  const container = await findBox(file, properties.content, properties.end, 0x6970636f); // ipco
  if (!container) return;

  // Extents include thumbnails and tiles. Bound the largest declared image before decode.
  let largest: ImageDimensions | undefined;
  for await (const box of readBoxes(file, container.content, container.end)) {
    if (box.type !== 0x69737065 || box.end - box.content < 12) continue; // ispe
    const dimensions = new DataView(await file.slice(box.content + 4, box.content + 12).arrayBuffer());
    const width = dimensions.getUint32(0);
    const height = dimensions.getUint32(4);
    if (!largest || width * height > largest.width * largest.height) largest = { width, height };
  }
  return largest;
}

function svgLength(value: string | null) {
  const match = value?.trim().match(/^([\d.]+)(px|pt|pc|mm|cm|in)?$/i);
  if (!match) return;
  const scale: Record<string, number> = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  return Number(match[1]) * scale[match[2]?.toLowerCase() || 'px'];
}

export async function readSvgDimensions(file: File): Promise<ImageDimensions | undefined> {
  // Inspect the SVG root without putting uploaded markup into the page DOM.
  const prefix = await file.slice(0, 64 * 1024).text();
  const start = prefix.match(/^\s*(?:(?:<\?[^?]*\?>|<!--[\s\S]*?-->)\s*)*<svg(?=\s|\/?>)(?:"[^"]*"|'[^']*'|[^'"<>])*>/i)?.[0];
  if (!start) return;
  const markup = start.trimEnd().endsWith('/>') ? start : `${start}</svg>`;
  const root = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
  if (root.namespaceURI !== 'http://www.w3.org/2000/svg' || root.localName !== 'svg') return;

  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const width = svgLength(root.getAttribute('width')) ?? viewBox?.[2] ?? 300;
  const height = svgLength(root.getAttribute('height')) ?? viewBox?.[3] ?? 150;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  return { width: Math.ceil(width), height: Math.ceil(height) };
}
