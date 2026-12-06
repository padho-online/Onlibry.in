# SubscriptionX - API Contracts

## Base URLs

| Path | Purpose |
| --- | --- |
| `/api/subscriptionx?action=<action>` | Customer/storefront/admin API (rewritten to `api/indexx.js?engine=subscriptionx`). |
| `/api/loggerx?action=log_event` | LoggerX event ingestion (rewritten to `api/indexx.js?engine=loggerx`). |
| `https://onlibry-subscriptionx.<account>.workers.dev/?action=razorpay_webhook` | Razorpay webhook (configured directly in Razorpay, not through Vercel). |

All browser calls go through the Vercel proxy. The Worker requires the internal
gateway Bearer secret on every action except `razorpay_webhook`.

## Authentication Rules

- **Public** actions work without a Firebase session (the proxy still supplies the
  internal gateway secret).
- **User** actions require `Authorization: Bearer <Firebase ID token>`; the proxy
  derives `uid` from the verified token.
- **Optional user** actions verify a token when present; otherwise they run as guest.
- **Admin** actions (`admin_*`) require a verified IndexX admin. The proxy forwards
  the verified admin uid as `X-Admin-Id`.
- The proxy also forwards the verified Firebase `X-User-Name` and `X-User-Email`
  claims. LoggerX stores those snapshots for search and CRM display.
- Client-supplied `userId` / `adminId` are removed by the proxy and are ignored by
  the Worker whenever `SUBSCRIPTION_GATEWAY_SECRET` is configured. Client-supplied
  names/emails are ignored as well.

## Public / Storefront

| Method | Action | Auth | Description |
| --- | --- | --- | --- |
| GET | `public_settings` | public | Storefront flag, support email, currency. |
| GET | `plans` | public | Active, public, in-window plans with attached package summaries. |
| GET | `packages` | public | Active, public packages with parsed content. |
| POST | `validate_coupon` | optional | Validate a coupon for `itemType` + `itemId`; returns discount and final amount. |
| POST | `evaluate_access` | optional | Evaluate `resourceType`, `resourceId`, `category`, `subject`, `isFreeResource`. |
| GET | `recommendations` | optional | Personalized plans/packages, top categories/subjects and reason. |
| POST | `log_event` | optional | Ingest one event or an array (max 50) into LoggerX. Trusted identity comes from proxy headers. |
| POST | `sync_saved_files` | user | Replace the current saved-file snapshot (max 500 files) for CRM display. |
| POST | `sync_saved_file` | user | Add/remove one current saved file (`fileId`, `isSaved`). |

## Checkout & Customer

| Method | Action | Auth | Description |
| --- | --- | --- | --- |
| POST | `create_order` | user | Creates a Razorpay order server-side, or fulfills a zero-value order immediately. Body: `itemType` (`plan`/`package`), `itemId`, optional `couponCode`. |
| POST | `verify_payment` | user | Verifies Razorpay HMAC, re-fetches the payment, checks order and amount, then fulfills idempotently. Body: `orderId`, `razorpayPaymentId`, `razorpayOrderId`, `razorpaySignature`. |
| POST | `reconcile_payment` | user | Reconciles a captured payment when the browser verification callback was lost. Body: `orderId`, `paymentId`. |
| GET | `my_subscriptions` | user | Active/historical subscriptions, active entitlements, paid orders, purchases and unread count. |
| GET | `my_purchases` | user | Order history with parsed snapshots. |
| GET | `my_notifications` | user | Latest 100 notifications. |
| POST | `mark_notification_read` | user | Body `id`, or `id: "all"`. |
| POST | `cancel_autorenew` | user | Body `subscriptionId`; turns auto-renew off without removing current access. |

## Admin

All admin endpoints require a verified IndexX admin.

| Method | Action | Description |
| --- | --- | --- |
| GET | `admin_settings` | Storefront and policy settings. |
| POST | `admin_save_settings` | Update settings key/value pairs. |
| GET | `admin_analytics` | `section` = overview, revenue, crm, content, search, exams, funnel, retention, recommendations, conversion. |
| GET | `admin_plans` | All plans including inactive/archived. |
| POST | `admin_save_plan` | Create/update a plan, package links and version snapshot. |
| POST | `admin_archive_plan` | Set plan status (`archived` by default). |
| GET | `admin_plan_versions` | Immutable plan version snapshots (`id`). |
| GET | `admin_packages` | All packages. |
| POST | `admin_save_package` | Create/update a package and version snapshot. |
| POST | `admin_archive_package` | Set package status. |
| GET | `admin_package_versions` | Immutable package version snapshots (`id`). |
| GET | `admin_catalog` | Files/folders/mock tests/quizzes/categories used by the package selector. |
| GET | `admin_subscriptions` | Subscription list with filters. |
| POST | `admin_update_subscription` | Change status/expiry/auto-renew and optionally revoke entitlements. |
| GET | `admin_customers` | Searchable CRM profiles with segments and spend. |
| GET | `admin_customer_profile` | Full CRM profile: identity, dates, sessions, current saved files, save/unsave history, views, downloads, searches, exam performance, orders, subscriptions, refunds, preferences, recommendations and timeline (`userId`). |
| POST | `admin_save_customer` | Save notes/segments/contact fields. |
| GET | `admin_payments` | Payment list filtered by status. |
| GET | `admin_refunds` | Refund records. |
| POST | `admin_create_refund` | Create a Razorpay refund and update local status. |
| GET | `admin_coupons` | Coupon list. |
| POST | `admin_save_coupon` | Create/update coupon. |
| POST | `admin_toggle_coupon` | Activate/deactivate coupon. |
| GET | `admin_entitlements` | Entitlement list with user/resource filters. |
| POST | `admin_grant_access` | Manual entitlement grant (mirrored to Firestore). |
| POST | `admin_revoke_entitlement` | Revoke an entitlement. |
| GET | `admin_events` | LoggerX event explorer. Server pagination and filters: `q`, `event_type`, `module`, `category`, `resource_type`, `status`, `auth` (`authenticated`/`guest`), `from`, `to`, `limit`, `offset`. `format=csv` returns an authorized CSV export capped at 5000 rows. |
| GET | `admin_notifications` | Recent outbound notifications. |
| POST | `admin_send_notification` | Send an in-app notification. |
| GET | `admin_audit_logs` | Admin audit trail. |

## Razorpay Webhook

- URL: `...workers.dev/?action=razorpay_webhook`
- Signature header: `X-Razorpay-Signature` (HMAC-SHA256 over the raw body).
- Handled events: `payment.captured`, `payment.authorized`, `payment.failed`,
  `refund.created`, `refund.processed`.
- `payment.authorized` triggers a capture attempt; entitlements are granted only
  after Razorpay reports the payment as `captured`.
- Amount is checked against the stored order before fulfillment.
- Unknown orders/events return HTTP 200 with `ignored` so Razorpay does not retry
  indefinitely.

## Response Shape

Successful responses use:

```json
{ "success": true, "...": "action-specific data" }
```

Errors use a non-2xx status and:

```json
{ "error": "Human-readable message" }
```

Common statuses: `400` invalid input/coupon, `401` missing/invalid auth or gateway
secret, `403` not the owner/admin, `404` unavailable item, `409` payment/order
conflict, `502` upstream gateway failure, `503` payment gateway not configured.
