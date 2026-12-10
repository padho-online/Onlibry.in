// Regression coverage for admin API request parsing on Cloudflare Workers.
// Catalog administration uses PUT and some APIs accept PATCH / DELETE with bodies.
import assert from 'node:assert/strict';
import { hasRequestBody, parseLegacyBody } from './http.js';

for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
  assert.equal(hasRequestBody(method), true, method + ' must forward its body');
  assert.equal(hasRequestBody(method.toLowerCase()), true);
}
for (const method of ['GET', 'HEAD', 'OPTIONS']) {
  assert.equal(hasRequestBody(method), false, method + ' must not read a body');
}
assert.deepEqual(parseLegacyBody('{"updated":true,"count":2}'), { updated: true, count: 2 });
assert.equal(parseLegacyBody(''), undefined);
assert.equal(parseLegacyBody('not JSON'), 'not JSON');
console.log('Cloudflare admin HTTP write method regression checks passed');
