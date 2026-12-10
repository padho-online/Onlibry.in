import { securityHeaders } from './routes.js';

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
