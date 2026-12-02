import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { adSenseLoader, isAdSenseBuildEnabled } from '../src/lib/adsense.cjs';

const production = {
  NODE_ENV: 'production',
  VERCEL: '1',
  VERCEL_ENV: 'production',
  VERCEL_TARGET_ENV: 'production',
  VERCEL_PROJECT_ID: 'prj_uiXu1VJHDGt0VLvlvMj7JejIyqOH',
  VERCEL_PROJECT_NAME: 'flipmyfiles-necm',
};

test('only the hosted production build for the verified project enables AdSense', () => {
  assert.equal(isAdSenseBuildEnabled(production), true);

  for (const key of Object.keys(production)) {
    assert.equal(isAdSenseBuildEnabled({ ...production, [key]: undefined }), false, key);
  }

  for (const env of [
    { NODE_ENV: 'production' },
    { ...production, NODE_ENV: 'development' },
    { ...production, VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'preview' },
    { ...production, VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'staging' },
    { ...production, VERCEL_TARGET_ENV: 'staging' },
    { ...production, VERCEL_PROJECT_NAME: 'flipmyfiles' },
    { ...production, VERCEL_PROJECT_ID: 'prj_GuWgLn5x9OMdV18KEY28eeYgMe5R' },
  ]) {
    assert.equal(isAdSenseBuildEnabled(env), false, JSON.stringify(env));
  }
});

test('the initial head loader creates the original AdSense elements only on the exact HTTPS apex', () => {
  const canonical = 'https://flipmyfiles.com';
  const expected = [
    { tag: 'link', rel: 'preconnect', href: 'https://pagead2.googlesyndication.com', crossOrigin: 'anonymous' },
    { tag: 'link', rel: 'dns-prefetch', href: 'https://googleads.g.doubleclick.net' },
    {
      tag: 'script',
      async: true,
      crossOrigin: 'anonymous',
      src: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2980943706375055',
    },
  ];

  for (const origin of [
    canonical,
    'http://flipmyfiles.com',
    'https://flipmyfiles.com:3000',
    'https://flipmyfiles.com.',
    'https://www.flipmyfiles.com',
    'https://flipmyfiles.com.example.org',
    'https://staging.flipmyfiles.com',
    'https://flipmyfiles.vercel.app',
    'https://flipmyfiles-necm-git-main-eleuhas-projects.vercel.app',
    'https://flipmyfiles-necm-rk09vduwu-eleuhas-projects.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
  ]) {
    const inserted = [];
    runInNewContext(adSenseLoader, {
      window: { location: { origin } },
      document: {
        createElement(tag) {
          assert.equal(origin, canonical, `Unexpected element on ${origin}`);
          return { tag };
        },
        head: { append: (...elements) => inserted.push(...elements) },
      },
    });
    assert.deepEqual(inserted, origin === canonical ? expected : [], origin);
  }
});
