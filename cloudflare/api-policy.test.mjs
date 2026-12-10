// Cutover route-parity checks for the Cloudflare frontend.
//
// The staging Worker intentionally refuses stateful API routes. These fixtures
// prove the refusal is limited to staging, and that every same-origin API route
// the Vercel configuration served is still handled after cutover, so moving DNS
// cannot silently turn a live endpoint into a 404 or a 503.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { apiRefusal, gatewayPaths, knownApiPath, legacyPaths, localPaths, previewAdminReads, previewReads } from './api-policy.js';
import { engines } from './routes.js';

const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));

// Same-origin API rewrites: literal sources plus the engine dispatcher targets
// and the standalone functions under `api/`.
const sameOrigin = new Set();
for (const rewrite of vercel.rewrites) {
  if (rewrite.source.startsWith('/api/') && !rewrite.source.includes('(') && !rewrite.source.includes('*')) {
    sameOrigin.add(rewrite.source);
  }
  const destination = rewrite.destination.split('?')[0];
  if (destination.startsWith('/api/') && !destination.includes('$') && !destination.includes(':')) {
    sameOrigin.add(destination);
  }
}
for (const functionName of Object.keys(vercel.functions || {})) {
  sameOrigin.add('/' + functionName.replace(/\.js$/, ''));
}
for (const path of Object.keys(engines)) sameOrigin.add(path);

const production = { staging: false, isolatedPreview: false, env: { SUBSCRIPTION_GATEWAY_SECRET: 'x'.repeat(40) } };

// 1. Every Vercel API route is known to the Cloudflare Worker.
for (const path of sameOrigin) {
  assert.equal(knownApiPath(path), true, `${path} is served by Vercel but unknown to the Worker`);
}

// 2. Every known route is reachable on a production hostname for every method.
//    InstaPublishX admin POSTs are served in production; previews remain read-only.
for (const path of sameOrigin) {
  for (const method of ['GET', 'POST', 'DELETE']) {
    const action = method === 'POST' ? 'my_subscriptions' : undefined;
    const expected = path === '/api/instagram-autorender' && method === 'DELETE' ? 'method' : null;
    assert.equal(apiRefusal({ path, method, action, ...production }), expected, `${method} ${path} refused in production`);
  }
}

// 3. Engines and legacy handlers stay in sync with the route table.
for (const path of Object.keys(engines)) assert.equal(legacyPaths.has(path), true, `${path} missing from legacy paths`);
assert.equal(localPaths.has('/api/render'), true);
assert.equal(localPaths.has('/api/internal/credential-check'), true);

// 4. File administration and the local handlers are never staged away.
for (const path of [...localPaths, '/api/file-admin/upload', '/api/file-admin/list', '/api/file-admin/delete/x']) {
  for (const staging of [true, false]) {
    assert.equal(apiRefusal({ path, method: 'POST', staging, isolatedPreview: false, env: {} }), null, `${path} refused`);
  }
}

// 5. Staging without an isolated account refuses stateful traffic.
const stagingOnly = { staging: true, isolatedPreview: false, env: { SUBSCRIPTION_GATEWAY_SECRET: 'x'.repeat(40) } };
for (const path of gatewayPaths) {
  assert.equal(apiRefusal({ path, method: 'GET', action: [...previewReads][0], ...stagingOnly }), 'staging');
  assert.equal(apiRefusal({ path, method: 'POST', action: 'my_subscriptions', ...stagingOnly }), 'staging');
}
for (const path of legacyPaths) {
  assert.equal(apiRefusal({ path, method: 'GET', ...stagingOnly }), 'staging');
}
assert.equal(apiRefusal({ path: '/api/instagram-autorender', method: 'GET', ...stagingOnly }), 'staging');
assert.equal(apiRefusal({ path: '/api/instagram-autorender', method: 'POST', ...stagingOnly }), 'staging');

// 6. Staging with an isolated account is read-only.
const isolated = { staging: true, isolatedPreview: true, env: { SUBSCRIPTION_GATEWAY_SECRET: 'x'.repeat(40) } };
for (const action of previewReads) {
  assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'GET', action, ...isolated }), null, action);
  assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'POST', action, ...isolated }), null, action);
}
for (const action of previewAdminReads) {
  assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'GET', action, ...isolated }), null, action);
  assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'POST', action, ...isolated }), 'staging-read-only', action);
}
assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'GET', action: 'admin_unknown', ...isolated }), 'staging-read-only');
assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'POST', action: 'admin_inbox_read', ...isolated }), 'staging-read-only');
assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'POST', action: 'create_order', ...isolated }), 'staging-read-only');
assert.equal(apiRefusal({ path: '/api/loggerx', method: 'DELETE', action: 'public_settings', ...isolated }), 'staging-read-only');
// `/api/loggerx` is also a SubscriptionX engine, and the gateway takes
// precedence so LoggerX ingress keeps its SubscriptionX credential semantics.
for (const path of legacyPaths) {
  if (gatewayPaths.has(path)) continue;
  assert.equal(apiRefusal({ path, method: 'GET', ...isolated }), null, path);
  assert.equal(apiRefusal({ path, method: 'POST', ...isolated }), 'staging-read-only', path);
}
assert.equal(apiRefusal({ path: '/api/loggerx', method: 'POST', action: 'log', ...isolated }), 'staging-read-only');
assert.equal(apiRefusal({ path: '/api/instagram-autorender', method: 'GET', ...isolated }), null);
assert.equal(apiRefusal({ path: '/api/instagram-autorender', method: 'POST', ...isolated }), 'staging-read-only');

// 7. A missing gateway binding never becomes an unauthenticated open proxy.
assert.equal(apiRefusal({ path: '/api/subscriptionx', method: 'GET', action: 'public_settings', staging: false, isolatedPreview: false, env: {} }), 'unconfigured');
assert.equal(apiRefusal({ path: '/api/loggerx', method: 'POST', action: 'log', staging: false, isolatedPreview: false, env: {} }), 'unconfigured');

console.log(`Cutover route parity passed for ${sameOrigin.size} same-origin API routes, ${legacyPaths.size} legacy handlers and ${previewReads.size} preview reads`);
