# AlgorithmX V1.0 acceptance audit

This audit tracks the original blueprint by section. A fixture result applies only to the environment and data named in the result.

| Blueprint | Implementation and acceptance |
| --- | --- |
| 1. Objective | Independent ranking and discovery module on the existing Homepage, Files, and PDF Viewer. Existing commercial and student entry points still handle access. |
| 2. Inspection | Reviewed the live architecture, public catalogues, Home Editor, resume stores, Firestore identity, subscription and delivery gates, AdsManagerX, LoggerX, and deployment manifests. |
| 3. Compatibility | Existing listings render during disabled or failed discovery. Discovery uses existing API rewrites and Worker bindings. No student route cutover or configuration changes to unrelated modules. |
| 4. Homepage | Continue Learning, recommendation, trend, interests and latest shelves with ordering and per-shelf visibility. Manual uses the existing Home Editor. Hybrid selects an eligible category. Recruitment and university notices come from the existing public feeds. |
| 5. Files | For You, the unchanged browsing and search entry point, Categories, Latest, and Trending with category/window filtering. Reading checkpoints and recent views share the existing viewer. Lightweight discovery cards avoid per-card access and saved-file calls. |
| 6. Viewer | Authorized full PDF views emit reading activity. Checkpoints are debounced. Related resources are collapsible. The existing signed storage route and preview controls remain the access boundary. |
| 7. Activity | Existing LoggerX batch transport now preserves arrays and binds queued events to their enqueue account. Tracks recommendation impressions and clicks, authorized opens, foreground reading, progress, saved/unsaved, verified purchases and submissions, category exploration/search, existing search, article opens/reads, and dismissals. Positive and negative interactions have different ranking effects. Verified events are gateway-internal and idempotent. |
| 8. Interest profiles | D1 projects recent per-account resource and event signals as LoggerX writes them. Account and event keys cap repeats. Ranking applies configurable event weights and separate decay for recent and longer-term interests. Public catalogue attributes provide subject, category, course, university, exam and topic context. No sensitive-attribute classification. |
| 9. Ranking | Deterministic weighted scoring with freshness, affinity, recent behaviour, popularity, quality, learning relevance and diversity. Stable tie-breaks and duplicate suppression. Eligibility derives from published catalogues. Score reasons come from computed affinities. |
| 10. Trending | Hourly 24-hour, 7-day and 30-day aggregates. Unique signed-in contributors with a minimum of three and per-account max contribution. Meaningful reading, saves and verified exam events are eligible. Freshness influences discovery and recent windows control trends. Sparse windows stay empty. |
| 11. Guests and controls | Tab-local guest interest signals, bounded and carried only in request bodies. Guest inference never creates a persistent profile or contributes to public trends. Account and guest controls support opt-out, reset and Not Interested. |
| 12. Infrastructure | Additive migration 0012 creates ax_interest_signals, indexes, an insert trigger on LoggerX and ax_processing. Existing D1 and the Firebase-verified SubscriptionX gateway are reused. Dedicated staging D1 isolates fixtures. |
| 13. Performance | Bounded catalogue pools, short-lived catalogue and discovery caches, indexed profile reads, hourly trend processing, retention, batched LoggerX and debounce. Controlled live smoke records latency at a specified request count. This does not establish peak capacity. |
| 14. Admin | Status, controls, weighted settings, browse and layout options, synthetic profile preview, rebuild and processing status. Recent errors are represented by failed processing status and existing platform runtime logs. |
| 15. UI | Existing visual framework, responsive shelves, accessible controls, no reader popups, and existing library and notice navigation. Browser acceptance below identifies exactly which layouts were exercised. |
| 16. Security | Verified Firebase UID and allowlisted admin, owned checkpoints, no-store access, published-only candidate data, no storage URLs in recommendations, and existing payment/entitlement checks. |
| 17. Extensibility | Resources are typed and adapters keep catalogue eligibility separate from ranking. No unrelated page redesign. |
| 18. Tests | See verification results below. |
| 19. Release | See staging, production and rollback evidence below. |
| 20. Report | This audit and PROGRESS.md describe accepted behaviour, verification scope, and limitations. |

## Release and rollback

Baseline main: 639fd83. Backup tag: backup/algorithmx-v1-acceptance-20261208. Roll back independently by disabling AlgorithmX in admin, or restoring Worker 78b949d0-07d4-47b6-92a6-0b6ee730db21 and Vercel dpl_8KshiKCmenhRwR57Y48Sy3caB5B5. Retain additive D1 tables and production records.

Managed Vercel Preview failed to parse its existing Firebase private key. Automated approval rejected transferring the local key to that deployment. The safer harness keeps that key local and runs the production gateway and frontend against the hosted staging Worker, isolated D1, synthetic Firebase identities and a synthetic PDF served by the existing file-delivery handler.

## Verification evidence

- Isolated Cloudflare Worker onlibry-algorithmx-staging and its D1 completed migrations 0001–0012. Hosted acceptance used a local replica of the production gateway with real Firebase sign-ins and synthetic test accounts. Verified authenticated admin read/save/preview and non-admin 403, LoggerX batch delivery and idempotence, separate signed-in sessions sharing reading progress, another account denied access to that progress, and a staged paid entitlement authorizing only the intended reader. The file-delivery handler validated signed and unsigned requests against a synthetic PDF fixture.
- The authenticated Admin Dashboard loaded AlgorithmX settings in Chromium. The managed Vercel Preview authenticating end to end remains pending due to credential provisioning.
- Passed: production build, npm audit (0 vulnerabilities), AlgorithmX fixtures, responsive/fallback browser fixture, SubscriptionX tests, ExamEngineX smoke/parser/on-demand, and AdsManagerX client/service/server suites.
- Production baseline: 20/20 GET requests, two in flight at most with one second between pairs. Median 874 ms, p95 2028 ms, maximum 2121 ms. No production test fixtures or payments.
- Production migration 0012 completed. Worker 93ecca71-68d2-48d1-91bb-16e26772b7b0 deployed with its original cron. Implementation commit 77c8664.
- No dedicated AlgorithmX branch or worktree was created. Existing development branches and worktrees were preserved.

### Staging browser acceptance

Two independent Chromium contexts signed in as the same synthetic reader. The second browser reopened at the server-saved page 2. At 1366px and 390px the entitled paid PDF mounted no ad slots, while the free PDF mounted the configured slots. Ad-network calls were blocked. The authenticated AlgorithmX dashboard loaded its settings. Staging accounts and Firestore fixture profiles were deleted on exit. The checks exercised a local front end and gateway against the deployed Cloudflare staging Worker and D1. The fully managed Vercel Preview remains pending.
