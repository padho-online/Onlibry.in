# AdsManagerX V2 progress

Date: 22 December 2026  
Status: implemented locally, verified, **not committed and not deployed**.

## 23 December 2026 — Subscription expiry

`useHomepageAdAccess.js` now rechecks ad-free grants and plan rules at their separate SubscriptionX deadlines. An expired plan drops from the current slot decision while the hook refreshes, and another active plan keeps its own rules. The local SubscriptionX expiry fixtures, AdsManagerX config, GPT and core tests, and frontend build passed. The expiry-aware bundle from `43a64e9` is live. Signed-in production decisions confirmed that active grants remained ad-free and expired grants lost the benefit. Open-page ad rendering has local coverage and remains a separate live browser check.

## Implemented architecture

### Configuration and legacy compatibility

- `src/adsmanagerx/config.js` adds V2 schema normalization while preserving legacy exports and behavior:
  - Legacy `{ enabled, pdfInterval, placements }` configs remain valid and readable/writable.
  - V2 envelope adds `schemaVersion`, `killSwitch`, `previewMode`, `providers` (`google`, `adsterra`, `personal`), `unifiedPlacements`, `creatives`, `campaigns`, `settings.providerTimeoutMs`, and optional `version`/`updatedAt`/`updatedBy`.
  - `parseAdsterraCode` parses iframe banner and native snippets into structured loader fields only; raw HTML/JS is rejected on validation and never persisted.
  - `stripSecrets` removes credential fields; public responses expose only `apiTokenConfigured`/`apiTokenSource`.
  - Legacy configs served by the backend are normalized client-side into the V2 envelope without persisting the migration until an admin saves.
- Backends:
  - `lib/adsmanagerx-config.js` validates both legacy configs (exact legacy shape) and V2 configs (strict normalized/stripped), producing safe defaults on failure.
  - `lib/adsmanagerx-core.js` serves public GET config, authenticated history/status/stats, PUT save with version snapshots, and POST rollback/clear token/sync.
  - Server storage uses existing Firestore: `adsmanagerx/settings` (current), `adsmanagerx_versions/*` (snapshots), `adsmanagerx/private` (token, server-only), `adsmanagerx_status/adsterra` (sync cache).
  - `lib/adsmanagerx-auth.js` adds `verifyAdsAdminIdentity` (uid/email/name) while preserving numeric `verifyAdsAdmin`.
  - Adsterra reporting uses verified Publisher API base `https://api3.adsterratools.com/publisher` with `GET domains.csv` and `GET stats.json`, `X-API-Key` header, 12-second timeout, and safe error messages.
- No new `api/*.js` function was added.

### Core engines and providers

- `src/adsmanagerx/core/`:
  - `placementRegistry.js` — placement metadata and kinds.
  - `deviceResolver.js` — four-tier device profile resolution (`mobile`, `tablet`, `laptop`, `desktop`) with configurable min/max viewport widths, `resolveOrientation`, and `resolveSlotContext`.
  - `schedule.js` — date range, weekday, daily hour windows (including overnight) and IANA timezone handling.
  - `eligibilityEngine.js` — fails closed while loading; enforces master switch, kill switch, placement enablement, device profile enablement/schedule, path, host and protection flags.
  - `frequencyEngine.js` — per-page limits, minimum interval and cooldown with storage fallback, combined with device profile frequency caps.
  - `adSelector.js` — provider candidate ordering, `auto` compatible Adsterra unit ranking (`selectCompatibleAdsterraUnits`) by measured container width and placement max dimensions, and creative/campaign selection.
  - `fallbackEngine.js` — ordered provider attempts, per-provider timeout/abort, cleanup and diagnostic attempt records.
  - `lifecycleManager.js` — one-slot lifecycle from eligibility through frequency, fallback, timeout, impression/no-fill logging and cleanup.
  - `providerRegistry.js` — shared frequency engine and lifecycle wiring.
- `src/adsmanagerx/providers/`:
  - `adsterraRegistry.js` — centralized inventory of the 8 supplied Adsterra units (`SUPPLIED_ADSTERRA_UNITS`, all starting `pending`/`inactive`), 2 quarantined entries (`QUARANTINED_ADSTERRA_ENTRIES`), deliverability checks, and dashboard `GET CODE` signature matching (`adsterraCodeMatchesUnit`).
  - `adsterraLoader.js` — centralized Adsterra script lease manager (`claimAdsterraUnit`, `releaseAdsterraUnit`, `createAdsterraScriptElement`) preventing duplicate concurrent script injection.
  - `googleAdapter.js` — existing GPT adapter with configurable `networkCode` and timeout.
  - `adsterraAdapter.js` — validated iframe/native renderer, approved-host check (preview-mode bypass), width-overflow guard, lease enforcement, fill observation, timeout/abort cleanup.
  - `personalAdAdapter.js` — image creative loading, click tracking, error/abort cleanup.
  - `index.js` — provider registration and lookup.

### Collapsed rendering and preserved surfaces

- `src/adsmanagerx/components/AdSlot.jsx` is the universal slot lifecycle component. It returns `null` when ineligible or collapsed, uses a hidden 1px host only while loading, applies caller `className` only once filled, and tears down provider content on failure/unmount.
- `DisplayAd.jsx`, `SurfaceAd.jsx` and `BlogArticleAds.jsx` use V2 eligibility and remove portal hosts (`display:contents`) on collapse. Blog placement selection preserves protected-post suppression.
- `ExamTransition.jsx` and `services/examInterstitial.js` preserve mock/quiz interstitial gating with V2 eligibility, signed-in/free-paper/host checks, frequency caps and configurable Google network code.
- `PdfViewer`/`FileViewer` preserve ad-free, paid, purchased and preview suppression; inline PDF ads collapse without leaving gaps.
- `AdsContext.jsx` and `useHomepageAdAccess` preserve V2 normalized config and fail-closed access loading.

### Admin workspace and analytics

- `src/pages/admin/AdsManagerX.jsx` now includes:
  - Global controls: master switch, kill switch, preview mode, PDF interval, provider timeout, reload/save.
  - Responsive device profiles & preview simulator: four configurable profiles (`mobile`, `tablet`, `laptop`, `desktop`) with min/max viewport widths, breakpoint validation, device schedule/frequency caps, and `AdPreviewCard` + preset/custom breakpoint simulator.
  - Providers: Google network code, Adsterra publisher ID/domain/allowed script hosts/write-only API token/sync/report/clear, Personal Ads toggle, centralized Adsterra unit registry with dashboard `GET CODE` verification (`Verify match` / `Reject` / `Invalidate verification`), quarantined URLs display, and unit add/replace/remove.
  - Per-placement controls: enable, four device checks, placement max width/height, ordered provider fallback chain (Adsterra specific unit or `auto`, Personal campaign selection, reorder/add/remove), schedule and frequency caps.
  - Personal Ads creatives/campaigns editors (image URL, target URL, alt, dimensions, dates, placements, creative mapping, devices, schedule, frequency).
  - Version history with rollback and LoggerX analytics panel (requests, impressions, clicks, no-fill, fill rate, CTR, timeouts, by-placement table).
- `src/adsmanagerx/services/adConfigService.js` supports fetch/save config, history, rollback, token clearing, Adsterra sync/status/stats and analytics.
- `subscriptionx/worker.js` adds `analyticsAds(db, days)` and `section=ads` dispatch returning totals, `byPlacement`, `byProvider`, `daily` and `topCreatives` from `sub_activity_events` module `ads`.

## Tests and verification run

Completed in the working tree:

- `node src/adsmanagerx/core/core.test.mjs` — passed
- `node src/adsmanagerx/config.test.mjs` — passed
- `node src/adsmanagerx/services/gptService.test.mjs` — passed
- `node lib/adsmanagerx-v2.test.mjs` — passed
- `node lib/adsmanagerx-config.test.mjs` — passed
- `node examenginex/smoke.test.js` — passed
- `node examenginex/parser.test.js` — passed
- `node --check subscriptionx/worker.js` — passed
- `npx eslint src/adsmanagerx src/pages/admin/AdsManagerX.jsx lib/adsmanagerx-config.js lib/adsmanagerx-core.js lib/adsmanagerx-auth.js` — clean (only pre-existing unrelated diagnostics remain in `subscriptionx/worker.js`)
- `npm run build` — passed
- `git diff --check` — clean (line-ending warnings only)
- Admin manual refresh:
  - `node docs/manuals/source/inventory.mjs` — passed (AdsManagerX 103 controls)
  - `node docs/manuals/source/screenshots.mjs ads` — captured updated `admin-ads.png`
  - `node docs/manuals/source/build-manual.mjs` — passed (235 pages, 848 links, 23 examples)
  - `python docs/manuals/source/verify-manual.py` — passed (235 pages, 106 outline entries, 23 JSON blocks validated, no blank pages or out-of-margin lines)
  - `node docs/manuals/source/validate-templates.mjs` — blocked by missing `pdftoppm` executable in the environment (pre-existing limitation); temporary file removed

## Backward compatibility and deployment state

- Existing production student routes and existing Google GPT fallback path are preserved.
- Legacy configs validate and load as before. New V2 defaults start with the Google-only chain until an admin changes provider chains.
- `public/ads.txt` was not changed; it still contains only the existing Google seller line.
- No commit, push, migration, or production deployment was performed. All AdsManagerX changes remain uncommitted in the working tree alongside the pre-existing BooksEngineX changes.

## Live Adsterra configuration status

- Production `https://onlibry.in/api/adsmanagerx` (`version: 1`, `updatedAt: 2026-12-22T18:38:40.263Z`) has:
  - `providers.google.enabled: false`, `providers.adsterra.enabled: true`, `providers.personal.enabled: true`.
  - `publisherId: "3609416"`, `domain: "onlibry.in"` (Website ID `6303753` on Adsterra dashboard).
  - `apiTokenConfigured: true` (`apiTokenSource: "env"` via `ADSTERRA_PUBLISHER_API_TOKEN` secret on `onlibry-web`).
  - 7 deliverable units verified against dashboard `GET CODE` and active: `supplied_native_container`, `supplied_468x60`, `supplied_160x300`, `supplied_320x50`, `supplied_728x90`, `supplied_160x600`, `supplied_300x250`.
  - `supplied_script_b` (`SocialBar_1`, `33023254`) remains `pending`/`inactive`; 2 additional URLs (`araplhn.org` Smartlink, `abscloud.org` Popunder) remain quarantined.
  - `public/ads.txt` preserves only the existing Google AdSense line because the Adsterra dashboard provides no `ads.txt` seller entry.
- Remaining live QA: Sync Adsterra / Load Adsterra report check and multi-viewport live ad delivery verification on `https://onlibry.in/` (browser subagent hit `flash` quota limit before running live delivery QA).

## Next steps

1. Supply the Adsterra inputs above and configure them in **Admin → AdsManagerX** (paste unit codes, then Save settings).
2. Set `ADSTERRA_PUBLISHER_API_TOKEN` server-side or store it through the write-only admin field, then run **Sync Adsterra** and verify the configured domain matches.
3. Configure placement fallback chains and Personal Ads fallback creatives/campaigns, test in staging/preview, then switch provider order only after verification.
4. Update `public/ads.txt` only from verified Adsterra instructions.
5. Run final verification (`core`, config/GPT, backend V2/config, ExamEngineX, worker syntax, build, diff check) and manual refresh as recorded in the final handover entry.
6. Obtain explicit authorization before committing or deploying.
