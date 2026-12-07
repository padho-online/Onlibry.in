import deliverPdf from './delivery.js';
import admin from './file-admin.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/internal/file') {
      if (request.method !== 'GET' || !env.FILE_DELIVERY_SECRET ||
          request.headers.get('Authorization') !== 'Bearer ' + env.FILE_DELIVERY_SECRET) {
        return new Response(null, {status: 403});
      }
      const id = url.searchParams.get('id') || '';
      const rows = (await env.CATALOG.prepare(
        "SELECT id, COALESCE(NULLIF(cloudflare_key,''),id) AS objectKey, is_premium AS premium, category FROM files WHERE status='active' AND show_on_website=1 AND (id=? OR cloudflare_key=?) LIMIT 2"
      ).bind(id,id).all()).results;
      if (rows.length !== 1) return new Response(null, {status:404});
      const file = rows[0];
      const folders = await env.CATALOG.prepare('SELECT folder_id FROM file_folder_membership WHERE file_id=?')
        .bind(file.id).all();
      return Response.json({...file, folders:folders.results.map(row=>row.folder_id)}, {
        headers:{'Cache-Control':'private, no-store'}
      });
    }
    if (['/upload','/list'].includes(url.pathname) || url.pathname.startsWith('/delete/')) {
      return admin.fetch(request, env);
    }
    return deliverPdf(request, env);
  }
};
