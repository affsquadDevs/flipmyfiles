import { LIMITS } from '@/config/limits.config';

const MiB = 1024 * 1024;
const standard = {
  fileSize: LIMITS.serverConversionThreshold,
  fileSizeLabel: LIMITS.serverConversionThresholdLabel,
  multipartSize: 4_500_000,
};
const large = {
  fileSize: 19 * MiB,
  fileSizeLabel: '19 MiB',
  multipartSize: 20 * MiB,
};

export function getServerUploadLimits() {
  // Vercel caps the entire request, so reserve 1 MiB for multipart overhead.
  return process.env.VERCEL_SUPPORT_LARGE_REQUEST_BODY === '1' ? large : standard;
}
