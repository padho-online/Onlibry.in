# SubscriptionX - Migration Report

## Scope

This branch adds SubscriptionX alongside the existing site. It does not rewrite or
delete existing Firestore purchase data, and it does not migrate legacy buyers into
the new D1 ledger.

## What Was Migrated

- None of the existing production purchase/subscription records were bulk-imported
  into D1. They remain in Firestore and continue to drive access on the current
  `/pricing`, FileViewer, MockTests and Quizzes flows.
- The D1 database was created fresh with `0001_subscriptionx_init.sql` and hardened
  with `0002_subscriptionx_hardening.sql`.
- `0002` inserted only non-business default settings; no plans, packages, coupons or
  user records were seeded.

## Ongoing Bridge for New Purchases

After a new SubscriptionX payment, free checkout or admin grant, the Vercel proxy
mirrors the active entitlements into the legacy `users/{uid}` document:

- `subscription` (only extended, never shortened)
- `purchasedFiles`
- `purchasedFolders`
- `purchasedMockTests`
- `purchasedQuizzes`

This lets existing pages unlock for new SubscriptionX buyers without changing those
pages.

## Legacy Buyers

Legacy purchases are **not** visible in the SubscriptionX customer portal yet. They
continue to work through the existing Firestore gating. A reconciliation/import pass
is still required if the portal must display historical purchases or if the site is
later switched to D1-only entitlement checks.

## Rollback

- No destructive migration was run.
- Dropping SubscriptionX tables would only remove the new ledger; it would not affect
  Firestore or legacy purchases.
- The new frontend routes are additive and can be reverted independently.
