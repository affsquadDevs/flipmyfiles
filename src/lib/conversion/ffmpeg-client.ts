import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

let coreAssets: Promise<[string, string]> | undefined;
let sharedFFmpeg: Promise<FFmpeg> | undefined;

async function fetchCoreAsset(url: string, type: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load the FFmpeg engine (HTTP ${response.status}). Please try again.`);
  }
  return new Blob([await response.blob()], { type });
}

async function createFFmpeg(): Promise<FFmpeg> {
  const baseURL = `${window.location.origin}/ffmpeg`;
  // Keep the downloaded assets available for fresh workers within this page.
  coreAssets ??= Promise.all([
    fetchCoreAsset(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    fetchCoreAsset(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
  ])
    .then(([js, wasm]): [string, string] => [URL.createObjectURL(js), URL.createObjectURL(wasm)])
    .catch((error) => {
      coreAssets = undefined;
      throw error;
    });
  const [coreURL, wasmURL] = await coreAssets;
  const ffmpeg = new FFmpeg();

  try {
    await ffmpeg.load({
      classWorkerURL: `${baseURL}/ffmpeg-worker.js`,
      coreURL,
      wasmURL,
    });
    return ffmpeg;
  } catch (error) {
    ffmpeg.terminate();
    throw error;
  }
}

export function getFFmpeg(): Promise<FFmpeg> {
  sharedFFmpeg ??= createFFmpeg().catch((error) => {
    sharedFFmpeg = undefined;
    throw error;
  });
  return sharedFFmpeg;
}

export interface FFmpegConversionOptions {
  videoBitrate?: string;
  audioBitrate?: string;
  resolution?: string;
  frameRate?: number;
  mute?: boolean;
  sampleRate?: number;
  channels?: number;
  normalize?: boolean;
}

function getExtension(format: string): string {
  const map: Record<string, string> = {
    mp3: 'mp3', wav: 'wav', ogg: 'ogg', flac: 'flac', aac: 'aac',
    wma: 'wma', m4a: 'm4a',
    mp4: 'mp4', avi: 'avi', mov: 'mov', mkv: 'mkv', webm: 'webm',
    flv: 'flv', wmv: 'wmv', gif: 'gif',
  };
  return map[format.toLowerCase()] || format.toLowerCase();
}

function buildVideoArgs(
  inputFile: string,
  outputFile: string,
  inputFormat: string,
  outputFormat: string,
  options: FFmpegConversionOptions
): string[] {
  const args: string[] = ['-i', inputFile];
  const outLower = outputFormat.toLowerCase();
  const inLower = inputFormat.toLowerCase();

  // Video-to-audio extraction (e.g. MP4 -> MP3)
  const audioFormats = ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a'];
  const videoFormats = ['mp4', 'avi', 'mov', 'mkv', 'webm', 'flv', 'wmv'];

  const isInputVideo = videoFormats.includes(inLower);
  const isOutputAudio = audioFormats.includes(outLower);
  const isOutputVideo = videoFormats.includes(outLower) || outLower === 'gif';

  if (isInputVideo && isOutputAudio) {
    // Extract audio from video
    args.push('-vn'); // No video
    if (options.audioBitrate) args.push('-b:a', options.audioBitrate);
    if (options.sampleRate) args.push('-ar', String(options.sampleRate));
    if (options.channels) args.push('-ac', String(options.channels));

    // Format-specific codecs
    if (outLower === 'mp3') {
      args.push('-codec:a', 'libmp3lame');
      if (!options.audioBitrate) args.push('-b:a', '192k');
    } else if (outLower === 'ogg') {
      args.push('-codec:a', 'libvorbis');
    } else if (outLower === 'flac') {
      args.push('-codec:a', 'flac');
    } else if (outLower === 'aac' || outLower === 'm4a') {
      args.push('-codec:a', 'aac');
      if (!options.audioBitrate) args.push('-b:a', '192k');
    }
  } else if (isOutputVideo && outLower !== 'gif') {
    // Video-to-video conversion
    if (options.resolution && outLower !== 'mp4') {
      args.push('-s', options.resolution);
    }
    if (options.videoBitrate) {
      args.push('-b:v', options.videoBitrate);
    }
    if (options.frameRate) {
      args.push('-r', String(options.frameRate));
    }
    if (options.mute) {
      args.push('-an');
    } else {
      if (options.audioBitrate) args.push('-b:a', options.audioBitrate);
    }

    // Output format-specific settings
    if (outLower === 'mp4') {
      // Use a pixel format broadly supported by MP4 players. 4:2:0
      // needs even dimensions, so pad odd-width or odd-height frames.
      const filters = ['pad=ceil(iw/2)*2:ceil(ih/2)*2'];
      if (options.resolution) filters.unshift(`scale=${options.resolution.replace('x', ':')}`);
      args.push('-vf', filters.join(','), '-pix_fmt', 'yuv420p', '-codec:v', 'libx264', '-preset', 'fast', '-movflags', '+faststart');
      if (!options.mute) args.push('-codec:a', 'aac');
    } else if (outLower === 'webm') {
      args.push('-codec:v', 'libvpx', '-codec:a', 'libvorbis');
    } else if (outLower === 'avi') {
      args.push('-codec:v', 'mpeg4');
    }
  } else if (outLower === 'gif') {
    // Video to GIF
    args.push(
      '-vf', 'fps=10,scale=480:-1:flags=lanczos',
      '-t', '10' // Max 10 seconds for GIF
    );
  } else {
    // Audio-to-audio conversion
    if (options.audioBitrate) args.push('-b:a', options.audioBitrate);
    if (options.sampleRate) args.push('-ar', String(options.sampleRate));
    if (options.channels) args.push('-ac', String(options.channels));

    if (outLower === 'mp3') {
      args.push('-codec:a', 'libmp3lame');
      if (!options.audioBitrate) args.push('-b:a', '192k');
    } else if (outLower === 'ogg') {
      args.push('-codec:a', 'libvorbis');
    } else if (outLower === 'flac') {
      args.push('-codec:a', 'flac');
    } else if (outLower === 'aac' || outLower === 'm4a') {
      args.push('-codec:a', 'aac');
    } else if (outLower === 'wav') {
      args.push('-codec:a', 'pcm_s16le');
    }
  }

  args.push(outputFile);
  return args;
}

export async function convertMediaClientSide(
  file: File,
  outputFormat: string,
  options: FFmpegConversionOptions = {},
  onProgress?: (progress: number) => void
): Promise<{ blob: Blob; filename: string }> {
  const inputExt = getExtension(file.name.split('.').pop() || '');
  const outputExt = getExtension(outputFormat);
  const inputFile = `input.${inputExt}`;
  const outputFile = `output.${outputExt}`;
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const filename = `${baseName}.${outputExt}`;

  // Determine MIME type
  const mimeMap: Record<string, string> = {
    mp4: 'video/mp4', avi: 'video/x-msvideo', mov: 'video/quicktime',
    mkv: 'video/x-matroska', webm: 'video/webm', flv: 'video/x-flv',
    wmv: 'video/x-ms-wmv', gif: 'image/gif',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    flac: 'audio/flac', aac: 'audio/aac', m4a: 'audio/mp4',
    wma: 'audio/x-ms-wma',
  };

  // A fresh worker isolates each job and releases its WASM heap and files
  // even when a conversion fails.
  const ff = await createFFmpeg();
  try {
    if (onProgress) {
      ff.on('progress', ({ progress }) => {
        onProgress(Math.round(Math.min(1, Math.max(0, progress)) * 100));
      });
    }

    await ff.writeFile(inputFile, await fetchFile(file));
    const args = buildVideoArgs(inputFile, outputFile, inputExt, outputFormat, options);
    const exitCode = await ff.exec(args);
    if (exitCode !== 0) {
      throw new Error('FFmpeg conversion failed. The file may be corrupted or the format is not supported.');
    }

    const data = await ff.readFile(outputFile);
    const blob = new Blob([data as BlobPart], { type: mimeMap[outputExt] || 'application/octet-stream' });
    return { blob, filename };
  } finally {
    ff.terminate();
  }
}
