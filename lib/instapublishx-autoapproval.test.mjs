// Auto-approval settings fixtures for InstaPublishX.
//
// The admin form posts JSON to /api/instagram-autorender?action=autoapproval.
// These fixtures pin the contract: every valid value saves and reloads with the
// same type, and genuinely invalid values fail with a message that names the
// field. They also guard the two host bugs that produced
// "Invalid auto approval settings" in production:
//   1. the Cloudflare Worker dropped the JSON body for this route, and
//   2. the handler validated an empty object instead of saying the body was lost.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_PROJECT_ID = 'demo-onlibry';
process.env.FIREBASE_CLIENT_EMAIL = 'fixture@demo-onlibry.iam.gserviceaccount.com';
process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
process.env.VERCEL_ENV = 'production';

const {
  normalizeAutoApproval, autoApprovalFields, savedAutoApproval, publishGaps
} = await import('./autoapproval-core.js');

// 1. The values the current admin form sends.
const current = normalizeAutoApproval({ enabled: true, gap: 15, limit: 10 });
assert.deepEqual(current, { enabled: true, gap: 15, limit: 10 });
assert.deepEqual(savedAutoApproval(autoApprovalFields(current, 'admin-1')), current,
  'a saved payload must reload unchanged');

// Every published gap and the limit boundaries stay valid.
for (const gap of publishGaps) {
  const value = normalizeAutoApproval({ enabled: false, gap, limit: 1 });
  assert.deepEqual(value, { enabled: false, gap, limit: 1 });
  assert.deepEqual(savedAutoApproval(autoApprovalFields(value, 'admin-1')), value);
}
assert.deepEqual(normalizeAutoApproval({ enabled: true, gap: 0, limit: 50 }),
  { enabled: true, gap: 0, limit: 50 });
assert.deepEqual(savedAutoApproval(autoApprovalFields({ enabled: true, gap: 0, limit: 50 }, 'u')),
  { enabled: true, gap: 0, limit: 50 });

// Older callers sent strings; those are genuine values and must still save.
const legacy = normalizeAutoApproval({ enabled: 'true', gap: '30', limit: '25' });
assert.deepEqual(legacy, { enabled: true, gap: 30, limit: 25 });
assert.deepEqual(savedAutoApproval(autoApprovalFields(legacy, 'admin-1')), legacy);
assert.deepEqual(normalizeAutoApproval({ enabled: 'false', gap: ' 5 ', limit: 2 }),
  { enabled: false, gap: 5, limit: 2 });
assert.deepEqual(normalizeAutoApproval({ enabled: 1, gap: 1, limit: 3 }), { enabled: true, gap: 1, limit: 3 });
assert.deepEqual(normalizeAutoApproval({ enabled: 0, gap: 60, limit: 4 }), { enabled: false, gap: 60, limit: 4 });

// A reloaded document keeps unknown or damaged legacy fields usable.
assert.deepEqual(savedAutoApproval({}), { enabled: false, gap: 0, limit: 25 });
assert.deepEqual(savedAutoApproval({ enabled: true, publishGap: '15', publishLimit: '50' }),
  { enabled: true, gap: 15, limit: 50 });
assert.deepEqual(savedAutoApproval({ enabled: true, publishGap: 7, publishLimit: 999 }),
  { enabled: true, gap: 0, limit: 25 });
assert.deepEqual(savedAutoApproval({ enabled: 'true', publishGap: 5, publishLimit: 10 }),
  { enabled: true, gap: 5, limit: 10 });

// 2. Genuinely invalid values are still rejected, with a clear message.
const rejects = (payload, pattern) => assert.throws(() => normalizeAutoApproval(payload), pattern);
rejects({ enabled: 'yes', gap: 15, limit: 10 }, /Invalid auto approval settings: "enabled"/);
rejects({ gap: 15, limit: 10 }, /Invalid auto approval settings: "enabled"/);
rejects({ enabled: true, gap: 7, limit: 10 }, /"gap" must be one of 0, 1, 5, 15, 30, 60/);
rejects({ enabled: true, gap: '', limit: 10 }, /"gap"/);
rejects({ enabled: true }, /"gap"/);
rejects({ enabled: true, gap: 5, limit: '' }, /"limit" must be a whole number from 1 to 50/);
rejects({ enabled: true, gap: 5, limit: 0 }, /"limit"/);
rejects({ enabled: true, gap: 5, limit: 51 }, /"limit"/);
rejects({ enabled: true, gap: 5, limit: 2.5 }, /"limit"/);
rejects({ enabled: true, gap: 5, limit: 'ten' }, /"limit"/);

// 3. Route regressions that produced the live error.
const worker = readFileSync(new URL('../cloudflare/worker.js', import.meta.url), 'utf8');
const branchStart = worker.indexOf("path === '/api/instagram-autorender'");
const branchEnd = worker.indexOf('gatewayPaths.has(path)', branchStart);
assert.ok(branchStart > 0 && branchEnd > branchStart, 'Worker autorender branch must exist');
const branch = worker.slice(branchStart, branchEnd);
assert.match(branch, /readRequestBodyText\(request\)/, 'Worker must read the POST body');
assert.match(branch, /req\.body\s*=/, 'Worker must pass the parsed body to the handler');

const handler = readFileSync(new URL('../api/instagram-autorender.js', import.meta.url), 'utf8');
assert.match(handler, /Request body was not received/, 'The handler must reject a missing body explicitly');

console.log('InstaPublishX auto-approval settings fixtures passed');
