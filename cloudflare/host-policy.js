import { noIndex, securityHeaders, stagingConnectSrc } from './routes.js';

export const previewRobots = 'User-agent: *\nDisallow: /\n';

export function isStagingHost(hostname) {
  return !['onlibry.in', 'www.onlibry.in'].includes(String(hostname).toLowerCase());
}

export function isNoIndexPath(pathname) {
  if (/^\/books\/[^/]+\/read(?:\/|$)/.test(pathname)) return true;
  return noIndex.some((rule) => {
    if (rule.endsWith('/*')) {
      const prefix = rule.slice(0, -2);
      return pathname === prefix || pathname.startsWith(`${prefix}/`);
    }
    return pathname === rule;
  });
}

export function withHostHeaders(response, hostname, pathname) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);

  if (isStagingHost(hostname)) {
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    headers.set('Content-Security-Policy', `connect-src ${stagingConnectSrc}`);
  } else if (isNoIndexPath(pathname)) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
