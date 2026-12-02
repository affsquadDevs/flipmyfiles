export async function shouldLoadAdSense(
  readHost: () => Promise<string | null>,
  env = process.env,
): Promise<boolean> {
  // Keep the layout prerenderable outside Vercel production. On production,
  // reading request headers makes the HTML vary per request instead of being prerendered.
  if (
    env.NODE_ENV !== 'production' ||
    env.VERCEL !== '1' ||
    env.VERCEL_ENV !== 'production' ||
    env.VERCEL_TARGET_ENV !== 'production'
  ) {
    return false;
  }

  const host = (await readHost())?.toLowerCase();
  return host === 'flipmyfiles.com' || host === 'www.flipmyfiles.com';
}
