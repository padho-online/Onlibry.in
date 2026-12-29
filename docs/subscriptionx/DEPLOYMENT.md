# SubscriptionX - Deployment Guide

## CurrentAffairsX canonical analytics release (29 December 2026)

- Apply additive `0037_current_affairs_canonical_views.sql` before deploying the updated SubscriptionX Worker. Production `onlibry-subscriptionx-db` accepted it with `npx wrangler@4 d1 migrations apply onlibry-subscriptionx-db --remote --config subscriptionx/wrangler.toml --force` (21 commands, ledger updated). Apply additive `currentaffairsx/migration-canonical-v6.sql` to `onlibry-blog-db` directly via `wrangler d1 execute --remote --file` because that database has no migrations ledger (production result: 7 queries, 4,219 rows read, 2,094 rows written).
- Deploy order: migration 0037 and CAX v6 migration, then `onlibry-subscriptionx`, then `onlibry-blog-api` (imports `currentaffairsx/worker.js`), then the matching production frontend on `onlibry-web`. No bindings, routes, crons, secrets or env vars change; use `--keep-vars` when redeploying.
- Both migrations are additive: canonical CAX tables/indexes/triggers and `article_drafts`/`cax_runtime_state` plus indexes. Worker rollback can leave them in place; do not drop these tables/triggers or rewrite legacy counters/events.
- Released 29 December 2026 from code commit `4e21c3b`: `onlibry-subscriptionx` deployment `108b4666-87f6-4e1e-9bde-0c9183edbded` / version `d67ffea0-c237-44f4-9824-7493e8292465` (rollback `1be58946-f526-4c9f-b9b9-d80013398ea3`), `onlibry-blog-api` deployment `9b81a8fb-a22e-4a7b-b265-f2fc991ac9be` / version `044474d8-0f47-4492-b7b1-a410b9e572fa` (rollback `38ac6817-32c8-444e-986c-a97bbf329857`), `onlibry-web` deployment `7e7cf979-890a-4ffd-97e4-0f666983f54f` / version `8e247b90-854c-4650-ab5d-148a7a83a1cd` (pre-release rollback `7402d573-a610-46e4-bec0-267271e16c21`; intermediate version `778acb17-0349-4c1d-950a-9edaa3d6d86c` was deployed at 07:36:25 UTC by a separate/automatic Wrangler deployment before the named release).
- Direct production D1 verification reads observed 4,284 rows total (60 pre-migration schema + 4,219 CAX migration + 5 indexed canonical checks), leaving 5,716 of the 10,000-row budget for direct reads; bounded HTTP-path reads are not CLI-metered. Controlled production event verified one canonical view with exact retry dedup. GitHub Actions deploy was not relied on; manual Wrangler OAuth deployment was used (prior release's Actions deploy was skipped due to unset `CLOUDFLARE_ACCOUNT_ID`). Firestore composite index creation remains unavailable (403); CAX-10 uses existing deployed indexes with bounded post-filtering.

## Canonical blog analytics release (28 December 2026)

- Apply `0036_blog_canonical_views.sql` before deploying the updated SubscriptionX Worker. It was applied to production `onlibry-subscriptionx-db` with `npx wrangler@4 d1 migrations apply onlibry-subscriptionx-db --remote --config subscriptionx/wrangler.toml --force` (21 commands).
- Deploy `subscriptionx/wrangler.toml` and `blog-api/wrangler.toml` from the same verified commit, then publish the matching frontend build. No bindings, routes, cron expressions or secrets change.
- The migration is additive (`blog_canonical_views`, `blog_view_receipts`, summary tables, indexes and atomic triggers). Worker rollback can leave it in place; do not drop these tables while preserving the database.
- Production checks should remain bounded: one homepage, one blog listing/article, read-only `/api/post/:slug` increment check, one controlled qualified visit/dedup check, and Master Blogger/Analytics/LoggerX load. No bulk event or post scans.
- Released 28 December 2026 from code commit `488bac1`: `onlibry-subscriptionx` deployment `ffedbabf-80f9-4964-950f-fc682fa0db76` / version `1be58946-f526-4c9f-b9b9-d80013398ea3` (rollback `a85936e0-74b4-4adb-9bdd-644bcdf89339`), `onlibry-blog-api` deployment `7424910c-a4ab-49cf-bea8-870a3ed656f1` / version `38ac6817-32c8-444e-986c-a97bbf329857` (rollback `e11b20b3-9393-49bc-bbfa-54b60f346672`), and `onlibry-web` deployment `968e1d9f-2bfd-41ff-8e13-da6e33337b7e` / version `764acd6c-4c69-4546-84ec-83c7b6b38b41` (rollback `28d1ab04-83c8-4596-a10c-f819e3f39ec2`). GitHub Actions deploy job was skipped because repo variable `CLOUDFLARE_ACCOUNT_ID` is unset; manual Wrangler OAuth deploy was used. Bounded production verification passed; direct verification reads observed 130 rows total, legacy blog views unchanged, one controlled canonical view with exact retry dedup.

## Current Deployment State (2026-12-06)

Verified code commit: `a38ec1c`.

| Item | Status |
| --- | --- |
| D1 database | Created: `onlibry-subscriptionx-db` (`80f083c2-2040-4dc2-a573-da512bc51bf9`) |
| Migration 0001 | Applied remotely. |
| Migration 0002 | Applied remotely (13 commands). |
| Migration 0003 | Applied remotely (15 queries; LoggerX identity/Saved Files). |
| Worker | Deployed: `onlibry-subscriptionx` at `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev` (version `884b01dc-7ae5-4933-8597-e10f28f21f0a`). |
| Worker gateway secret | `SUBSCRIPTION_GATEWAY_SECRET` set. Direct unauthenticated calls return 401. |
| Vercel production env | `SUBSCRIPTION_GATEWAY_SECRET` set; `VITE_LOGS_SHEET_API_URL` removed from Production and Preview. |
| Razorpay keys in Worker | **Set** (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) after founder authorization. |
| Razorpay webhook | **Active**: `U8qVvpMwViPDdB` -> `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook`; `payment.authorized`, `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`. |
| Real payments | Keys and webhook are configured, but no real transaction or refund has been initiated. Founder confirmation is still required before the first live payment. |
| Frontend routes | Prepared in the branch but not deployed to production. Legacy `/pricing` remains live. See `FRONTEND_DEPLOYMENT.md`. |
| Catalog data | Empty by design; plans/packages/coupons must be created in the admin console. |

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

Set secrets without printing them (Windows CMD, run from the repository root).
Each command prompts for the value; paste it at the prompt and press Enter:

```bat
npx wrangler@4 secret put SUBSCRIPTION_GATEWAY_SECRET --config subscriptionx\wrangler.toml
npx wrangler@4 secret put RAZORPAY_KEY_ID --config subscriptionx\wrangler.toml
npx wrangler@4 secret put RAZORPAY_KEY_SECRET --config subscriptionx\wrangler.toml
npx wrangler@4 secret put RAZORPAY_WEBHOOK_SECRET --config subscriptionx\wrangler.toml
```

Verify names only (values are never shown):

```bat
npx wrangler@4 secret list --config subscriptionx\wrangler.toml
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

## Razorpay Webhook Setup (configured)

Webhook URL (the `?action=razorpay_webhook` query string is required):

```
https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook
```

Required events:

- `payment.authorized`
- `payment.captured`
- `payment.failed`
- `refund.created`
- `refund.processed`

The webhook secret is the same `RAZORPAY_WEBHOOK_SECRET` already used by the
legacy Vercel endpoint, so the Worker and the legacy route stay in sync. It must
never be committed; set it only through `wrangler secret put` and the Razorpay
dashboard.

The webhook endpoint deliberately bypasses the internal gateway secret because
Razorpay cannot send it. It is authenticated by `X-Razorpay-Signature` instead.
A synthetic signed request with an unknown order returns
`{"success":true,"ignored":"unknown_order"}` without creating a payment.

## Verification

```bash
# Direct Worker call without the gateway secret must be rejected.
curl -s -o - -w '\n%{http_code}\n' \
  'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=public_settings'
# -> 401 {"error":"Unauthorized gateway"}

# Webhook route must reject unsigned bodies with 401 once its secret is set.
curl -s -o - -w '\n%{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -d '{}' \
  'https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook'
```

After the frontend is deployed, verify through the site:

1. `/subscriptionx` loads plans (or the documented empty state).
2. Admin can create a plan/package in `/admin/subscriptionx`.
3. A zero-price plan activates without Razorpay.
4. A paid checkout creates a Razorpay order; completing a real payment still
   requires founder confirmation per transaction.

## Rollback

- Worker: `npx wrangler@4 deployments list --config subscriptionx/wrangler.toml`,
  then roll back to the previous version if needed.
- Migrations are additive. Do not drop SubscriptionX tables while preserving the
  D1 database; disabling the storefront is done with the `storefront_enabled`
  setting, not by deleting data.
- Frontend: the routes are additive. Reverting the branch commit restores the
  previous site without touching the legacy `/pricing` flow.
