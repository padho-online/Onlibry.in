# LoggerX - Event Catalog

LoggerX is the single authoritative activity system. Google Sheets activity
logging has been retired. This catalog lists every producer that exists in the
codebase today.

BooksEngineX emits `book_read` after meaningful visible reading. The event carries the public book slug, title and time spent. User Activities exposes it under **Book read**.

## Event Envelope

LoggerX accepts one event object or an array of up to 50 objects at
`POST /api/loggerx?action=log_event`. The Vercel proxy forwards the request to
the SubscriptionX Worker and attaches verified identity headers.

```json
{
  "event_id": "client-generated-dedupe-key",
  "event_type": "file_saved",
  "schema_version": "v1",
  "session_id": "anon_...",
  "resource_type": "file",
  "resource_id": "file_123",
  "resource_name": "CPGET 2025.pdf",
  "category": "CPGET",
  "module": "files",
  "source": "web",
  "status": "success",
  "metadata": { "page_path": "/files" },
  "timestamp": 1790000000000
}
```

Rules:

- `event_type` and `module` are required; events missing either are skipped.
- `event_id` is stored as `event_key`; duplicate keys are ignored.
- In production (`SUBSCRIPTION_GATEWAY_SECRET` set), identity is taken only from
  the proxy headers `X-User-Id`, `X-User-Name`, `X-User-Email`, which the Vercel
  proxy fills from a verified Firebase ID token. Any identity in the request body
  is ignored, so a browser cannot impersonate another customer.
- Guests send no token. Their events store `user_id = NULL` and the anonymous
  `session_id`; the admin UI labels them `Guest`.
- `status` is normalised to a known set (`ok`, `success`, `failed`, `pending`,
  `abandoned`, `cached`, `generated`, `served`); unknown values become `ok`.
- Metadata is JSON, truncated to 4000 characters. Passwords, tokens, payment
  credentials and secrets are never logged.
- Ingestion upserts `sub_customer_profiles` and tracks `first_seen_at`,
  `registered_at`, `last_active_at` and `total_sessions`.

## Client Producers

The client queues events, batches up to 20 per request, retries with capped
exponential backoff and flushes on page hide. Logging is always non-blocking.

### Account (`account`)

- `login` - once per browser session, not on every reload.
- `registration` - when a new Firebase user document is created.
- `session_started` - emitted with login/registration.
- `logout` - emitted before sign-out.

### Engagement (`engagement`)

- `page_view`
- `page_leave` (includes `time_spent`)

Admin, login and registration paths are excluded to avoid noise.

### File Library (`files`)

- `file_view` - when a file viewer opens (`has_access`, `is_premium`).
- `file_read` - when the viewer closes, with `time_spent`.
- `file_download` - after a successful download starts.
- `file_saved` - only after a successful save.
- `file_unsaved` - only after a successful unsave.
- `saved_state_synced` - emitted when current saved state is reconciled.

A current saved-file snapshot is also sent to `sync_saved_files` (login) and
`sync_saved_file` (single toggle). The snapshot lives in
`sub_customer_saved_files` and is display state for CRM; it is never used for
entitlement or purchase decisions.

### Search (`search`)

- `search_query` - query, result count, search mode and page path. `status` is
  `no_results` when nothing matched. Queries that look like emails, phone numbers
  or secrets are not recorded.

### Exams (`exams`) and Quizzes (`quizzes`)

- `mock_start`, `quiz_start` - when a fresh attempt loads (no saved progress).
- `mock_complete`, `quiz_complete` - on submit, with score, correct/incorrect,
  unanswered, total questions and time taken.
- `explanation_requested` - reserved integration hook for ExamEngineX.

### Commerce (`commerce`)

- `cart_action` - legacy cart helper.
- `checkout_opened` - checkout modal opened.
- `coupon_applied` - coupon validation succeeded.
- `checkout_abandoned` - Razorpay modal dismissed.
- `payment_failed` - gateway reported a failed payment.
- `payment_<status>` - legacy payment helper.
- `purchase_complete` - legacy purchase helper (server also records it).

### Content (`blog`, `current_affairs`)

- `blog_view` - blog post opened.
- `current_affairs_view` - current-affairs article opened.

### Ads (`ads`)

- `ad_request` - an eligible placement requested an ad.
- `ad_impression` - the ad slot was filled/served.

## Server-Side Events

The Worker writes these itself, with `source = server`:

- `checkout_started`, `order_created` - when an order is created (free or paid).
- `payment_success` - captured payment verified.
- `purchase_complete` - verified fulfillment.
- `subscription_activated` / `subscription_renewed`.
- `package_purchased`.
- `individual_product_purchased`.
- `coupon_redeemed`.
- `subscription_expired` / `subscription_expiring` - lifecycle sweep.

Every server event carries the plan/package name, category, amount and order or
payment id in metadata/resources, so the LoggerX table and CRM profile can show
human-readable activity without extra joins.

## Admin Queries

`GET /api/subscriptionx?action=admin_events` supports server pagination and
filters:

- `q` - search across UID, name, email, resource id and resource name.
- `event_type`, `module`, `category`, `resource_type`, `status`.
- `auth=authenticated|guest`.
- `from` / `to` (epoch ms or ISO date).
- `limit` / `offset`.
- `format=csv` - authorized CSV export, capped at 5000 rows.

`GET ?action=admin_customer_profile&userId=<uid>` returns identity, dates,
sessions, current saved files, save/unsave history, views, downloads, searches,
exam performance, orders, subscriptions, refunds, preferred categories/subjects,
recommendations and a full timeline.

## Analytics Usage

- Content: `file_view`, `file_read`, `file_download`, `file_saved`,
  `file_unsaved`, `search_query`. The content section reports most viewed,
  most downloaded, most saved, save-to-download conversion, top categories and
  subjects, search demand and zero-result searches.
- Exams: `mock_start`, `mock_complete`, `quiz_start`, `quiz_complete` with score
  and category performance.
- Funnel: visitors -> content -> search -> saved -> checkout -> purchase, plus
  orders created/paid and conversion percentages.
- CRM: segments (VIP, active, at risk, churned, new), spend and last active.
- Recommendations: saves carry the highest weight, then purchases, downloads,
  exam activity, reads, views, searches and page views, with exponential decay.
  Unsaves subtract signal. Already-owned plans/packages are excluded.

## Retention and Privacy

`sub_settings` seeds `logger_retention_days` (365),
`logger_rate_limit_per_minute` (300), `privacy_personalization` (true) and
`recommendation_saved_weight` (6). Rate limiting is enforced per user per minute
at ingestion; batches are deduplicated by `event_key`. Recommendation output
never calls Gemini.
