import { BlobReader, BlobWriter, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { extract, pack, type TarImportCandidate } from 'it-tar';
import { LIMITS } from '@/config/limits.config';

type ArchiveEntry = {
  name: string;
  directory: boolean;
  content: Blob;
  modified?: Date;
};

const zipOptions = { useWebWorkers: false };

function assertArchiveSize(size: number) {
  if (size > LIMITS.maxBrowserFileSize) {
    throw new Error(`The archive expands beyond ${LIMITS.maxBrowserFileSizeLabel}.`);
  }
}

function entryName(name: string): string {
  const path = name.replaceAll('\\', '/');
  if (path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..') || path.includes('\0')) {
    throw new Error('The archive contains a file path outside its root folder.');
  }
  return path.split('/').filter(part => part && part !== '.').join('/');
}

function asBlobPart(data: Uint8Array): Uint8Array<ArrayBuffer> {
  return data.buffer instanceof ArrayBuffer ? data as Uint8Array<ArrayBuffer> : Uint8Array.from(data);
}

async function* readStream(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

function streamEntries(source: AsyncGenerator<Uint8Array>) {
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const { done, value } = await source.next();
      if (done) controller.close();
      else controller.enqueue(asBlobPart(value));
    },
    async cancel() {
      await source.return(undefined);
    },
  });
}

async function* readZip(archive: Blob): AsyncGenerator<ArchiveEntry> {
  const reader = new ZipReader(new BlobReader(archive), zipOptions);
  let processed = 0;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      const name = entryName(entry.filename);
      if (!name) continue;

      const parts: BlobPart[] = [];
      if (!entry.directory) {
        assertArchiveSize(processed + entry.uncompressedSize);
        await entry.getData(new WritableStream<Uint8Array>({
          write(data) {
            processed += data.byteLength;
            assertArchiveSize(processed);
            parts.push(asBlobPart(data));
          },
        }), { checkSignature: true });
      }

      yield { name, directory: entry.directory, content: new Blob(parts), modified: entry.lastModDate };
    }
  } finally {
    await reader.close();
  }
}

async function* readTar(archive: Blob): AsyncGenerator<ArchiveEntry> {
  for await (const { header, body } of extract()(readStream(archive.stream()))) {
    const name = entryName(header.name);
    const directory = header.type === 'directory';
    const regular = header.type === 'file' || header.type === 'contiguous-file' || !header.type;
    const parts: BlobPart[] = [];
    for await (const data of body) {
      if (name && regular) parts.push(asBlobPart(data));
    }
    if (name && (regular || directory)) {
      yield { name, directory, content: new Blob(parts), modified: header.mtime };
    }
  }
}

async function looksLikeTar(file: Blob) {
  const header = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  if (header.length !== 512) return false;
  if (header.every(value => value === 0)) return file.size >= 1024;
  const checksum = Number.parseInt(new TextDecoder().decode(header.subarray(148, 156)), 8);
  const sum = header.reduce((total, byte, index) => total + (index >= 148 && index < 156 ? 32 : byte), 0);
  return checksum === sum;
}

async function uncompressGzip(file: Blob): Promise<Blob> {
  const parts: BlobPart[] = [];
  let size = 0;
  for await (const data of readStream(file.stream().pipeThrough(new DecompressionStream('gzip')))) {
    size += data.byteLength;
    assertArchiveSize(size);
    parts.push(asBlobPart(data));
  }
  return new Blob(parts);
}

async function* packEntries(entries: AsyncIterable<ArchiveEntry>): AsyncGenerator<TarImportCandidate> {
  for await (const { name, directory, content, modified } of entries) {
    yield {
      header: { name, type: directory ? 'directory' : 'file', size: content.size, mtime: modified },
      body: directory ? undefined : readStream(content.stream()),
    };
  }
}

async function writeZip(entries: AsyncIterable<ArchiveEntry>): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), zipOptions);
  for await (const { name, directory, content, modified } of entries) {
    await writer.add(directory ? `${name}/` : name, directory ? undefined : new BlobReader(content), {
      directory,
      lastModDate: modified,
    });
  }
  return writer.close();
}

export async function convertPortableArchive(
  file: Blob,
  input: string,
  output: string,
  originalName: string,
): Promise<{ blob: Blob; filename: string }> {
  const base = originalName.replace(/\.[^.]+$/, '') || 'archive';
  const filename = `${base}.${output}`;

  if (input === 'zip' || (input === 'tar' && output === 'gz')) {
    if (input === 'tar' && !await looksLikeTar(file)) throw new Error('Could not read the TAR archive.');
    const tar = input === 'zip' ? streamEntries(pack()(packEntries(readZip(file)))) : file.stream();
    const stream = output === 'gz' ? tar.pipeThrough(new CompressionStream('gzip')) : tar;
    const mimeType = output === 'gz' ? 'application/gzip' : 'application/x-tar';
    return { blob: await new Response(stream, { headers: { 'Content-Type': mimeType } }).blob(), filename };
  }

  if (input === 'tar' && !await looksLikeTar(file)) throw new Error('Could not read the TAR archive.');
  const uncompressed = input === 'gz' ? await uncompressGzip(file) : file;
  if (input === 'gz' && !await looksLikeTar(uncompressed)) {
    const writer = new ZipWriter(new BlobWriter('application/zip'), zipOptions);
    await writer.add(entryName(base) || 'file', new BlobReader(uncompressed));
    return { blob: await writer.close(), filename };
  }

  return { blob: await writeZip(readTar(uncompressed)), filename };
}
