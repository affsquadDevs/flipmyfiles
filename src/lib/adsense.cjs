/** @param {NodeJS.ProcessEnv} env */
function isAdSenseBuildEnabled(env) {
  return (
    env.NODE_ENV === 'production' &&
    env.VERCEL === '1' &&
    env.VERCEL_ENV === 'production' &&
    env.VERCEL_TARGET_ENV === 'production' &&
    env.VERCEL_PROJECT_ID === 'prj_uiXu1VJHDGt0VLvlvMj7JejIyqOH' &&
    env.VERCEL_PROJECT_NAME === 'flipmyfiles-necm'
  );
}

// Vercel aliases share the prerendered HTML. The verified www domain redirects to the apex.
const adSenseLoader = `(() => {
  if (window.location.origin !== 'https://flipmyfiles.com') return;

  const preconnect = document.createElement('link');
  preconnect.rel = 'preconnect';
  preconnect.href = 'https://pagead2.googlesyndication.com';
  preconnect.crossOrigin = 'anonymous';

  const dnsPrefetch = document.createElement('link');
  dnsPrefetch.rel = 'dns-prefetch';
  dnsPrefetch.href = 'https://googleads.g.doubleclick.net';

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2980943706375055';

  document.head.append(preconnect, dnsPrefetch, script);
})();`;

exports.isAdSenseBuildEnabled = isAdSenseBuildEnabled;
exports.adSenseLoader = adSenseLoader;
