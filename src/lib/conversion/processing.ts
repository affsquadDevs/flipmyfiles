import { LIMITS } from '@/config/limits.config';
import { detectCategory, getCompatibleOutputFormats, normalizeExtension } from '@/lib/formats';

const browserImages = new Set(['jpg', 'png', 'webp']);

export function supportsBrowserMediaConversion(from: string, to: string): boolean {
  const input = detectCategory(from);
  const output = detectCategory(to);

  return (input === 'video' && (output === 'video' || to.toLowerCase() === 'gif')) ||
    (output === 'audio' && (input === 'audio' || input === 'video'));
}

export function supportsLargeBrowserImage(from: string, to: string): boolean {
  const input = normalizeExtension(from);
  const output = normalizeExtension(to);
  return input !== output && browserImages.has(input) && browserImages.has(output);
}

export function getConversionFileLimit(from: string, to?: string) {
  const input = normalizeExtension(from);
  const outputs = to ? [to] : getCompatibleOutputFormats(input);
  const canProcessLocally = outputs.some(output =>
    supportsBrowserMediaConversion(input, output) || supportsLargeBrowserImage(input, output)
  );

  return canProcessLocally
    ? { size: LIMITS.maxBrowserFileSize, label: LIMITS.maxBrowserFileSizeLabel }
    : { size: LIMITS.maxServerFileSize, label: LIMITS.maxServerFileSizeLabel };
}
