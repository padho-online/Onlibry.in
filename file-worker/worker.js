import deliverPdf from './delivery.js';
import admin from './file-admin.js';
import { ensurePreviewPdf } from './preview.js';
import { authorized, deliverySecrets } from './secrets.js';
import { PREVIEW_POLICY, previewCacheKey } from '../lib/file-preview-pattern.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Pre-database authorization probe for credential rotation checks. It
    // performs no D1 or R2 access and returns no configuration.
    if (url.pathname === '/internal/auth-check') {
      if (request.method !== 'GET') return new Response(null, {status: 405, headers:{Allow:'GET'}});
      if (!authorized(request.headers.get('Authorization'), deliverySecrets(env)))
        return new Response(null, {status: 403});
      return Response.json({ok:true}, {headers:{'Cache-Control':'private, no-store'}});
    }
    if (url.pathname === '/internal/file') {
      if (request.method !== 'GET' || !authorized(request.headers.get('Authorization'), deliverySecrets(env))) {
        return new Response(null, {status: 403});
      }
      const id = url.searchParams.get('id') || '';
      const rows = (await env.CATALOG.prepare(
        "SELECT id, COALESCE(NULLIF(cloudflare_key,''),id) AS objectKey, name, price, is_premium, category, tags, created_at FROM files WHERE status='active' AND show_on_website=1 AND (id=? OR cloudflare_key=?) LIMIT 2"
      ).bind(id,id).all()).results;
      if (rows.length !== 1) return new Response(null, {status:404});
      const file = rows[0];
      const folders = env.FILE_FOLDER_SCOPES === 'false' ? [] : (await env.CATALOG.prepare(
        'SELECT folder_id FROM file_folder_membership WHERE file_id=?'
      ).bind(file.id).all()).results.map(row => row.folder_id);
      return Response.json({...file, folders}, {
        headers:{'Cache-Control':'private, no-store'}
      });
    }
    if (url.pathname === '/internal/preview') {
      const headers = {'Cache-Control':'private, no-store'};
      if (request.method !== 'POST' || !authorized(request.headers.get('Authorization'), deliverySecrets(env))) {
        return new Response(null, {status: 403, headers});
      }
      let body;
      try { body = await request.json(); } catch { return Response.json({error:'Invalid request'}, {status:400, headers}); }
      const id = typeof body?.id === 'string' ? body.id : '';
      if (!id || id.length > 240) return Response.json({error:'Invalid file id'}, {status:400, headers});
      const rows = (await env.CATALOG.prepare(
        "SELECT id, COALESCE(NULLIF(cloudflare_key,''),id) AS objectKey, is_premium FROM files WHERE status='active' AND show_on_website=1 AND (id=? OR cloudflare_key=?) LIMIT 2"
      ).bind(id,id).all()).results;
      if (rows.length !== 1) return Response.json({error:'File not found'}, {status:404, headers});
      const file = rows[0];
      if (file.is_premium !== 1) return Response.json({error:'Preview is only available for paid files'}, {status:409, headers});
      try {
        const result = await ensurePreviewPdf(env.MY_BUCKET, file);
        return Response.json({totalPages:result.totalPages, previewPattern:'3-open-2-locked', cached:result.cached}, {headers});
      } catch (error) {
        const status = Number.isInteger(error?.status) ? error.status : 503;
        if (status >= 500) console.error('Preview generation failed:', error?.code || error?.message || error);
        return Response.json({error: error?.message || 'Preview is unavailable', code: error?.code || 'PREVIEW_FAILED'}, {status, headers});
      }
    }
    if (url.pathname === '/internal/put-preview' || url.pathname === '/put-preview') {
      const headers = {'Cache-Control':'private, no-store'};
      if (request.method !== 'POST' || !authorized(request.headers.get('Authorization'), deliverySecrets(env))) {
        return new Response(null, {status: 403, headers});
      }
      const id = url.searchParams.get('id') || '';
      const version = url.searchParams.get('version') || '';
      const totalPages = Number(url.searchParams.get('totalPages'));
      if (!id || id.length > 240 || !version || version.length > 240 ||
          !Number.isSafeInteger(totalPages) || totalPages < 1) {
        return Response.json({error:'Invalid parameters'}, {status:400, headers});
      }
      const rows = (await env.CATALOG.prepare(
        "SELECT id, COALESCE(NULLIF(cloudflare_key,''),id) AS objectKey, is_premium FROM files WHERE status='active' AND show_on_website=1 AND (id=? OR cloudflare_key=?) LIMIT 2"
      ).bind(id,id).all()).results;
      if (rows.length !== 1) return Response.json({error:'File not found'}, {status:404, headers});
      const file = rows[0];
      if (file.is_premium !== 1) return Response.json({error:'Preview is only available for paid files'}, {status:409, headers});
      const cacheKey = previewCacheKey({ id: file.id, version, policy: PREVIEW_POLICY });
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength === 0) return Response.json({error:'Empty preview body'}, {status:400, headers});
      await env.MY_BUCKET.put(cacheKey, bytes, {
        httpMetadata: { contentType: 'application/pdf', cacheControl: 'private, no-store' },
        customMetadata: {
          totalPages: String(totalPages),
          previewPolicy: PREVIEW_POLICY,
          sourceEtag: version,
          fileId: String(file.id),
          previewPattern: '3-open-2-locked',
        },
      });
      return Response.json({ok:true, cacheKey, totalPages}, {headers});
    }
    if (['/upload','/list'].includes(url.pathname) || url.pathname.startsWith('/delete/')) {
      if (env.FILE_ADMIN_DISABLED === 'true') return new Response(null, {status:404});
      return admin.fetch(request, env);
    }
    return deliverPdf(request, env);
  }
};
