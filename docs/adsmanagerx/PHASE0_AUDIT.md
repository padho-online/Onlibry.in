# AdsManagerX V2 — Phase 0 audit

Date: 22 December 2026  
Baseline: `main` at `c9e2f3a` (working tree includes pre-existing unrelated BooksEngineX changes).

## Scope

Audit of the existing AdsManagerX V1.2 implementation before starting the provider-independent V2 upgrade. The upgrade must preserve all production student routes, authentication, subscription/purchased-content protections, PDF/Books ad-free behavior, active-exam exclusions, and the existing 12-function Vercel API cap.

## Existing V1.2 implementation found

- **Client config and compatibility:** `src/adsmanagerx/config.js` defined `NETWORK_CODE`, `DISPLAY_SIZES`, `PLACEMENTS`, `BOOK_PLACEMENTS`, `DEFAULT_CONFIG`, `canShowAd`, `adPath` and `pdfAdAfter`. Configs were legacy-shaped `{ enabled, pdfInterval, placements }` with Google-only behavior.
- **Context and access:** `AdsContext.jsx` loaded the public config; `useHomepageAdAccess` checked subscription/paid/purchased/preview/active-exam protections. Book placements defaulted off and checked SubscriptionX ad-free rules.
- **Rendering:** `DisplayAd.jsx` wrapped `AdSlot`/GPT-style loading, `SurfaceAd.jsx` handled sidebar surfaces, `BlogArticleAds.jsx` injected blog placements, and `PdfViewer.jsx` called `pdfAdAfter(i + 1, pageCount, pdfInterval)` to add inline reader ads.
- **Exam interstitials:** `ExamTransition.jsx` and `services/examInterstitial.js` gated mock/quiz start and result interstitials using `canShowAd` plus signed-in/free-paper/host checks.
- **Google GPT service:** `services/gptService.js` requested display slots via `googletag`, tracked active slots, handled empty/timeout cleanup, and returned an idempotent cleanup function.
- **Backend:** `lib/adsmanagerx-core.js` exposed GET config and authenticated PUT save through `api/indexx.js?engine=adsmanagerx` (Cloudflare `/api/adsmanagerx`). `lib/adsmanagerx-config.js` validated legacy config and produced safe public config. `lib/adsmanagerx-auth.js` verified admin identity with Firebase ID tokens and `ADSMANAGERX_ADMIN_UIDS`.
- **Admin UI:** `src/pages/admin/AdsManagerX.jsx` only exposed master enabled, PDF interval and per-placement checkboxes. There was no provider selection, Adsterra integration, scheduling, device targeting, frequency cap, fallback chain, personal ads, version history or ad analytics.

## Gaps identified for V2

1. **No provider abstraction or fallback:** Rendering was Google-only; no Adsterra or Personal Ads provider, no ordered provider chain, no per-slot timeout/fallback lifecycle.
2. **No complete empty-space collapse contract:** Ad wrappers could leave layout space depending on the surface; a single slot component was needed that returns `null` and removes DOM hosts on every ineligible/empty/timeout outcome.
3. **No unified placement metadata:** Device, schedule, frequency caps, host/path rules and placement enablement were not normalized through one eligibility engine.
4. **No Adsterra ingestion or reporting:** There was no validated parser for Adsterra iframe/native snippets, no server-only token storage, no domain sync or stats proxy, and no Adsterra publisher IDs/units configured. `public/ads.txt` contains only the existing Google seller line and must not receive Adsterra entries without verified Adsterra instructions.
5. **No versioning or rollback:** Saving config overwrote a single document with no version snapshots or admin rollback.
6. **No AdsManagerX analytics view:** LoggerX had no `ads`-section aggregation for requests, impressions, clicks, no-fill and timeouts.
7. **Admin manual:** `docs/manuals/source/handbook.md` described only V1.2 controls.

## Constraints and safety checks applied

- Do not add new `api/*.js` files; route through existing `api/indexx.js?engine=...` and existing `vercel.json`/Cloudflare routing.
- Keep legacy `{ enabled, pdfInterval, placements }` readable/writable and preserve existing tests (`DEFAULT_CONFIG`, `canShowAd`, `adPath`, `pdfAdAfter`, legacy validation).
- Never expose `ADSTERRA_PUBLISHER_API_TOKEN` to Vite, client code, public config, Firestore public documents or browser responses.
- Preserve production student routes (`/mock-tests`, `/mock-test/:examName`, `/mock-test-results`, `/quizzes`, `/quiz/:quizName`, `/quiz-results`) and existing D1/Apps Script/localStorage flows.
- Do not modify or revert pre-existing unrelated dirty files (for example `api/render.js`, `blog-api/`, BooksEngineX changes, `lib/sheet-catalog.js`).
- Do not deploy or commit without explicit authorization.

## Supplied Adsterra inputs & verification status

All 8 entries in `SUPPLIED_ADSTERRA_UNITS` (`src/adsmanagerx/providers/adsterraRegistry.js`) were checked against the authenticated Adsterra dashboard (`https://beta.publishers.adsterra.com/`, Website `onlibry.in`, Website ID `6303753`, Publisher ID `3609416`) and saved to production `https://onlibry.in/api/adsmanagerx` (`version: 1`):

- **7 verified & active deliverable units** (`bauval.org`, `verificationStatus: 'verified'`, `status: 'active'`):
  - `supplied_native_container` (`NativeBanner_1`, ID `33023253`)
  - `supplied_468x60` (`468x60_1`, ID `33023255`, 468×60)
  - `supplied_160x300` (`160x300_1`, ID `33023256`, 160×300)
  - `supplied_320x50` (`320x50_1`, ID `320x50_1` / `33023257`, 320×50)
  - `supplied_728x90` (`728x90_1`, ID `33023258`, 728×90)
  - `supplied_160x600` (`160x600_1`, ID `33023259`, 160×600)
  - `supplied_300x250` (`300x250_1`, ID `33023260`, 300×250)
- **1 non-deliverable unit kept inactive** (`verificationStatus: 'pending'`, `status: 'inactive'`):
  - `supplied_script_b` (`SocialBar_1`, ID `33023254`, Social Bar overlay format; refused by delivery adapter).
- **2 quarantined URLs** in `QUARANTINED_ADSTERRA_ENTRIES` (`Smartlink_1` `33024792` on `araplhn.org`, `Popunder_1` `33024793` on `abscloud.org`): never executed.
- **API Token & `ads.txt`:** `ADSTERRA_PUBLISHER_API_TOKEN` is configured as a server-side secret on `onlibry-web` (`apiTokenConfigured: true`, `apiTokenSource: "env"`). No `ads.txt` seller entry is provided in the Adsterra dashboard, so `public/ads.txt` preserves only the existing Google AdSense line.

## Verification baseline

Existing required checks at onboarding were:

- `node examenginex/smoke.test.js`
- `node examenginex/parser.test.js`
- `node src/adsmanagerx/config.test.mjs`
- `node src/adsmanagerx/services/gptService.test.mjs`
- `npm run build`

V2 implementation and expanded checks are recorded in `docs/adsmanagerx/PROGRESS.md`.
