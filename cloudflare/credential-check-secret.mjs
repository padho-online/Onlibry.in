#!/usr/bin/env node
// Installs the authorization secret used by the credential rotation self-check
// route on the Cloudflare frontend Worker.
//
// The route verifies each caller credential against the deployed receiver with
// a pre-database probe and never returns a secret value. Run this once per
// environment, then call:
//
//   POST https://onlibry-web.mdhabibul12212141.workers.dev/api/internal/credential-check
//   X-Credential-Check-Secret: <stored value>
//
// Recover the generated value from %LOCALAPPDATA%\Onlibry\WorkerCredentials.
import { randomBytes } from 'node:crypto';
import { accountToken, CALLER, putSecret, storeSecret } from './worker-secret.mjs';

const secret = randomBytes(48).toString('base64url');
const status = await putSecret(CALLER, 'CREDENTIAL_CHECK_SECRET', secret, accountToken());
const recovery = storeSecret('credential-check', secret);
console.log(JSON.stringify({ worker: CALLER, binding: 'CREDENTIAL_CHECK_SECRET', bindingUpdate: status, recovery }));
