import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldLoadAdSense } from '../src/lib/adsense.ts';

const production = {
  NODE_ENV: 'production',
  VERCEL: '1',
  VERCEL_ENV: 'production',
  VERCEL_TARGET_ENV: 'production',
};

test('only the exact verified hostnames load AdSense on Vercel production', async () => {
  for (const host of ['flipmyfiles.com', 'www.flipmyfiles.com', 'FLIPMYFILES.COM']) {
    assert.equal(await shouldLoadAdSense(async () => host, production), true, host);
  }

  for (const host of [
    null,
    'localhost',
    '127.0.0.1:3000',
    '[::1]:3000',
    'staging.flipmyfiles.com',
    'flipmyfiles-necm-git-main-eleuhas-projects.vercel.app',
    'flipmyfiles.com.example.org',
    'www.flipmyfiles.com:3000',
    'flipmyfiles.com, example.org',
  ]) {
    assert.equal(await shouldLoadAdSense(async () => host, production), false, String(host));
  }
});

test('other environments fail closed without reading request headers', async () => {
  const unexpectedHostRead = async () => assert.fail('Read the request host outside production');

  for (const env of [
    {},
    { NODE_ENV: 'production' },
    { ...production, NODE_ENV: 'development' },
    { ...production, VERCEL: undefined },
    { ...production, VERCEL_ENV: undefined },
    { ...production, VERCEL_TARGET_ENV: undefined },
    { ...production, VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'preview' },
    { ...production, VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'staging' },
  ]) {
    assert.equal(await shouldLoadAdSense(unexpectedHostRead, env), false, JSON.stringify(env));
  }
});
