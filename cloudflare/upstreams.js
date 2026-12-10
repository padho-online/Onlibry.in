// Same-account upstream routing for the Cloudflare frontend.
//
// The shared `lib/*` and `api/*` handlers were written for Vercel and address the
// backend Workers through their `*.workers.dev` hostnames. A Worker cannot fetch
// another Worker on the same account through `workers.dev` (Cloudflare error
// 1042), so every one of those calls would fail after cutover.
//
// Rather than rewriting each handler (and risking the Vercel rollback path), the
// Worker installs one `fetch` proxy that redirects those exact hosts to the
// matching service binding. The proxy is installed once per isolate and resolves
// the active bindings from `AsyncLocalStorage`, so concurrent requests never see
// each other's environment.
import { AsyncLocalStorage } from 'node:async_hooks';

// Hostname to service-binding name. Every `workers.dev` backend host used by the
// shared handlers must appear here; `cloudflare/upstreams.test.mjs` enforces it.
export const upstreamBindings = {
  'onlibry-blog-api.mdhabibul12212141.workers.dev': 'BLOG_SERVICE',
  'onlibry-main-api.mdhabibul12212141.workers.dev': 'CATALOG_SERVICE',
  'onlibry-subscriptionx.mdhabibul12212141.workers.dev': 'SUBSCRIPTION_SERVICE',
  'examenginex.mdhabibul12212141.workers.dev': 'EXAM_SERVICE',
  'onlibry.mdhabibul12212141.workers.dev': 'FILE_SERVICE',
  'onlibry-schedulerx.mdhabibul12212141.workers.dev': 'SCHEDULER_SERVICE',
};

// The frontend's own host is never proxied: it would recurse into this Worker.
export const selfHost = 'onlibry-web.mdhabibul12212141.workers.dev';

const storage = new AsyncLocalStorage();
const realFetch = globalThis.fetch.bind(globalThis);

function bindingFor(env, url) {
  if (!env || url.hostname === selfHost) return null;
  const name = upstreamBindings[url.hostname];
  const binding = name ? env[name] : null;
  return binding && typeof binding.fetch === 'function' ? binding : null;
}

function install() {
  if (globalThis.__onlibryUpstreamFetch) return;
  globalThis.__onlibryUpstreamFetch = true;
  globalThis.fetch = function patchedFetch(input, init) {
    const env = storage.getStore();
    if (!env) return realFetch(input, init);
    let url;
    try {
      url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    } catch {
      return realFetch(input, init);
    }
    const binding = bindingFor(env, url);
    if (!binding) return realFetch(input, init);
    const request = input instanceof Request && init === undefined ? input : new Request(input, init);
    return binding.fetch(request);
  };
}

// Runs `operation` with the request's bindings visible to the fetch proxy.
export function withUpstreams(env, operation) {
  install();
  return storage.run(env, operation);
}
