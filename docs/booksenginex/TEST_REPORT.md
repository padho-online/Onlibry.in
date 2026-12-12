# Verification

| Check | Status | Evidence |
|---|---|---|
| Books API lifecycle | PASS | In-memory SQL fixture covers authorization denial, wrong method, disabled routes, draft isolation, duplicate slug and IDs, stale revisions, immutable updates, restore and unpublish. |
| Local Wrangler migration | PASS | All four statements in migration 0016 applied to a fresh local D1 instance. EXPLAIN used the public catalog index and version primary key. |
| Local browser | PASS | Chromium with intercepted localhost API verified listing, details, read navigation, answer reveal, search in answers, question link, reload, back navigation and 390 px layout. HTML round-trip and rejection of unsafe attributes passed. |
| Existing regression suites | PASS | ExamEngineX smoke and parser, AdsManagerX config and GPT service, SubscriptionX worker, Cloudflare SPA routes, API policy, methods and host policy. |
| Vite build | PASS | Default production build and initial feature-enabled build. Existing chunk size, ineffective dynamic import and legacy file path warnings appeared. |
| Handbook | PASS | Inventory refreshed, templates validated, PDF exported in cached headless Chrome. 191 pages, zero blanks or text outside margins. Default installed Edge could not start in this environment. |
| Live deployment version | PASS | Read-only Wrangler inspection confirmed `af2e827e-3843-4c11-ac59-621f47876d99` at 100%. |
| Admin UI with live Firebase and D1 together | NOT TESTED | Browser fixture covered public UI. The API test injected the verifier. |
| Staging, production and resource consumption | NOT TESTED | No network fixture or production writes. Catalog reads are bounded to 25 candidate rows per page, with an indexed version lookup per candidate. This is a query design bound, not a production measurement. |

See [acceptance checklist](ACCEPTANCE.md) for scope-by-scope release status.

## Advanced authoring and device-local study milestone

| Check | Status | Evidence |
|---|---|---|
| Advanced canonical blocks | PASS | Node validation accepts structured rows, list items, rich source and allowed URLs. It rejects ragged tables, conflicting fields and unsafe URL forms. |
| Browser block and round-trip fixture | PASS | Table headings, checklist, KaTeX, SVG, restricted HTML, safe links and lossless structured HTML round-trip exercised. |
| Browser authoring fixture | PASS | Actual draft editor mounted with intercepts. Visual table authoring, undo and redo each took effect. Opt-in autosave sent the expected content and revision. |
| Device-local reader persistence | PASS | Browser confirmed theme, completion and difficult flags survived refresh. Bookmarks were toggled. IndexedDB was exercised on localhost. |
| Live auth, storage, PDF delivery and payment integration | NOT TESTED | New R2 media, cross-device state, commercial integration, book PDFs and offline content remain unimplemented. |
| Builds and regressions | PASS | Default and feature-enabled Vite builds, Cloudflare production build, Books validation and API, Cloudflare routes/API policy, ExamEngineX, AdsManagerX and SubscriptionX passed. Existing cover pre-render could not fetch its source. |
| Updated handbook | PASS | Local Chromium PDF export verified 193 pages, zero blanks and zero out-of-margin text lines. |
