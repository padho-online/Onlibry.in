import { securityHeaders } from './routes.js';
import { readWebhookBody } from '../lib/razorpay-webhook.js';

// API handlers need bodies for write verbs, not only POST.  Catalog admin
// updates use PUT, and other legacy handlers may use PATCH or DELETE bodies.
export function hasRequestBody(method) {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(method || '').toUpperCase());
}

export async function readRequestBodyText(request) {
  if (typeof request.text === 'function') {
    return await request.text();
  }
  const body = await readWebhookBody(request.body);
  return body ? body.toString('utf8') : '';
}

// Legacy API handlers expect a parsed object when the body is JSON, and some
// still accept the raw string. `JSON.parse` first keeps both contracts working.
export function parseLegacyBody(text) {
  if (typeof text !== 'string' || text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function responseAdapter(request) {
  const headers = new Headers(securityHeaders);
  let status = 200;
  let response;

  function send(body, type = 'text/plain; charset=utf-8') {
    if (body != null && !headers.has('Content-Type')) headers.set('Content-Type', type);
    response = new Response(request.method === 'HEAD' || [204, 304].includes(status) ? null : body, { status, headers });
    return response;
  }

  const res = {
    setHeader(name, value) { headers.set(name, value); },
    status(value) { status = value; return res; },
    json(body) { return send(JSON.stringify(body), 'application/json; charset=utf-8'); },
    send,
    end: send,
    redirect(code, location) { status = code; headers.set('Location', location); return send(); },
  };
  return { res, response: () => response };
}
