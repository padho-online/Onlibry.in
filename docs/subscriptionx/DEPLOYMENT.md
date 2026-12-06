# SubscriptionX - Deployment Guide

## Current Deployment State (2026-12-06)

Verified code commit: `ed6532c`.

| Item | Status |
| --- | --- |
| D1 database | Created: `onlibry-subscriptionx-db` (`80f083c2-2040-4dc2-a573-da512bc51bf9`) |
| Migration 0001 | Applied remotely. |
| Migration 0002 | Applied remotely (13 commands). |
| Worker | Deployed: `onlibry-subscriptionx` at `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev` |
| Worker gateway secret | `SUBSCRIPTION_GATEWAY_SECRET` set. Direct unauthenticated calls return 401. |
| Vercel production env | `SUBSCRIPTION_GATEWAY_SECRET` added (same value as Worker). Takes effect on the next Vercel deployment. |
| Razorpay keys in Worker | **Not set - paid checkout is disabled until explicitly authorized.** |
| Frontend routes | Present in the branch but not deployed to production. Legacy `/pricing` remains live. |
| Catalog data | Empty by design; plans/packages must be created in the admin console. |

## Resources

- D1: `onlibry-subscriptionx-db` (`80f083c2-2040-4dc2-a573-da512bc51bf9`)
- Worker: `onlibry-subscriptionx`
- Vercel routing: `/api/subscriptionx` and `/api/loggerx` -> `api/indexx.js`
- Worker health check: `GET /?action=public_settings` (requires the gateway Bearer secret)

## Environment Variables

### Cloudflare Worker

| Name | Required | Purpose |
| --- | --- | --- |
| `SUBSCRIPTION_GATEWAY_SECRET` | yes | Shared Bearer secret with the Vercel proxy. |
| `RAZORPAY_KEY_ID` | for paid checkout | Razorpay API key id. |
| `RAZORPAY_KEY_SECRET` | for paid checkout | Razorpay API key secret (also used for payment signature HMAC). |
| `RAZORPAY_WEBHOOK_SECRET` | for webhooks | Razorpay webhook signing secret. |

Set secrets without printing them:

```bash
npx wrangler@4 secret put SUBSCRIPTION_GATEWAY_SECRET --config subscriptionx/wrangler.toml
npx wrangler@4 secret put RAZORPAY_KEY_ID --config subscriptionx/wrangler.toml
npx wrangler@4 secret put RAZORPAY_KEY_SECRET --config subscriptionx/wrangler.toml
npx wrangler@4 secret put RAZORPAY_WEBHOOK_SECRET --config subscriptionx/wrangler.toml
```

### Vercel

| Name | Required | Purpose |
| --- | --- | --- |
| `SUBSCRIPTION_GATEWAY_SECRET` | yes | Sent as `Authorization: Bearer ...` to the Worker. Must match the Worker secret. |
| `SUBSCRIPTION_WORKER_URL` | optional | Override the default Worker URL. |
| `SUBSCRIPTION_FIRESTORE_MIRROR` | optional | Set `false` to disable the Firestore entitlement mirror. |

Environment changes only apply to new deployments.

## Deploy Commands

```bash
# 1. Apply D1 migrations (safe/idempotent; 0002 already applied)
npx wrangler@4 d1 migrations apply onlibry-subscriptionx-db --remote --config subscriptionx/wrangler.toml

# 2. Deploy the Worker
npx wrangler@4 deploy --config subscriptionx/wrangler.toml

# 3. Tests and build (run before any frontend deploy)
node subscriptionx/test.js
npm run build
```

## Razorpay Webhook Setup (requires founder authorization)

1. In the Razorpay dashboard create a webhook:
   `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook`
2. Subscribe to `payment.captured`, `payment.authorized`, `payment.failed`,
   `refund.created`, `refund.processed`.
3. Generate a webhook secret and store it as `RAZORPAY_WEBHOOK_SECRET` on the Worker.
4. Add the Razorpay key id/secret to the Worker only after explicit approval to
   enable real SubscriptionX payments.

The webhook endpoint deliberately bypasses the internal gateway secret because
Razorpay cannot send it. It is authenticated by `X-Razorpay-Signature` instead.

## Verification

```bash
# Direct Worker call without the gateway secret must be rejected.
curl -s -o - -w '\n%{http_code}\n' \
  'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=public_settings'
# -> 401 {"error":"Unauthorized gateway"}

# Webhook route must reach signature verification (503 until its secret is set).
curl -s -o - -w '\n%{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -d '{}' \
  'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook'
```

After the frontend is deployed, verify through the site:

1. `/subscriptionx` loads plans (or the documented empty state).
2. Admin can create a plan/package in `/admin/subscriptionx`.
3. A zero-price plan activates without Razorpay.
4. A paid plan returns a clear "payment gateway is not configured" error until keys
   are authorized and set.

## Rollback

- Worker: `npx wrangler@4 deployments list --config subscriptionx/wrangler.toml`,
  then roll back to the previous version if needed.
- Migrations are additive. Do not drop SubscriptionX tables while preserving the
  D1 database; disabling the storefront is done with the `storefront_enabled`
  setting, not by deleting data.
- Frontend: the routes are additive. Reverting the branch commit restores the
  previous site without touching the legacy `/pricing` flow.
