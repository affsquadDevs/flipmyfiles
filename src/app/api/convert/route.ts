import { NextRequest, NextResponse } from 'next/server';
import { convertFile } from '@/lib/conversion';
import { checkRateLimit } from '@/lib/rateLimit';
import { incrementConversions } from '@/lib/stats';
import { LIMITS } from '@/config/limits.config';
import { normalizeExtension } from '@/lib/formats';
import { getFileExtension } from '@/lib/validators';
import { readServerUpload, streamConversionDownload } from '@/lib/conversion/server-upload';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  // Rate limiting
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  const { allowed, resetIn } = checkRateLimit(ip, LIMITS.rateLimitPerMinute);

  if (!allowed) {
    return NextResponse.json(
      { error: `Rate limit exceeded. Try again in ${Math.ceil(resetIn / 1000)} seconds.` },
      { status: 429 }
    );
  }

  try {
    const upload = await readServerUpload(request);
    if (upload instanceof Response) return upload;
    const { file, formData } = upload;
    const outputFormat = formData.get('outputFormat');
    const optionsStr = formData.get('options');
    if (typeof outputFormat !== 'string' || !outputFormat) {
      return NextResponse.json({ error: 'No output format specified' }, { status: 400 });
    }

    // Detect input format from filename
    const inputFormat = normalizeExtension(getFileExtension(file.name));
    if (!inputFormat) {
      return NextResponse.json({ error: 'Could not detect input format' }, { status: 400 });
    }

    // Parse options
    let options = {};
    if (typeof optionsStr === 'string' && optionsStr) {
      try {
        const parsed = JSON.parse(optionsStr);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) options = parsed;
      } catch {
        // ignore invalid options
      }
    }

    // Convert file
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const result = await convertFile(buffer, inputFormat, outputFormat, file.name, options);

    incrementConversions();

    // Return the converted file
    return streamConversionDownload(result.buffer, result.mimeType, result.filename);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Conversion failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
