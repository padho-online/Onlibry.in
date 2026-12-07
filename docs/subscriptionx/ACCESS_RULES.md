# SubscriptionX - Entitlement & Access Rules

## Evaluation Function

`evaluateAccess(db, { userId, resourceType, resourceId, category, subject, isFreeResource })`
in `subscriptionx/worker.js` is the single decision function used by the
`evaluate_access` action and by tests. Callers are responsible for checking that the
resource exists and is published before calling it.

Resource types accepted: `file`, `folder`, `mock`, `quiz`, `category`, `subject`,
`all_website`, `ad_free`. Normalization maps `pdf` -> `file` and
`mocktest`/`mock-test`/`test` -> `mock`.

## Decision Order

1. **Explicitly free resource** - `isFreeResource = true` -> allow (`free_content`).
2. **No identity** - allow only if the resource was explicitly marked free;
   otherwise deny with `login_required`.
3. **Active direct entitlement** - match `sub_entitlements` rows for the user where:
   - `status = 'active'`,
   - `starts_at <= now`, and `expires_at` is null or in the future,
   - `resource_type = 'all_website'`, or
   - same `resource_type` with `resource_id = requested id` or `'*'`, or
   - `resource_type = 'category'` matching the requested category (case-insensitive), or
   - `resource_type = 'subject'` matching the requested subject (case-insensitive).
4. **Live subscription rules** - for subscriptions in `active`, `trial` or
   `expiring_soon` that are inside their start/expiry window:
   - plan type `complete` or `all_website` -> allow everything;
   - plan type `category` matching the requested category -> allow;
   - packages linked to the plan -> allow when an included selector matches the
     resource type/id, category or subject.
5. **Deny** - return `allowed: false`, `reason: 'subscription_required'`.

There is no implicit admin bypass in `evaluateAccess`. Admins receive access through
the normal entitlement path or by issuing an explicit admin grant in the console.

## Package Semantics

- `inclusion_mode = 'static'` and `'dynamic'` are both evaluated from the package's
  `included_content` selectors (`{ type, id }` entries).
- Supported selectors: exact resources (`file`/`folder`/`mock`/`quiz` with an id),
  `category`, `subject`, `all_website`.
- `dynamic` does **not** mean "unlock everything". A dynamic package with no
  selectors grants nothing. Add category/subject/resource selectors to define its
  scope.
- `all_website` is the only wildcard selector and must be added deliberately.

## Subscription & Expiry

- Expired subscriptions and entitlements are swept on customer reads and become
  `expired`; they no longer match access checks.
- A later renewal extends from the later of `now` or the current expiry for the same
  plan/package, so early renewal never shortens remaining time.
- A revoked subscription does not revoke a separate valid individual/package
  entitlement; each source is evaluated independently.
- Lifetime plans have `expires_at = NULL` and remain active until explicitly revoked.

## Response Payload

```json
{
  "allowed": true,
  "reason": "active_subscription",
  "entitlementSource": "subscription:sub_...",
  "expiresAt": 1765000000000,
  "downloadAllowed": true,
  "adFree": true
}
```

`reason` values include `free_content`, `login_required`, `active_entitlement`,
`active_subscription`, `subscription_package`, `subscription_required`.

## Firestore Bridge

After a verified payment, free checkout or admin grant, the Vercel proxy copies the
active SubscriptionX entitlements into the legacy `users/{uid}` shape
(`subscription`, `purchasedFiles`, `purchasedFolders`, `purchasedMockTests`,
`purchasedQuizzes`). This keeps the already-shipped FileViewer/MockTests/Quizzes
gating working while those pages still read Firestore. The bridge mirrors
`all_website`, `file`, `folder`, `mock` and `quiz` entitlements. `category`/`subject`
entitlements are enforced by SubscriptionX `evaluate_access`; they are not expanded
into individual Firestore resource ids yet.

The mirror:

- only adds access or extends an existing `endDate`;
- never shortens an existing subscription;
- never deletes purchase history;
- can be disabled with `SUBSCRIPTION_FIRESTORE_MIRROR=false`.

## Phase 1 marking correction, 7 December 2026

Administrator markings determine Free or Paid for files, mock tests and quizzes. Free permits reading or starting an exam regardless of stored price. Paid requires an applicable entitlement. Individual checkout requires a valid positive configured price. Missing or conflicting markings and invalid Paid prices require administrator review. Preserve configured prices when switching markings. Evaluate downloads, eligible advertising and explanations independently. An entitlement personalizes access while preserving the Paid classification.

A read-only live catalog query grouped active published files by is_premium: 504 Free and 329 Paid. All 833 had positive numeric prices. Zero rows were written. Production release remains blocked pending settlement, action-specific explanations, staged browser verification, recovery and rollback, and financial reconciliation. Keep the student cutover pending founder approval.
