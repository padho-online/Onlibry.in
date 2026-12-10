import deliverPdf from './delivery.js';
import admin from './file-admin.js';
import { authorized, deliverySecrets } from './secrets.js';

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
    if (['/upload','/list'].includes(url.pathname) || url.pathname.startsWith('/delete/')) {
      if (env.FILE_ADMIN_DISABLED === 'true') return new Response(null, {status:404});
      return admin.fetch(request, env);
    }
    return deliverPdf(request, env);
  }
};
