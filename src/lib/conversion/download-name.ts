export function attachmentHeader(filename: string): string {
  const name = filename.toWellFormed().replace(/[\x00-\x1f\x7f/\\]/g, '_') || 'download';
  const fallback = name.replace(/[^\x20-\x7e]|[";%]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, char =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function filenameFromAttachment(header: string | null, fallback: string): string {
  const encoded = header?.match(/(?:^|;)\s*filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // Older servers can still provide the plain filename.
    }
  }
  return header?.match(/(?:^|;)\s*filename="?([^";\n]+)"?/i)?.[1].trim() || fallback;
}
