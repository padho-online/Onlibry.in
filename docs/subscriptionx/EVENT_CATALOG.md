# LoggerX - Event Catalog

## Event Envelope

LoggerX accepts one event object or an array of up to 50 objects at
`POST /api/loggerx?action=log_event`.

```json
{
  "event_id": "optional-client-dedupe-key",
  "event_type": "file_view",
  "schema_version": "v1",
  "user_id": "firebase-uid-or-null",
  "session_id": "session_...",
  "resource_type": "file",
  "resource_id": "file_123",
  "category": "CPGET",
  "module": "files",
  "source": "web",
  "metadata": {
    "page_path": "/files",
    "file_name": "CPGET 2025.pdf"
  },
  "timestamp": 1790000000000
}
```

Rules:

- `event_type` and `module` are required; events missing either are skipped.
- `event_id` is optional. When supplied it is stored as `event_key`; duplicates are
  ignored (returns `ingested: 0`).
- In production (`SUBSCRIPTION_GATEWAY_SECRET` set), the Worker derives `user_id`
  only from the verified Firebase token forwarded by the proxy. A client-supplied
  `user_id` is ignored to prevent impersonation.
- Metadata is stored as JSON, truncated to 4000 characters.
- Ingestion also upserts a `sub_customer_profiles` row for signed-in users.

## Events Currently Emitted by the Client

### Account

- `login` (module `account`)

### Engagement

- `page_view` (module `engagement`)
- `page_leave` (module `engagement`, includes `time_spent`)

### File Library

- `file_view` (module `files`)
- `file_read` (module `files`, includes time spent)
- `file_saved` (module `files`)

### Search

- `search_query` (module `search`, includes query and result count)

### Exams

- `mock_complete` (module `exams`, result summary)
- `quiz_complete` (module `quizzes`, result summary)

### Commerce

- `purchase_complete` (legacy helper and server-side fulfillment)
- `payment_<status>` (for example `payment_success`, `payment_failed`)
- `cart_action` or the specific action passed by the legacy cart helper

## Events Written Server-Side

- `checkout_start` - created when a checkout order is created.
- `purchase_complete` - written after verified fulfillment.

## Analytics Usage

The analytics engine reads these event types directly:

- Content: `file_view`, `file_read`, `file_download`, `search_query`
- Exams: `mock_start`, `mock_complete`, `quiz_start`, `quiz_complete`
- CRM / segmentation: any event with `category`, `user_id`, `module` or `metadata`
- Recommendations: weighted activity (`purchase_complete`, downloads, mock/quiz
  completion, views, searches) with exponential time decay over 45 days.

New event types can be ingested without a schema change; they simply contribute to
general activity and the customer's `last_active_at`.
