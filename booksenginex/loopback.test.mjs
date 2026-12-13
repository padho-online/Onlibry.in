import assert from 'node:assert/strict';
import test from 'node:test';
import { allowsRoleRead, installNetworkGuard, isolationReport } from './loopback-acceptance.mjs';

test('local acceptance permits Firebase OAuth and exact role reads only', () => {
  const project = 'demo-books';
  const origin = 'https://firestore.googleapis.com';
  const role = origin + '/v1/projects/' + project + '/databases/(default)/documents/users/fixture-uid';
  assert.ok(allowsRoleRead(role, 'GET', project));
  assert.ok(allowsRoleRead('https://oauth2.googleapis.com/token', 'POST', project));
  for (const method of ['PATCH', 'PUT', 'POST', 'DELETE']) assert.ok(!allowsRoleRead(role, method, project));
  for (const url of [
    role + '/nested', role + '?foo=bar', role.replace('/users/', '/entitlementGrants/'),
    role.replace(project, 'other-project'), role.replace('googleapis.com', 'invalid.example'),
    'https://api.razorpay.com/v1/orders', 'https://api.cloudflare.com/client/v4/user',
    'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents:commit',
  ]) assert.ok(!allowsRoleRead(url, 'GET', project));
});

test('the outbound guard allows only Firebase authentication endpoints', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async input => { calls.push(String(input)); return new Response('{}'); };
  const guard = installNetworkGuard();
  try {
    await assert.rejects(() => globalThis.fetch('https://api.razorpay.com/v1/orders'), /blocks this outbound request/);
    await assert.rejects(() => globalThis.fetch('https://firestore.googleapis.com/v1/projects/x/databases/(default)/documents/users/x'),
      /blocks this outbound request/);
    assert.deepEqual(guard.blocked, [
      'https://api.razorpay.com/v1/orders',
      'https://firestore.googleapis.com/v1/projects/x/databases/(default)/documents/users/x',
    ]);
    await globalThis.fetch('https://identitytoolkit.googleapis.com/v1/projects/demo/accounts:lookup', { method: 'POST' });
    await globalThis.fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('the isolation report describes only disposable local infrastructure', () => {
  const report = isolationReport({ fixture: { applied: Array(28).fill('x') }, allowlist: ['a', 'b'] });
  assert.match(report.database, /in-memory/);
  assert.match(report.storage, /in-memory/);
  assert.match(report.checkout, /disabled/);
  assert.match(report.apiProxy, /disabled/);
  assert.match(report.firestore, /read-only/);
  assert.equal(report.migrations, 28);
  assert.equal(report.adminAllowlist, 2);
  assert.equal(report.servedOrigin, 'http://localhost:4179 (bound to 127.0.0.1)');
  for (const value of Object.values(report)) assert.doesNotMatch(String(value), /https:\/\//);
});
