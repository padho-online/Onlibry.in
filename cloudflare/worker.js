import renderPage from '../lib/renderx-pages.js';
import renderCurrentAffairs from '../lib/currentaffairs-public.js';
import renderSitemap from '../api/sitemap.js';
import examUpdates from '../api/exam-updates.js';
import retiredOrder from '../api/create-order.js';
import { responseAdapter } from './http.js';
import { engines } from './routes.js';
import { blogOrigin, currentAffairsOrigin, fetchPublicFixture } from './seo-fixtures.js';
import { routeFileAdmin } from './file-admin.js';

const handlers = {
  '/api/create-order': retiredOrder,
  '/api/exam-updates': examUpdates,
};
const standaloneApis = new Set([
  '/api/indexx', '/api/instagram', '/api/instagram-autodetect', '/api/instagram-autorender',
  '/api/instagram-scheduler', '/api/pdf-fetch', '/api/razorpay-webhook', '/api/sync-users',
]);
const sitemap = /^\/sitemap(?:-(pages|blogs|current-affairs|images|exams|files|categories))?\.xml$/;
const catalogPage = /^\/(?:study-file|practice\/(?:mock-test|quiz)|study\/(?:category|subject))\/[^/]+$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const query = Object.fromEntries(url.searchParams);
    const { res, response } = responseAdapter(request);
    const staging = !['onlibry.in', 'www.onlibry.in'].includes(url.hostname);
    const req = {
      method: request.method,
      headers: Object.fromEntries(request.headers),
      query,
      blogOrigin,
      currentAffairsOrigin,
      fetchPublic: fetchPublicFixture,
      async loadRenderTemplate() {
        const template = await env.ASSETS.fetch(new URL('/renderx-template.html', url));
        if (!template.ok) throw new Error('RenderX template is missing');
        return template.text();
      },
    };
    if (staging) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Content-Security-Policy', "connect-src 'self'");
    }

    function unavailable() {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(503).json({ error: 'This route is not enabled on the migration preview' });
    }

    const sitemapMatch = path.match(sitemap);
    if (!staging) return unavailable();

    if (sitemapMatch || path === '/api/sitemap') {
      if (sitemapMatch) query.section = sitemapMatch[1];
      await renderSitemap(req, res);
    } else if (path === '/api/render') {
      if (query.og === '1') return unavailable();
      if (query.engine === 'currentaffairsx') await renderCurrentAffairs(req, res);
      else await renderPage(req, res);
    } else if (Object.hasOwn(handlers, path)) {
      if (path === '/api/exam-updates' && query.feed === 'recruit') return unavailable();
      await handlers[path](req, res);
    } else if (path.startsWith('/api/file-admin/')) {
      return routeFileAdmin(request, env, {
        async verifyAdmin(input) {
          const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
          return verifyIndexXAdmin(input);
        },
      });
    } else if (Object.hasOwn(engines, path) || standaloneApis.has(path)) {
      return unavailable();
    } else if (/^\/api(?:\/|$)/.test(path)) {
      return res.status(404).json({ error: 'API route not found' });
    } else if (path === '/current-affairs' || path.startsWith('/current-affairs/')) {
      query.path = path.slice('/current-affairs'.length + 1);
      await renderCurrentAffairs(req, res);
    } else if (catalogPage.test(path) || /^\/blog\/[a-z0-9_-]+$/i.test(path)) {
      query.path = path;
      await renderPage(req, res);
    } else {
      if (/\.[a-z0-9]+$/i.test(path)) return res.status(404).send('Not found');
      const template = await env.ASSETS.fetch(new URL('/renderx-template.html', url));
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(404).send(template.body);
    }
    return response();
  },
};
