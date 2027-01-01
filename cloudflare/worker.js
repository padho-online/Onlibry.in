import { hasRequestBody, parseLegacyBody, readRequestBodyText, responseAdapter } from './http.js';
import { publicOrigins } from './public-origins.js';
import { routeFileAdmin } from './file-admin.js';
import { isSpaRoute, stagingConnectSrc } from './routes.js';
import { isStagingHost, previewRobots, withHostHeaders } from './host-policy.js';
import { timingSafeEqual } from 'node:crypto';
import { apiRefusal, blogAuthorPrefix, fileAdminPrefix, gatewayPaths, legacyPaths } from './api-policy.js';
import { withUpstreams } from './upstreams.js';

const sitemap = /^\/sitemap(?:-(pages|blogs|current-affairs|images|exams|files|categories|books|exam-updates))?\.xml$/;
const bookSeoPath = /^\/books(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/;
const catalogPage = /^\/(?:study-file|practice\/(?:mock-test|quiz)|study\/(?:category|subject))\/[^/]+$/;

export default {
  async fetch(request, env, context) {
    // Route same-account backend hosts through service bindings; see upstreams.js.
    const url = new URL(request.url);
    const isApi = /^\/api(?:\/|$)/.test(url.pathname);
    const suppliedId = request.headers.get('X-Request-ID') || '';
    const requestId = /^[a-z0-9-]{8,80}$/i.test(suppliedId) ? suppliedId : crypto.randomUUID();
    try {
      const response = await withUpstreams(env, () => handler(request, env, context));
      if (!isApi) return response;
      const headers = new Headers(response.headers);
      headers.set('X-Request-ID', requestId);
      headers.set('Cache-Control', headers.get('Cache-Control') || 'no-store');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (cause) {
      if (!isApi) throw cause;
      console.error('[Onlibry API failure]', {
        requestId,
        method: request.method,
        route: url.pathname.replace(/\/delete\/.*$/, '/delete/:file'),
        issue: cause?.name || 'worker-exception',
        rayId: request.headers.get('cf-ray') || null,
      });
      return Response.json({ error: 'API temporarily unavailable', requestId }, {
        status: 500,
        headers: { 'X-Request-ID': requestId, 'Cache-Control': 'no-store' },
      });
    }
  },
};

async function handler(request, env, context) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const query = Object.fromEntries(url.searchParams);
    const { res, response } = responseAdapter(request);
    const staging = isStagingHost(url.hostname);
    const isolatedPreview = env.ONLIBRY_READ_ONLY_PREVIEW === 'true' && env.ONLIBRY_DEPLOYMENT_ENV === 'preview' && Boolean(env.FIREBASE_PRIVATE_KEY);
    const origins = publicOrigins(env);
    const req = {
      method: request.method,
      url: url.pathname + url.search,
      headers: Object.fromEntries(request.headers),
      query,
      blogOrigin: origins.blogOrigin,
      currentAffairsOrigin: origins.currentAffairsOrigin,
      fetchPublic: origins.fetchPublic,
      async universityNotices() {
        if (origins.fixtures) return [];
        const cache = globalThis.caches?.default;
        const key = new Request(new URL('/__cache/university-notice-seo-v1', url.origin));
        const cached = await cache?.match(key);
        if (cached) return cached.json();

        const { readUniversityExamUpdates } = await import('../api/exam-updates.js');
        const records = await readUniversityExamUpdates();
        if (cache) context.waitUntil(cache.put(key, Response.json(records, {
          headers: { 'Cache-Control': 'public, max-age=300' },
        })).catch(console.warn));
        return records;
      },
      async loadRenderTemplate() {
        const template = await env.ASSETS.fetch(new URL('/renderx-template.html', url));
        if (!template.ok) throw new Error('RenderX template is missing');
        return template.text();
      },
    };
    if (staging) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Content-Security-Policy', 'connect-src ' + stagingConnectSrc);
    }

    function unavailable(reason = 'staging') {
      res.setHeader('Cache-Control', 'private, no-store');
      if (reason === 'method') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed' });
      }
      if (reason === 'unconfigured') {
        return res.status(503).json({ error: 'Account service is unavailable' });
      }
      return res.status(503).json({ error: 'This route is not enabled on the migration preview' });
    }

    if (path === '/api/homesliderx') {
      const { routeHomeSlider } = await import('../homesliderx/api.js');
      return routeHomeSlider(request, {
        db: env.BOOKS_DB,
        bucket: env.RENDER_JOBS,
        catalog: env.CATALOG_SERVICE,
        blocked: staging && !(env.BOOKS_LOCAL_DEVELOPMENT === 'true' && ['localhost', '127.0.0.1'].includes(url.hostname)),
        async verifyAdmin(input) {
          const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
          return verifyIndexXAdmin(input);
        },
        async verifyIdentity(token) {
          const { auth } = await import('../lib/firebase-admin.js');
          return auth.verifyIdToken(token, true);
        },
        async verifyLegacy(id) {
          if (!env.CATALOG_SERVICE || !env.CATALOG_ADMIN_SECRET) return false;
          const result = await env.CATALOG_SERVICE.fetch('https://catalog.internal/api/admin/slider-cards/all', {
            headers: { 'X-Admin-Key': env.CATALOG_ADMIN_SECRET },
          });
          if (!result.ok) return false;
          return (await result.json()).cards?.some(card => String(card.id) === id);
        },
      });
    }

    if (path === '/api/books') {
      const { routeBooks } = await import('../booksenginex/api.mjs');
      const guestSample = !staging && env.BOOKS_DB
        ? (await import('./guest-samples.js')).guestSamples(env.BOOKS_DB, request.headers.get('Cookie'))
        : null;
      return routeBooks(request, {
        db: env.BOOKS_DB,
        guestSample,
        bucket: env.RENDER_JOBS,
        dispatchPdf() {
          context.waitUntil(import('./book-pdf-queue.js').then(({ drainBookPdfQueue }) => drainBookPdfQueue(env)).catch(() => null));
        },
        async verifyAccess(uid, id) {
          const { verifyBookEntitlement } = await import('../lib/subscriptionx-core.js');
          return verifyBookEntitlement(uid, id);
        },
        async verifyIdentity(token) {
          const { auth } = await import('../lib/firebase-admin.js');
          return auth.verifyIdToken(token, true);
        },
        enabled: env.BOOKS_ENGINE_ENABLED === 'true',
        blocked: staging && !(env.BOOKS_LOCAL_DEVELOPMENT === 'true' && ['localhost', '127.0.0.1'].includes(url.hostname)),
        async verifyAdmin(input) {
          const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
          return verifyIndexXAdmin(input);
        },
      });
    }

    if (staging && path === '/robots.txt') {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).send(previewRobots);
    }

    const sitemapMatch = path.match(sitemap);
    const booksSeoEnabled = !staging && env.BOOKS_ENGINE_ENABLED === 'true' && Boolean(env.BOOKS_DB);

    if (sitemapMatch || path === '/api/sitemap') {
      if (sitemapMatch) query.section = sitemapMatch[1];
      if (booksSeoEnabled) req.bookSitemap = async () => (await import('../booksenginex/discovery.mjs')).bookSitemapRows(env.BOOKS_DB);
      const { default: renderSitemap } = await import('../api/sitemap.js');
      await renderSitemap(req, res);
    } else if (path === '/api/render') {
      if (query.og === '1') {
        const [{ renderStagedOg }, { queueCoverImage }] = await Promise.all([
          import('./blog-og.js'),
          import('./cover-queue.js'),
        ]);
        return renderStagedOg(request, env, context, query, res, queueCoverImage);
      }
      if (query.engine === 'currentaffairsx') {
        const { default: renderCurrentAffairs } = await import('../lib/currentaffairs-public.js');
        await renderCurrentAffairs(req, res);
      } else {
        const { default: renderPage } = await import('../lib/renderx-pages.js');
        await renderPage(req, res);
      }
    } else if (path === '/api/internal/credential-check') {
      res.setHeader('Cache-Control', 'private, no-store');
      if (request.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const { credentialSelfCheck } = await import('./credential-check.js');
      const result = await credentialSelfCheck(request, env);
      return res.status(result.status).json(result.body);
    } else if (path === '/api/render-queue') {
      res.setHeader('Cache-Control', 'private, no-store');
      if (request.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      const supplied = Buffer.from(request.headers.get('X-Render-Queue-Secret') || '');
      const expected = Buffer.from(env.RENDER_QUEUE_SECRET || '');
      if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return res.status(401).json({ error: 'Queue authorization required' });
      }
      try {
        const { drainCoverQueue } = await import('./cover-queue.js');
        const covers = await drainCoverQueue(env);
        if (env.BOOKS_ENGINE_ENABLED !== 'true' || covers.completed || covers.deferred) return res.json(covers);
        const { drainBookPdfQueue } = await import('./book-pdf-queue.js');
        return res.json({ ...covers, bookPdfs: await drainBookPdfQueue(env) });
      } catch (error) {
        if (error?.code === 'BROWSER_CAPACITY') return res.status(202).json({ deferred: true, retryAt: error.retryAt });
        return res.status(503).json({ error: 'Queue unavailable' });
      }
    } else if (path === '/api/exam-updates') {
      if (query.mirror) {
        if (!env.BOOKS_DB || !env.RENDER_JOBS) {
          return new Response(JSON.stringify({ error: 'Mirror storage unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const { serveMirroredPdf } = await import('../lib/exam-notice-mirror-service.js');
        return serveMirroredPdf(env.BOOKS_DB, env.RENDER_JOBS, query.mirror, request, {
          async lookupRecord(targetId) {
            const { readUniversityExamUpdates } = await import('../api/exam-updates.js');
            const all = await readUniversityExamUpdates();
            return all.find((r) => String(r.id) === String(targetId)) || null;
          },
        });
      }
      if (query.admin) {
        res.setHeader('Cache-Control', 'private, no-store');
        if (staging) return unavailable();
        const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
        const authResult = await verifyIndexXAdmin(req);
        if (!authResult.allowed) return res.status(authResult.status).json({ error: 'Admin access required' });
        if (!env.BOOKS_DB || !env.RENDER_JOBS) return res.status(503).json({ error: 'Mirror storage unavailable' });
        const svc = await import('../lib/exam-notice-mirror-service.js');
        if (request.method === 'GET' && query.admin === 'stats') {
          return res.status(200).json(await svc.getMirrorStats(env.BOOKS_DB, query));
        }
        if (request.method === 'POST') {
          const text = hasRequestBody(request.method) ? await readRequestBodyText(request) : '';
          let body = {};
          try { body = text ? JSON.parse(text) : {}; } catch { return res.status(400).json({ error: 'Invalid JSON body' }); }
          if (query.admin === 'sync_catalog') {
            const { readUniversityExamUpdates } = await import('../api/exam-updates.js');
            const records = await readUniversityExamUpdates();
            return res.status(200).json(await svc.syncMirrorCatalog(env.BOOKS_DB, records));
          }
          if (query.admin === 'backfill') {
            return res.status(200).json(await svc.runMirrorBackfillBatch(env.BOOKS_DB, env.RENDER_JOBS, {
              batchSize: body.batchSize,
              ignorePause: Boolean(body.ignorePause),
            }));
          }
          if (query.admin === 'pause' || query.admin === 'resume') {
            const paused = query.admin === 'pause' ? 1 : 0;
            await env.BOOKS_DB
              .prepare('UPDATE exam_notice_mirror_state SET paused = ?, updated_at = ? WHERE id = 1')
              .bind(paused, Date.now())
              .run();
            return res.status(200).json({ paused: Boolean(paused) });
          }
          if (query.admin === 'retry_failed') {
            if (body.notificationId) {
              await env.BOOKS_DB
                .prepare("UPDATE exam_notice_mirrors SET status = 'pending', next_retry_at = 0, updated_at = ? WHERE notification_id = ? AND status IN ('failed', 'unsupported')")
                .bind(Date.now(), String(body.notificationId))
                .run();
            } else {
              await env.BOOKS_DB
                .prepare("UPDATE exam_notice_mirrors SET status = 'pending', next_retry_at = 0, updated_at = ? WHERE status = 'failed'")
                .bind(Date.now())
                .run();
            }
            return res.status(200).json({ reset: true });
          }
        }
        return res.status(400).json({ error: 'Unsupported mirror admin action' });
      }
      if (query.feed === 'recruit' || request.method !== 'GET') {
        const { default: examUpdates } = await import('../api/exam-updates.js');
        await examUpdates(req, res);
      } else {
        try {
          const cache = globalThis.caches?.default;
          const cacheKey = cache ? new Request(new URL('/__cache/exam-updates-v1', url.origin).href) : null;
          if (cache && cacheKey && query.fresh !== '1') {
            const cached = await cache.match(cacheKey).catch(() => null);
            if (cached) return cached;
          }
          const { readUniversityExamUpdates } = await import('../api/exam-updates.js');
          const rawRecords = await readUniversityExamUpdates();
          const svc = env.BOOKS_DB ? await import('../lib/exam-notice-mirror-service.js') : null;
          const records = svc ? await svc.attachMirroredUrls(env.BOOKS_DB, rawRecords) : rawRecords;
          if (!staging && svc && env.RENDER_JOBS && context?.waitUntil) {
            const syncMarker = cache ? new Request(new URL('/__cache/exam-updates-mirror-sync-v1', url.origin).href) : null;
            const recentlySynced = syncMarker ? await cache.match(syncMarker).catch(() => null) : null;
            if (!recentlySynced) {
              if (cache && syncMarker) {
                context.waitUntil(cache.put(syncMarker, new Response('1', { headers: { 'Cache-Control': 'public, max-age=900' } })).catch(() => {}));
              }
              context.waitUntil((async () => {
                const syncRes = await svc.syncMirrorCatalog(env.BOOKS_DB, rawRecords);
                if (syncRes.inserted > 0 && syncRes.inserted <= 10) {
                  await svc.runMirrorBackfillBatch(env.BOOKS_DB, env.RENDER_JOBS, {
                    batchSize: Math.min(syncRes.inserted, 3),
                  });
                }
              })().catch(() => {}));
            }
          }
          const jsonResponse = Response.json({ records }, {
            headers: { 'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600' },
          });
          if (cache && cacheKey) {
            context.waitUntil(cache.put(cacheKey, jsonResponse.clone()).catch(() => {}));
          }
          return jsonResponse;
        } catch {
          res.setHeader('Cache-Control', 'no-store');
          return res.status(502).json({ error: 'Exam updates temporarily unavailable' });
        }
      }
    } else if (path === '/api/create-order') {
      const { default: retiredOrder } = await import('../api/create-order.js');
      await retiredOrder(req, res);
    } else if (path === '/api/razorpay-webhook') {
      if (request.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
      }
      const { processRazorpayWebhook, readWebhookBody } = await import('../lib/razorpay-webhook.js');
      if (!staging && !isolatedPreview) {
        if (!env.SUBSCRIPTION_SERVICE) {
          return res.status(503).json({ error: 'Subscription service unavailable' });
        }
        const rawBody = await readWebhookBody(request.body);
        if (rawBody === null) return res.status(413).json({ error: 'Request too large' });
        const headers = new Headers();
        const sig = request.headers.get('x-razorpay-signature');
        if (sig) headers.set('X-Razorpay-Signature', sig);
        headers.set('Content-Type', request.headers.get('content-type') || 'application/json');
        return env.SUBSCRIPTION_SERVICE.fetch('https://onlibry-subscriptionx.internal/api?action=razorpay_webhook', {
          method: 'POST',
          headers,
          body: rawBody,
        });
      }
      return processRazorpayWebhook({
        body: await readWebhookBody(request.body),
        signature: request.headers.get('x-razorpay-signature'),
        secret: env.PREVIEW_WEBHOOK_FIXTURE_SECRET,
      }, res);
    } else if (path === '/api/recruitfetchx' && query.pdfExtract === '1'
      || path === '/api/indexx' && query.pdfExtract === '1') {
      // Secret-gated extraction reads one public PDF and touches no Onlibry
      // data, so it stays available on staging as well as production.
      res.setHeader('Cache-Control', 'private, no-store');
      if (request.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
      req.body = await readRequestBodyText(request);
      const { recruitPdfExtract } = await import('./recruit-pdf.js');
      return recruitPdfExtract(req, res, { env, origin: url.origin });
    } else if (path === '/api/instagram-autorender') {
      const refusal = apiRefusal({ path, method: request.method, staging, isolatedPreview, env });
      if (refusal) return unavailable(refusal);
      // Admin actions on this route are POSTs with a JSON body. The handler is
      // the same module Vercel served with a parsed body, so the Worker must
      // parse it too or every settings save reaches the module as `{}`.
      if (hasRequestBody(request.method)) {
        const text = await readRequestBodyText(request);
        req.body = parseLegacyBody(text);
      }
      const [{ default: autorender }, { withRenderSession }] = await Promise.all([
        import('../api/instagram-autorender.js'),
        import('./render-session.js'),
      ]);
      await withRenderSession(() => autorender(req, res));
    } else if (gatewayPaths.has(path)) {
      if (hasRequestBody(request.method)) {
        try {
          const text = await readRequestBodyText(request);
          req.body = text ? JSON.parse(text) : {};
        } catch {
          return res.status(400).json({ error: 'Invalid JSON body' });
        }
      }
      const action = query.action || req.body?.action;
      const refusal = apiRefusal({ path, method: request.method, action, staging, isolatedPreview, env });
      if (refusal) return unavailable(refusal);
      const { default: subscription } = await import('../lib/subscriptionx-core.js');
      if (!staging && action === 'file_delivery' && env.BOOKS_DB) {
        const { guestSamples } = await import('./guest-samples.js');
        req.guestSample = guestSamples(env.BOOKS_DB, request.headers.get('Cookie'));
      }
      await subscription(req, res);
    } else if (path.startsWith(blogAuthorPrefix)) {
      if (staging) return unavailable();
      const { routeBlogAuthor } = await import('./blog-author.js');
      return routeBlogAuthor(
        request,
        env,
        async token => {
          const { auth } = await import('../lib/firebase-admin.js');
          return auth.verifyIdToken(token, true);
        },
        async req => {
          const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
          return verifyIndexXAdmin(req);
        }
      );
    } else if (path.startsWith(fileAdminPrefix)) {
      if (staging) return unavailable();
      return routeFileAdmin(request, env, {
        async verifyAdmin(input) {
          const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
          return verifyIndexXAdmin(input);
        },
      });
    } else if (legacyPaths.has(path)) {
      // Legacy reads can be exercised on staging with isolated accounts.
      // Production hostnames serve the same handlers the Vercel functions did.
      const refusal = apiRefusal({ path, method: request.method, staging, isolatedPreview, env });
      if (refusal) return unavailable(refusal);
      if (hasRequestBody(request.method)) {
        const text = await readRequestBodyText(request);
        req.body = parseLegacyBody(text);
      }
      if (!staging && path === '/api/indexx' && ['subscriptionx', 'loggerx'].includes(query.engine) &&
          (query.action || req.body?.action) === 'file_delivery' && env.BOOKS_DB) {
        const { guestSamples } = await import('./guest-samples.js');
        req.guestSample = guestSamples(env.BOOKS_DB, request.headers.get('Cookie'));
      }
      const { invokeLegacyRead, legacyApi } = await import('./legacy-api.js');
      await invokeLegacyRead(path, req, res, legacyApi(path));
    } else if (/^\/api(?:\/|$)/.test(path)) {
      return res.status(404).json({ error: 'API route not found' });
    } else if (booksSeoEnabled && bookSeoPath.test(path)) {
      query.path = path;
      if (path === '/books' && query.view === 'saved') res.setHeader('X-Robots-Tag', 'noindex, follow');
      req.bookSeo = async slug => (await import('../booksenginex/discovery.mjs')).bookSeoRow(env.BOOKS_DB, slug);
      const { default: renderPage } = await import('../lib/renderx-pages.js');
      await renderPage(req, res);
    } else if (path === '/exam-updates' || (await import('../src/services/examFetchService.js')).isExamNoticePath(path)) {
      query.path = path;
      const { default: renderPage } = await import('../lib/renderx-pages.js');
      await renderPage(req, res);
    } else if (isSpaRoute(path)) {
      // Static Asset _redirects rules do not run when this Worker handles an
      // unmatched URL. Serve the application shell explicitly for known SPA
      // routes so direct navigation and OAuth return URLs work on every host.
      const shell = await env.ASSETS.fetch(new URL('/renderx-template.html', url));
      return withHostHeaders(shell, url.hostname, path);
    } else if (path === '/current-affairs' || path.startsWith('/current-affairs/')) {
      query.path = path.slice('/current-affairs'.length + 1);
      const { default: renderCurrentAffairs } = await import('../lib/currentaffairs-public.js');
      await renderCurrentAffairs(req, res);
    } else if (catalogPage.test(path) || /^\/blog\/[a-z0-9_-]+$/i.test(path)) {
      query.path = path;
      const { default: renderPage } = await import('../lib/renderx-pages.js');
      await renderPage(req, res);
    } else {
      return withHostHeaders(await env.ASSETS.fetch(request), url.hostname, path);
    }
    return response();
}
