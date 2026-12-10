// Credential rotation self-check for the Cloudflare frontend.
//
// The frontend Worker is the caller for four existing gateway credentials. The
// receiving Workers hold values that Cloudflare never exposes, so a rotation
// keeps both the existing binding and an overlap binding accepted on each
// receiver. This module verifies a caller credential against the deployed
// receiver without reading or returning any secret and without touching D1 or
// R2 data. See
// docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
//
// Sibling Workers are reached through service bindings because a Worker cannot
// fetch another Worker on the same account through its workers.dev hostname
// (Cloudflare error 1042).
import { timingSafeEqual } from 'node:crypto';

const INTERNAL_ORIGIN = 'https://gateway.internal';

const DEFAULT_ORIGINS = {
  examenginex: 'https://examenginex.mdhabibul12212141.workers.dev',
  subscriptionx: 'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev',
  catalog: 'https://onlibry-main-api.mdhabibul12212141.workers.dev',
  files: 'https://onlibry.mdhabibul12212141.workers.dev',
};

const ROTATION_HINT = 'docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan';

function equal(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function origin(env, key, fallback) {
  const configured = env[key];
  return (typeof configured === 'string' && /^https:\/\/[a-z0-9.-]+$/i.test(configured) ? configured : fallback);
}

async function send(env, serviceBinding, path, init) {
  const service = env[serviceBinding];
  const request = service && typeof service.fetch === 'function'
    ? new Request(INTERNAL_ORIGIN + path, init)
    : new Request((init.base || '') + path, init);
  try {
    return await (service && typeof service.fetch === 'function'
      ? service.fetch(request)
      : fetch(request, { redirect: 'error', signal: AbortSignal.timeout(8000) }));
  } catch {
    return null;
  }
}

async function bounded(response, limit = 512) {
  if (!response) return '';
  try {
    return (await response.text()).slice(0, limit);
  } catch {
    return '';
  }
}

// Each gateway is checked with an authenticated request that is resolved
// before any database access, and again with a deliberately invalid value to
// prove the receiver actually enforces the credential.
const gateways = [
  {
    id: 'examenginex',
    binding: 'EXAM_GATEWAY_SECRET',
    serviceBinding: 'EXAM_SERVICE',
    originKey: 'EXAM_ADMIN_URL',
    path: '/admin/audit?version=invalid',
    headers: secret => ({ Authorization: 'Bearer ' + secret }),
    accept: status => status === 400,
  },
  {
    id: 'subscriptionx',
    binding: 'SUBSCRIPTION_GATEWAY_SECRET',
    serviceBinding: 'SUBSCRIPTION_SERVICE',
    originKey: 'SUBSCRIPTION_WORKER_URL',
    path: '/?action=public_settings',
    method: 'POST',
    body: '{',
    headers: secret => ({ Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }),
    accept: status => status === 400,
  },
  {
    id: 'catalog',
    binding: 'CATALOG_ADMIN_SECRET',
    serviceBinding: 'CATALOG_SERVICE',
    originKey: 'CATALOG_ADMIN_URL',
    path: '/api/admin/health',
    headers: secret => ({ 'X-Admin-Key': secret }),
    accept: (status, body) => {
      if (status !== 200) return false;
      try {
        return JSON.parse(body).authorized === true;
      } catch {
        return false;
      }
    },
  },
  {
    id: 'files',
    binding: 'FILE_DELIVERY_SECRET',
    serviceBinding: 'FILE_SERVICE',
    originKey: 'FILE_DELIVERY_URL',
    path: '/internal/auth-check',
    headers: secret => ({ Authorization: 'Bearer ' + secret }),
    accept: status => status === 200,
  },
];

async function runProbe(env, gateway, secret) {
  const base = origin(env, gateway.originKey, DEFAULT_ORIGINS[gateway.id]);
  const response = await send(env, gateway.serviceBinding, gateway.path, {
    method: gateway.method || 'GET',
    headers: gateway.headers(secret),
    body: gateway.body,
    base,
  });
  const status = response?.status ?? 0;
  const body = await bounded(response);
  return { status, authenticated: gateway.accept(status, body) };
}

export async function credentialSelfCheck(request, env) {
  const supplied = request.headers.get('X-Credential-Check-Secret') || '';
  const expected = env.CREDENTIAL_CHECK_SECRET;
  if (typeof expected !== 'string' || expected.length < 32 || !equal(supplied, expected)) {
    return { status: 401, body: { error: 'Rotation check authorization required' } };
  }

  const results = [];
  for (const gateway of gateways) {
    const secret = env[gateway.binding];
    if (typeof secret !== 'string' || secret.length < 32) {
      results.push({ gateway: gateway.id, binding: gateway.binding, configured: false, status: 'not-configured' });
      continue;
    }
    const accepted = await runProbe(env, gateway, secret);
    // Negative control: a value that is not configured must be rejected.
    const control = await runProbe(env, gateway, 'invalid-' + 'x'.repeat(48));
    results.push({
      gateway: gateway.id,
      binding: gateway.binding,
      configured: true,
      transport: env[gateway.serviceBinding] ? 'service-binding' : 'https',
      status: accepted.authenticated && !control.authenticated ? 'accepted' : 'failed',
      authenticatedStatus: accepted.status,
      controlStatus: control.status,
      controlRejected: !control.authenticated,
    });
  }

  const ok = results.every(result => result.status === 'accepted');
  return { status: ok ? 200 : 409, body: { ok, rotation: ROTATION_HINT, results } };
}
