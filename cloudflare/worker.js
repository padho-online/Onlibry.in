import renderPage from '../lib/renderx-pages.js';
import renderCurrentAffairs from '../lib/currentaffairs-public.js';
import renderSitemap from '../api/sitemap.js';
import examUpdates from '../api/exam-updates.js';
import retiredOrder from '../api/create-order.js';
import { responseAdapter } from './http.js';
import { blogOrigin, currentAffairsOrigin, fetchPublicFixture } from './seo-fixtures.js';
import { routeFileAdmin } from './file-admin.js';
import { renderStagedOg } from './blog-og.js';
import { processRazorpayWebhook, readWebhookBody } from '../lib/razorpay-webhook.js';
import { withRenderSession } from './render-session.js';
import { drainCoverQueue, queueCoverImage } from './cover-queue.js';
import { timingSafeEqual } from 'node:crypto';
import { invokeLegacyRead, legacyApi } from './legacy-api.js';

const handlers = {
  '/api/create-order': retiredOrder,
  '/api/exam-updates': examUpdates,
};
const sitemap = /^\/sitemap(?:-(pages|blogs|current-affairs|images|exams|files|categories))?\.xml$/;
const catalogPage = /^\/(?:study-file|practice\/(?:mock-test|quiz)|study\/(?:category|subject))\/[^/]+$/;
const subscriptionReads = new Set(['public_settings', 'plans', 'packages', 'benefits', 'my_subscriptions',
  'my_purchases', 'my_notifications', 'unlock_options', 'evaluate_access', 'file_delivery']);

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const query = Object.fromEntries(url.searchParams);
    const { res, response } = responseAdapter(request);
    const staging = !['onlibry.in', 'www.onlibry.in'].includes(url.hostname);
    const isolatedPreview = env.ONLIBRY_READ_ONLY_PREVIEW === 'true' && env.ONLIBRY_DEPLOYMENT_ENV === 'preview' && Boolean(env.FIREBASE_PRIVATE_KEY);
    const req = {
      method: request.method,
      url: url.pathname + url.search,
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
      if (query.og === '1') return renderStagedOg(request, env, context, query, res, queueCoverImage);
      if (query.engine === 'currentaffairsx') await renderCurrentAffairs(req, res);
      else await renderPage(req, res);
    } else if (path === '/api/render-queue') {
      res.setHeader('Cache-Control', 'private, no-store');
      if (request.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const supplied = Buffer.from(request.headers.get('X-Render-Queue-Secret') || '');
      const expected = Buffer.from(env.RENDER_QUEUE_SECRET || '');
      if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return res.status(401).json({ error: 'Queue authorization required' });
      }
      try {
        return res.json(await drainCoverQueue(env));
      } catch (error) {
        if (error?.code === 'BROWSER_CAPACITY') return res.status(202).json({ deferred: true, retryAt: error.retryAt });
        return res.status(503).json({ error: 'Queue unavailable' });
      }
    } else if (Object.hasOwn(handlers, path)) {
      if (path === '/api/exam-updates' && query.feed === 'recruit') return unavailable();
      await handlers[path](req, res);
    } else if (path === '/api/razorpay-webhook') {
      if (request.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
      }
      return processRazorpayWebhook({
        body: await readWebhookBody(request.body),
        signature: request.headers.get('x-razorpay-signature'),
        secret: env.PREVIEW_WEBHOOK_FIXTURE_SECRET,
      }, res);
    } else if (path === '/api/instagram-autorender') {
      if (!isolatedPreview || request.method !== 'GET') return unavailable();
      const { default: autorender } = await import('../api/instagram-autorender.js');
      await withRenderSession(() => autorender(req, res));
    } else if (path === '/api/subscriptionx' || path === '/api/loggerx') {
      if (!isolatedPreview || !env.SUBSCRIPTION_GATEWAY_SECRET) return unavailable();
      if (!['GET', 'POST'].includes(request.method)) return res.status(405).json({ error: 'Method not allowed' });
      if (request.method === 'POST') {
        try {
          const body = await readWebhookBody(request.body);
          if (body === null) return res.status(413).json({ error: 'Request too large' });
          req.body = JSON.parse(body.toString('utf8'));
        } catch {
          return res.status(400).json({ error: 'Invalid JSON body' });
        }
      }
      if (!subscriptionReads.has(query.action || req.body?.action)) return unavailable();
      const { default: subscription } = await import('../lib/subscriptionx-core.js');
      await subscription(req, res);
    } else if (path.startsWith('/api/file-admin/')) {
      return routeFileAdmin(request, env, {
        async verifyAdmin(input) {
          const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
          return verifyIndexXAdmin(input);
        },
      });
    } else if (legacyApi(path)) {
      // Protected legacy reads can be enabled with isolated staging accounts.
      // Publishing, checkout, synchronization and other writes stay disconnected.
      if (!isolatedPreview || request.method !== 'GET') return unavailable();
      await invokeLegacyRead(path, req, res, legacyApi(path));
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
