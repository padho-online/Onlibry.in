# SubscriptionX - Razorpay Credentials and Webhook

No secret value is stored in this document. All checks below were done by
inspecting presence and by calling Razorpay's read-only webhook API; values were
never printed.

## Where the credentials exist

| Location | `RAZORPAY_KEY_ID` / `VITE_RAZORPAY_KEY_ID` | `RAZORPAY_KEY_SECRET` | `RAZORPAY_WEBHOOK_SECRET` |
| --- | --- | --- | --- |
| Vercel (Production) | present | present | present |
| Vercel (Preview) | present | absent | present |
| Main repo `.env` | present | present | present |
| SubscriptionX Worker | set | set | set |
| Legacy code (`lib/payment-core.js`, `api/razorpay-webhook.js`) | reads Vercel env | reads Vercel env | reads Vercel env |
| Local `server.js` | env-first (no fallback) | env-only (no fallback) | n/a |

## Reuse verdict

The original live credentials are **retrievable and reusable**:

- The live key id and secret in the local `.env` match the live values that were
  previously hardcoded in `server.js`, and Razorpay accepted them for an
  authenticated webhook API call (HTTP 200).
- `RAZORPAY_WEBHOOK_SECRET` is present in the `.env` and in Vercel, and it was
  used to sign a synthetic request that the Worker accepted.

The Worker now has all three values. No key was regenerated, revoked or
invalidated.

## Security finding (important)

Until this change, the live key secret was hardcoded in the tracked file
`server.js` (and the live key id in `src/services/razorpay.js`), so it exists in
Git history. Anyone with repository access can read it.

- The hardcoded fallbacks have been removed from source.
- This does **not** remove the value from history.
- Rotation is recommended at the founder's convenience. It is not required for
  the integration to work today, and no key has been revoked.

## Required environment variable names

Worker (Cloudflare):

- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `SUBSCRIPTION_GATEWAY_SECRET` (already set)

Vercel:

- `VITE_RAZORPAY_KEY_ID` (publishable key id, used by checkout)
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET` (legacy server-side payment verification)
- `RAZORPAY_WEBHOOK_SECRET` (legacy webhook route)

## Windows CMD commands (from the repository root)

```bat
npx wrangler@4 secret put RAZORPAY_KEY_ID --config subscriptionx\wrangler.toml
npx wrangler@4 secret put RAZORPAY_KEY_SECRET --config subscriptionx\wrangler.toml
npx wrangler@4 secret put RAZORPAY_WEBHOOK_SECRET --config subscriptionx\wrangler.toml
npx wrangler@4 secret list --config subscriptionx\wrangler.toml
```

Each `secret put` prompts for the value. Paste it at the prompt; do not put it in
the command line or in a script that is committed.

## Webhook

- URL: `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook`
- Razorpay webhook id: `U8qVvpMwViPDdB` (active)
- Events: `payment.authorized`, `payment.captured`, `payment.failed`,
  `refund.created`, `refund.processed`
- Secret: `RAZORPAY_WEBHOOK_SECRET`, the same value already used by the legacy
  Vercel webhook route.

The endpoint verifies `X-Razorpay-Signature` with HMAC-SHA256 over the raw body.
`payment.authorized` attempts a capture and grants access only after Razorpay
reports `captured`; `payment.failed` never grants access; refund events only
update refund status. Amount mismatches are audited and rejected.

## Safe key rotation procedure (only after approval)

1. In Razorpay Dashboard -> Account & Settings -> API Keys, generate a new live
   key. Keep the old key active.
2. Update the Worker and Vercel values with the new key id/secret using
   `wrangler secret put` and `vercel env add` (or the dashboard). Never commit
   the values.
3. Redeploy the Worker if required and create a new Vercel deployment so the
   build picks up `VITE_RAZORPAY_KEY_ID`.
4. In Razorpay Dashboard -> Webhooks, edit webhook `U8qVvpMwViPDdB`, set a new
   secret, and update `RAZORPAY_WEBHOOK_SECRET` on both the Worker and Vercel.
5. Run one low-value live payment **only after explicit confirmation**, then a
   test refund, and confirm D1/Firestore entitlement, LoggerX events and the
   refund status.
6. Revoke the old API key only after both integrations are verified.

## Additional access / permissions needed

- Razorpay Dashboard access (or API-key permission) to manage webhooks and rotate
  keys. The current live keys can already read/create webhooks.
- Google account access to delete the retired logging Apps Script deployment
  (see `LEGACY_LOGGING_RETIREMENT.md`).
- Vercel project access to change environment variables and trigger the frontend
  deployment.
- Cloudflare account access (already used here) for Worker secrets and D1.
- Founder confirmation before the first real payment or refund.
