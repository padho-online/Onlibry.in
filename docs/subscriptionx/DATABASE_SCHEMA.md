# SubscriptionX - Database Schema

Database: Cloudflare D1 `onlibry-subscriptionx-db`
(`80f083c2-2040-4dc2-a573-da512bc51bf9`).

Migrations:

- `subscriptionx/migrations/0001_subscriptionx_init.sql` - base schema.
- `subscriptionx/migrations/0002_subscriptionx_hardening.sql` - settings, order
  linkage, refund gateway id, LoggerX event key and indexes.

SQLite stores timestamps as Unix milliseconds (`INTEGER`) and JSON as `TEXT`.
Boolean values are stored as `0`/`1`.

## Catalog

### `sub_plans`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | TEXT PK | `plan_...` |
| `name`, `description`, `icon` | TEXT | Display fields. |
| `category` | TEXT | Category scope used by `category` plans. |
| `plan_type` | TEXT | `complete`, `category`, `custom`, `all_website`. |
| `original_price`, `selling_price` | REAL | INR. |
| `currency` | TEXT | Default `INR`. |
| `validity_duration`, `validity_unit` | INTEGER/TEXT | `days`, `months`, `years`, `lifetime`. |
| `is_lifetime`, `is_renewable`, `is_featured` | INTEGER | Flags. |
| `popular_label`, `display_order` | TEXT/INTEGER | Display metadata. |
| `status` | TEXT | `active`, `inactive`, `archived`. |
| `visibility` | TEXT | `public`, `hidden`. |
| `start_date`, `end_date` | TEXT | Optional ISO schedule. |
| `included_benefits`, `excluded_benefits` | TEXT JSON | String arrays. |
| `terms_conditions` | TEXT | Display text. |
| `active_version_id` | TEXT | Latest `sub_plan_versions.id`. |
| `created_at`, `updated_at` | INTEGER | Milliseconds. |

### `sub_plan_versions`

Immutable snapshots: `id`, `plan_id`, `version_number`, `snapshot` (full row JSON),
`created_at`. A new version is written on every plan save.

### `sub_packages`

`id`, `name`, `description`, `thumbnail`, `original_price`, `selling_price`,
`currency`, `validity_duration`, `validity_unit`, `is_lifetime`, `is_featured`,
`display_order`, `status`, `visibility`, `inclusion_mode` (`static`/`dynamic`),
`included_content` (JSON selector array), `excluded_content`, `ad_free_benefits`,
`download_permissions`, `active_version_id`, `created_at`, `updated_at`.

Content selectors are objects such as `{ "type": "file", "id": "file_123" }`,
`{ "type": "category", "id": "CPGET" }`, `{ "type": "subject", "id": "Mathematics" }`
or `{ "type": "all_website", "id": "*" }`.

### `sub_package_versions`

`id`, `package_id`, `version_number`, `snapshot`, `created_at`.

### `sub_plan_packages`

`plan_id`, `package_id`, composite primary key. Links plans to included packages.

## Subscriptions & Access

### `sub_subscriptions`

`id`, `user_id`, `plan_id`, `plan_version_id`, `status` (`pending`, `trial`,
`active`, `expiring_soon`, `expired`, `cancelled`, `suspended`, `refunded`,
`revoked`), `starts_at`, `expires_at` (nullable for lifetime), `is_lifetime`,
`auto_renew`, `order_id`, `created_at`, `updated_at`.

### `sub_entitlements`

`id`, `user_id`, `source_type` (`subscription`, `package`, `individual`, `trial`,
`admin_grant`), `source_id`, `resource_type` (`file`, `folder`, `mock`, `quiz`,
`category`, `subject`, `all_website`, `ad_free`), `resource_id`, `starts_at`,
`expires_at`, `download_allowed`, `ad_free`, `status` (`active`, `expired`,
`revoked`), `created_at`, `updated_at`.

`0002` adds `order_id` for order-to-entitlement traceability.

## Commerce

### `sub_orders`

`id`, `user_id`, `razorpay_order_id` (unique), `razorpay_payment_id`, `item_type`
(`plan`, `package`, `individual`), `item_id`, `amount` (INR), `currency`,
`discount_amount`, `coupon_code`, `status` (`created`, `paid`, `failed`,
`refunded`, `partially_refunded`), `snapshot` (JSON), `created_at`, `updated_at`.

`0002` adds `fulfilled_at`.

### `sub_payments`

`id`, `order_id`, `razorpay_payment_id` (unique), `razorpay_signature`, `amount`,
`currency`, `method`, `status`, `created_at`.

### `sub_refunds`

`id`, `payment_id`, `order_id`, `user_id`, `amount`, `reason`, `status`,
`created_at`.

`0002` adds `razorpay_refund_id`.

### `sub_coupons`

`id`, `code` (unique), `description`, `discount_type` (`percentage`/`fixed`),
`discount_value`, `min_order_amount`, `max_discount`, `valid_from`, `valid_until`,
`total_limit`, `user_limit`, `used_count`, `applicable_plans` (JSON),
`applicable_packages` (JSON), `status` (`active`/`inactive`), `created_at`.

### `sub_coupon_redemptions`

`id`, `coupon_id`, `user_id`, `order_id`, `discount_amount`, `created_at`.
Redemption IDs are deterministic per order+coupon, so fulfillment retries cannot
double-count usage.

## LoggerX / CRM / Operations

### `sub_activity_events`

`id`, `event_type`, `schema_version`, `user_id`, `session_id`, `resource_type`,
`resource_id`, `category`, `module`, `source`, `metadata` (JSON), `timestamp`.

`0002` adds nullable `event_key` with a unique index for optional client-side
idempotency.

`0003` adds trusted identity and display columns plus query indexes:

- `user_name`, `user_email` - snapshots of the proxy-verified Firebase profile.
- `resource_name` - human-readable file/plan/package/quiz name.
- `status` - normalised outcome (`ok`, `success`, `failed`, `pending`,
  `abandoned`, `cached`, `generated`, `served`, `no_results`, ...).
- Indexes on `timestamp`, `event_type`, `module`, `user_id`, `category`,
  `resource_type/resource_id` and `event_key` so admin search, CRM timelines and
  analytics run as indexed queries instead of full-table scans.

### `sub_customer_saved_files`

Added by `0003`. Current saved-file snapshot for CRM display only
(`user_id`, `file_id`, `file_name`, `category`, `saved_at`, `updated_at`,
`is_saved`). It is never consulted for entitlement or purchase decisions; those
stay on `sub_entitlements` / `sub_subscriptions` / Firestore.

### `sub_customer_profiles`

`user_id` PK, `name`, `email`, `phone`, `registered_at`, `last_active_at`,
`total_spend`, `segments` (JSON), `preferred_categories` (JSON), `notes`,
`updated_at`. Upserted by LoggerX ingestion and payment fulfillment.

`0003` adds `display_name`, `first_seen_at` and `total_sessions` so CRM can show
the verified identity, first activity and session count even before the customer
has registered a full profile.

### `sub_notifications`

`id`, `user_id`, `title`, `message`, `type`, `link`, `is_read`, `created_at`.

### `sub_audit_logs`

`id`, `admin_id`, `action`, `target_type`, `target_id`, `details` (JSON),
`timestamp`.

### `sub_daily_analytics`

`date` PK, `active_users`, `new_users`, `gross_revenue`, `refunds`, `orders_count`,
`subscriptions_active`, `metrics_json`, `updated_at`. Reserved for periodic
precomputation; current analytics are computed on read.

### `sub_settings`

Added by `0002`: `key` PK, `value` TEXT, `updated_at`.

`0003` seeds LoggerX/privacy policy keys:

- `logger_retention_days = 365`
- `logger_rate_limit_per_minute = 300`
- `privacy_personalization = true`
- `recommendation_saved_weight = 6`

Default rows inserted by `0002`:

- `storefront_enabled = true`
- `support_email = support@onlibry.in`
- `currency = INR`
- `expiring_soon_days = 7`
- `refund_window_days = 7`
- `recommendation_weights = {"category":35,"recency":25,"subject":20,"popularity":10,"freshness":10}`

## Seed Data

The schema intentionally contains no plans, packages or coupons. Pricing and
content scope are business decisions and must be created in
**Admin -> SubscriptionX** after deployment. Until then the storefront shows its
empty state and links to the legacy pricing page.
