# Firebase rules verification and deployment

## Current state

`firestore.rules` was rewritten on 2026-12-07 to remove the catch-all
`allow read` / `allow write` rules that OR-overrode every specific rule. The
previous file allowed unauthenticated reads of every non-denylisted collection
and let any signed-in user write any user document, including `isAdmin`.

The new file is deny-by-default and owner/admin scoped. It is **not deployed**.
No claim of Firebase security completion is valid until it is tested and
deployed.

## Why it is blocked in this environment

- The local `.env` service-account private key is a placeholder
  (`-----BEGIN PRIVATE KEY-----\nYOUR_PRIVATE...`), so Admin SDK / Rules API
  tokens cannot be minted.
- Firebase CLI is installed (15.15.0) but not logged in, and `.firebaserc` was
  missing. `.firebaserc` now binds the default project to `edulibrary-9e42b`.
- The rules emulator needs Java, which is not installed, and
  `@firebase/rules-unit-testing` is not in `node_modules`.

## Required steps on a machine with credentials

1. Back up the live rules before changing anything:

   ```sh
   firebase --project edulibrary-9e42b firestore:rules:get > production-cloud.firestore.rules
   ```

   Or use the Rules API: list `projects/edulibrary-9e42b/releases`, read the
   `cloud.firestore` release, fetch its ruleset, and save the source. Save the
   result under `docs/firebase/production-cloud.firestore.rules` (do not commit
   secrets; rule source is not secret).

2. Run the rules tests (emulator or Rules API `projects:test`) covering at
   minimum:
   - anonymous read of `users/{uid}` is denied;
   - owner read/write of `users/{uid}` is allowed;
   - owner cannot set `isAdmin` to true;
   - another signed-in user cannot read or write the owner document;
   - anonymous read of `config/plans` and `files/folders` is allowed;
   - non-admin writes to `config`, `files`, `folders` are denied;
   - admin writes are allowed (mock the `get()` lookup);
   - a signed-in user can create a `paymentLogs` row but cannot read it;
   - owners can read their own payment/entitlement records, others cannot;
   - no client can write payment/entitlement records;
   - no client can read or write `instagram*` automation collections.

3. Deploy only after every case passes:

   ```sh
   firebase --project edulibrary-9e42b deploy --only firestore:rules
   ```

4. Verify the release points at the new ruleset and re-run the tests against
   the deployed ruleset name.

## Compatibility notes

The rules preserve these current client flows:

- Google/new-user creation writes `users/{uid}` without `isAdmin`.
- Saved-file writes update `users/{uid}.savedFiles`.
- `config/plans` is publicly readable and admin-writable.
- `paymentLogs` documents are append-only for signed-in clients.
- `files` and `folders` remain publicly readable.

Residual risk: `users/{uid}` owner updates can still change legacy subscription
fields until the subscription flow is fully server-owned. Do not deploy rules
that make subscription fields server-only until that migration lands.
