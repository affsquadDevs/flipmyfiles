import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';
import { routing } from './src/i18n/routing';
import { isAdSenseBuildEnabled } from './src/lib/adsense.cjs';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  env: {
    ADSENSE_BUILD_ENABLED: String(isAdSenseBuildEnabled(process.env)),
  },
  turbopack: {
    resolveAlias: {
      // The ESM entry's dynamic worker URL fails Turbopack resolution.
      // The prebuilt browser entry can load our public worker URL directly.
      '@ffmpeg/ffmpeg': { browser: './node_modules/@ffmpeg/ffmpeg/dist/umd/ffmpeg.js' },
    },
  },
  async redirects() {
    return [
      // Root → English home
      { source: '/',                 destination: '/en',               permanent: true },
      // Old English paths without locale prefix → /en/...
      { source: '/blog',             destination: '/en/blog',          permanent: true },
      { source: '/blog/:slug([^.]+)', destination: '/en/blog/:slug',    permanent: true },
      { source: '/tools',            destination: '/en/tools',         permanent: true },
      { source: '/tools/:cat',       destination: '/en/tools/:cat',    permanent: true },
      { source: '/convert',          destination: '/en/tools',         permanent: true },
      { source: `/:locale(${routing.locales.join('|')})/convert`, destination: '/:locale/tools', permanent: true },
      { source: '/convert/:slug',    destination: '/en/convert/:slug', permanent: true },
      { source: '/about',            destination: '/en/about',         permanent: true },
      { source: '/contact',          destination: '/en/contact',       permanent: true },
      { source: '/how-it-works',     destination: '/en/how-it-works',  permanent: true },
      { source: '/privacy-policy',   destination: '/en/privacy-policy',permanent: true },
      { source: '/terms-of-service', destination: '/en/terms-of-service', permanent: true },
      { source: '/privacy',          destination: '/en/privacy-policy',permanent: true },
      { source: '/terms',            destination: '/en/terms-of-service', permanent: true },
    ];
  },
  async headers() {
    // The bundled single-threaded FFmpeg core runs without cross-origin isolation.
    // COEP would block third-party frames that do not opt into embedding.
    // Baseline security/trust headers applied site-wide. Deliberately NO CSP and
    // NO Permissions-Policy restriction on ad-related features (e.g. browsing-topics),
    // so Google Tag Manager and AdSense keep working.
    const securityHeaders = [
      { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
      { key: 'X-Content-Type-Options',    value: 'nosniff' },
      { key: 'X-Frame-Options',           value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy',           value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy',        value: 'camera=(), microphone=(), geolocation=()' },
    ];
    return [{ source: '/(.*)', headers: securityHeaders }];
  },
  // Externalize packages that have optional deps not available in browser/Vercel
  serverExternalPackages: ['archiver', 'unzipper'],
};

export default withNextIntl(nextConfig);
