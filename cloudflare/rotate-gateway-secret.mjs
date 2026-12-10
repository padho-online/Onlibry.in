#!/usr/bin/env node
// Coordinated gateway credential rotation for the Cloudflare frontend.
//
// Why this exists: Cloudflare never exposes an existing Worker secret value, so
// the frontend caller credentials cannot be recovered from the receivers. The
// documented plan is an in-place overlap rotation: add a cryptographically
// strong `*_NEXT` binding on the receiver, which already accepts both the old
// and the overlap value, verify the new value against a pre-database probe,
// then move one caller at a time. The previous value stays valid, so rollback
// is a caller change only and signed links or upload grants are never broken.
//
// The generated secret is never printed. It is written to a CurrentUser DPAPI
// store under %LOCALAPPDATA%\Onlibry\WorkerCredentials so the owner can recover
// it on this machine. See
// docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
//
// Usage:
//   node cloudflare/rotate-gateway-secret.mjs --gateway examenginex
//   node cloudflare/rotate-gateway-secret.mjs --gateway subscriptionx
//   node cloudflare/rotate-gateway-secret.mjs --gateway files
//   node cloudflare/rotate-gateway-secret.mjs --gateway catalog
//
// Re-run a single gateway only after its receiver has the dual-key code
// deployed. The previous value is never removed by this script.
import { randomBytes } from 'node:crypto';
import { accountToken, CALLER, putSecret, storeSecret } from './worker-secret.mjs';

const SUFFIX = '_NEXT';

const GATEWAYS = {
  examenginex: {
    receiver: 'examenginex',
    receiverBinding: 'EXAM_GATEWAY_SECRET',
    callerBinding: 'EXAM_GATEWAY_SECRET',
    origin: 'https://examenginex.mdhabibul12212141.workers.dev',
    storeName: 'exam-gateway',
    async probe(secret) {
      const response = await fetch(`${this.origin}/admin/audit?version=invalid`, {
        headers: { Authorization: 'Bearer ' + secret },
      });
      return { accepted: response.status === 400, status: response.status, rejected: 401 };
    },
  },
  subscriptionx: {
    receiver: 'onlibry-subscriptionx',
    receiverBinding: 'SUBSCRIPTION_GATEWAY_SECRET',
    callerBinding: 'SUBSCRIPTION_GATEWAY_SECRET',
    origin: 'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev',
    storeName: 'subscription-gateway',
    async probe(secret) {
      const response = await fetch(`${this.origin}/?action=public_settings`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        body: '{',
      });
      return { accepted: response.status === 400, status: response.status, rejected: 401 };
    },
  },
  files: {
    receiver: 'onlibry',
    receiverBinding: 'FILE_DELIVERY_SECRET',
    callerBinding: 'FILE_DELIVERY_SECRET',
    origin: 'https://onlibry.mdhabibul12212141.workers.dev',
    storeName: 'file-delivery',
    async probe(secret) {
      const response = await fetch(`${this.origin}/internal/auth-check`, {
        headers: { Authorization: 'Bearer ' + secret },
      });
      return { accepted: response.status === 200, status: response.status, rejected: 403 };
    },
  },
  catalog: {
    receiver: 'onlibry-main-api',
    receiverBinding: 'ADMIN_SECRET_KEY',
    callerBinding: 'CATALOG_ADMIN_SECRET',
    origin: 'https://onlibry-main-api.mdhabibul12212141.workers.dev',
    storeName: 'catalog-admin',
    async probe(secret) {
      const response = await fetch(`${this.origin}/api/admin/health`, {
        headers: { 'X-Admin-Key': secret },
      });
      const body = await response.text().catch(() => '');
      let authorized = false;
      try { authorized = JSON.parse(body).authorized === true; } catch { authorized = false; }
      return { accepted: response.status === 200 && authorized, status: response.status, rejected: 401 };
    },
  },
};

function arg(name, fallback) {
  const index = process.argv.indexOf('--' + name);
  return index === -1 ? fallback : process.argv[index + 1];
}

const gatewayId = arg('gateway');
const gateway = GATEWAYS[gatewayId];
if (!gateway) {
  console.error('Use --gateway examenginex|subscriptionx|files|catalog');
  process.exit(2);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const auth = accountToken();

const secret = randomBytes(48).toString('base64url');
const control = randomBytes(48).toString('base64url');

// 1. Stage the overlap binding on the receiver. The deployed receiver accepts
//    both the existing and the overlap value.
const receiverStatus = await putSecret(gateway.receiver, gateway.receiverBinding + SUFFIX, secret, auth);

// 2. Store the value for owner recovery before anything else uses it, so a
//    failed verification never loses the staged credential.
const stored = storeSecret(gateway.storeName, secret);

// 3. Verify the new value is accepted and a foreign value is rejected, before
//    any database access happens on the receiver. A new Worker deployment needs
//    a few seconds to reach every edge location, so retry before failing.
let accepted = { accepted: false, status: 0 };
let rejected = { status: 0 };
let verified = false;
for (let attempt = 0; attempt < 6 && !verified; attempt += 1) {
  if (attempt > 0) await sleep(5000);
  accepted = await gateway.probe(secret);
  rejected = await gateway.probe(control);
  verified = accepted.accepted && rejected.status === rejected.rejected;
}

console.log(JSON.stringify({
  gateway: gatewayId,
  receiver: gateway.receiver,
  receiverBinding: gateway.receiverBinding + SUFFIX,
  bindingUpdate: receiverStatus,
  acceptedStatus: accepted.status,
  controlStatus: rejected.status,
  verified,
}));

if (!verified) {
  console.error('Overlap binding was staged but the receiver did not accept it. The caller was not changed.');
  process.exit(3);
}

// 4. Move the caller. The previous value stays valid on the receiver.
const callerStatus = await putSecret(CALLER, gateway.callerBinding, secret, auth);

// 5. Confirm the caller binding is live by running the frontend Worker's
//    credential self-check. The check reads the deployed environment, so it
//    proves the binding reached the running Worker rather than just the API.
await sleep(8000);
const checkSecret = process.env.CREDENTIAL_CHECK_SECRET;
let callerVerified = 'not-checked';
if (checkSecret) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) await sleep(5000);
    const response = await fetch('https://onlibry-web.mdhabibul12212141.workers.dev/api/internal/credential-check', {
      method: 'POST',
      headers: { 'X-Credential-Check-Secret': checkSecret },
    });
    const body = await response.json().catch(() => null);
    const row = body?.results?.find(result => result.gateway === gatewayId);
    if (row?.status === 'accepted') { callerVerified = 'accepted'; break; }
    callerVerified = row?.status || 'failed';
  }
}
console.log(JSON.stringify({ caller: CALLER, callerBinding: gateway.callerBinding, bindingUpdate: callerStatus, callerVerified, recovery: stored }));
