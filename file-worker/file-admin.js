// Onlibry Cloudflare Worker - Single File Storage (No versions)
// Files stored at: bucket/{fileId}.pdf

// ============================================
// CONFIGURATION
// ============================================
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key, X-User-Id, X-Is-Subscribed',
};


// ============================================
// MAIN FETCH HANDLER
// ============================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;

    // Handle CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // ============================================
    // ROUTE 1: Upload File (Admin only)
    // POST /upload
    // ============================================
    if (method === 'POST' && url.pathname === '/upload') {
      const adminKey = request.headers.get('X-Admin-Key');
      if (!env.ADMIN_SECRET_KEY || adminKey !== env.ADMIN_SECRET_KEY) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }

      try {
        const formData = await request.formData();
        const file = formData.get('file');
        const fileId = formData.get('fileId');

        if (!file) {
          return new Response(JSON.stringify({ error: 'No file uploaded' }), {
            status: 400,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
          });
        }

        // Use provided fileId or generate new one
        let finalFileId = fileId;
        if (!finalFileId) {
          const timestamp = Date.now();
          const randomId = Math.random().toString(36).substring(2, 10);
          const cleanFileName = file.name.replace(/\s+/g, '_').replace('.pdf', '');
          finalFileId = `${timestamp}_${randomId}_${cleanFileName}`;
        }

        // Store single file directly in bucket root
        await env.MY_BUCKET.put(`${finalFileId}.pdf`, file.stream(), {
          httpMetadata: { contentType: 'application/pdf' }
        });

        return new Response(JSON.stringify({
          success: true,
          fileId: finalFileId,
          url: `https://${request.headers.get('host')}/view/${finalFileId}`,
          fileName: file.name,
          size: file.size,
          mimeType: file.type
        }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      } catch (error) {
        console.warn('[Onlibry file upload failed]', {
          requestId: request.headers.get('X-Request-ID') || null,
          idempotencyKey: request.headers.get('Idempotency-Key') || null,
          issue: error?.name || 'upload-error',
        });
        return new Response(JSON.stringify({ success: false, error: error.message }), {
          status: 500,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }
    }

    // ============================================
    // ROUTE 2: View File
    // GET /view/:fileId
    // Always returns the PDF file (watermarked version)
    // ============================================
    if (method === 'GET' && url.pathname === '/list') {
      const adminKey = request.headers.get('X-Admin-Key');
      if (!env.ADMIN_SECRET_KEY || adminKey !== env.ADMIN_SECRET_KEY) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }

      try {
        const objects = await env.MY_BUCKET.list({ prefix: '', cursor: url.searchParams.get('cursor') || undefined });
        const files = objects.objects
          .filter(obj => obj.key.endsWith('.pdf'))
          .map(obj => ({
            key: obj.key.replace('.pdf', ''),
            id: obj.key.replace('.pdf', ''),
            size: obj.size,
            uploaded: obj.uploaded
          }));

        return new Response(JSON.stringify({ success: true, files, cursor: objects.truncated ? objects.cursor : null }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), {
          status: 500,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }
    }

    // ============================================
    // ROUTE 5: Delete File (Admin only)
    // DELETE /delete/:fileId
    // ============================================
    if (method === 'DELETE' && url.pathname.startsWith('/delete/')) {
      const adminKey = request.headers.get('X-Admin-Key');
      if (!env.ADMIN_SECRET_KEY || adminKey !== env.ADMIN_SECRET_KEY) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }

      const fileId = url.pathname.split('/delete/')[1];
      if (!fileId) {
        return new Response('File ID required', { status: 400, headers: CORS_HEADERS });
      }

      const fileKey = `${fileId}.pdf`;

      try {
        await env.MY_BUCKET.delete(fileKey);
        return new Response(JSON.stringify({ success: true, message: `Deleted: ${fileId}` }), {
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), {
          status: 500,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
      }
    }

    // ============================================
    return new Response('Not found', {status: 404});
  }
};
