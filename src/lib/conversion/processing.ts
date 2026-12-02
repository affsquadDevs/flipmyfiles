import { LIMITS } from '@/config/limits.config';
import { detectCategory, getCompatibleOutputFormats, normalizeExtension } from '@/lib/formats';

const browserImageInputs = new Set(['jpg', 'png', 'webp', 'gif', 'bmp', 'tiff', 'avif', 'svg', 'heic']);
const browserImageOutputs = new Set(['jpg', 'png', 'webp', 'bmp', 'tiff', 'ico', 'avif']);
const browserArchives = new Set(['zip:tar', 'zip:gz', 'tar:zip', 'tar:gz', 'gz:zip']);
const browserDocuments = new Set([
  'docx:pdf', 'docx:txt', 'csv:xlsx', 'xlsx:csv', 'txt:pdf', 'epub:pdf', 'epub:txt',
]);

export function supportsBrowserMediaConversion(from: string, to: string): boolean {
  const input = detectCategory(from);
  const output = detectCategory(to);

  return (input === 'video' && (output === 'video' || to.toLowerCase() === 'gif')) ||
    (output === 'audio' && (input === 'audio' || input === 'video'));
}

export function supportsLargeBrowserImage(from: string, to: string): boolean {
  const input = normalizeExtension(from);
  const output = normalizeExtension(to);
  return input !== output && browserImageInputs.has(input) && browserImageOutputs.has(output);
}

export function supportsLargeBrowserArchive(from: string, to: string): boolean {
  return browserArchives.has(`${normalizeExtension(from)}:${normalizeExtension(to)}`);
}

export function supportsLargeBrowserDocument(from: string, to: string): boolean {
  return browserDocuments.has(`${normalizeExtension(from)}:${normalizeExtension(to)}`);
}

export function getConversionFileLimit(from: string, to?: string) {
  const input = normalizeExtension(from);
  const outputs = to ? [to] : getCompatibleOutputFormats(input);
  const canProcessLocally = outputs.some(output =>
    supportsBrowserMediaConversion(input, output) ||
    supportsLargeBrowserImage(input, output) ||
    supportsLargeBrowserArchive(input, output)
  );

  if (canProcessLocally) {
    return { size: LIMITS.maxBrowserFileSize, label: LIMITS.maxBrowserFileSizeLabel };
  }
  if (outputs.some(output => supportsLargeBrowserDocument(input, output))) {
    return { size: LIMITS.maxBrowserDocumentFileSize, label: LIMITS.maxBrowserDocumentFileSizeLabel };
  }
  return { size: LIMITS.serverConversionThreshold, label: LIMITS.serverConversionThresholdLabel };
}
