'use client';

import { useState, useCallback } from 'react';
import { ConversionOptions } from '@/types/formats';
import { convertFileForDownload } from '@/lib/conversion/client';

interface ConversionResult {
  blob: Blob;
  filename: string;
  size: number;
}

export function useConversion() {
  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMessage, setLoadingMessage] = useState<string>('');

  const convert = useCallback(async (
    file: File,
    outputFormat: string,
    options: ConversionOptions = {}
  ) => {
    setIsConverting(true);
    setProgress(0);
    setError(null);
    setResult(null);
    setLoadingMessage('');

    try {
      const { blob, filename } = await convertFileForDownload(file, outputFormat, options, (value, message) => {
        setProgress(value);
        if (message) setLoadingMessage(message);
      });
      setProgress(100);
      setResult({ blob, filename, size: blob.size });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed');
    } finally {
      setIsConverting(false);
      setLoadingMessage('');
    }
  }, []);

  const download = useCallback(() => {
    if (!result) return;
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [result]);

  const reset = useCallback(() => {
    setIsConverting(false);
    setProgress(0);
    setResult(null);
    setError(null);
    setLoadingMessage('');
  }, []);

  return {
    isConverting,
    progress,
    result,
    error,
    loadingMessage,
    convert,
    download,
    reset,
  };
}
