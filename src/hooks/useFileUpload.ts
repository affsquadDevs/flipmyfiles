'use client';

import { useState, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { validateFile, getFileExtension, formatFileSize } from '@/lib/validators';
import { normalizeExtension } from '@/lib/formats';
import { getConversionFileLimit } from '@/lib/conversion/processing';

export type UploadState =
  | 'idle'
  | 'dragging'
  | 'file-selected'
  | 'invalid'
  | 'converting'
  | 'completed'
  | 'error';

export interface UploadedFile {
  file: File;
  name: string;
  size: number;
  sizeFormatted: string;
  extension: string;
  format: string;
}

export function useFileUpload({ from, to }: { from?: string; to?: string } = {}) {
  const t = useTranslations('common');
  const [state, setState] = useState<UploadState>('idle');
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const processFile = useCallback((file: File) => {
    const extension = normalizeExtension(getFileExtension(file.name));
    if (from && extension !== normalizeExtension(from)) {
      setState('invalid');
      setError(t('fileTypeMismatch', { format: from }));
      setUploadedFile(null);
      return;
    }

    const limit = getConversionFileLimit(extension, to);
    const validation = validateFile(file);
    const tooLarge = file.size > limit.size;
    if (tooLarge || !validation.valid) {
      setState('invalid');
      setError(tooLarge ? t('fileTooLarge', { limit: limit.label }) : validation.error || 'Invalid file');
      setUploadedFile(null);
      return;
    }

    setUploadedFile({
      file,
      name: file.name,
      size: file.size,
      sizeFormatted: formatFileSize(file.size),
      extension,
      format: extension.toUpperCase(),
    });
    setState('file-selected');
    setError(null);
  }, [from, to, t]);

  const handleFiles = useCallback((files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;
    processFile(fileArray[0]);
  }, [processFile]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setState('idle');

    const files = e.dataTransfer.files;
    handleFiles(files);
  }, [handleFiles]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setState('dragging');
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setState(uploadedFile ? 'file-selected' : 'idle');
  }, [uploadedFile]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) handleFiles(files);
  }, [handleFiles]);

  const reset = useCallback(() => {
    setState('idle');
    setUploadedFile(null);
    setError(null);
  }, []);

  const setConverting = useCallback(() => setState('converting'), []);
  const setCompleted = useCallback(() => setState('completed'), []);
  const setErrorState = useCallback((msg: string) => {
    setState('error');
    setError(msg);
  }, []);

  return {
    state,
    uploadedFile,
    error,
    handleDrop,
    handleDragOver,
    handleDragLeave,
    handleInputChange,
    reset,
    setConverting,
    setCompleted,
    setErrorState,
  };
}
