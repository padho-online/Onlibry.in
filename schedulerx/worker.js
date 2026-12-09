import {facebookRequest} from './facebook.js';
import {executeMaster, masterHealth} from './mastercron.js';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/facebook') return facebookRequest(request, env);
    if (request.method === 'GET' && url.pathname === '/health') return Response.json(masterHealth());
    return new Response(null, { status: 404 });
  },
  async scheduled(event, env, ctx) {
    // One consolidated trigger drives detection, rendering, composition and publishing.
    ctx.waitUntil(executeMaster(event, env).catch(error => {
      console.error('[SchedulerX] Execution error:', error?.message || String(error));
    }));
  }
};
