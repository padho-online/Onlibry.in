# University Updates Automation (ExamFetchX V3) — Progress

## 28 December 2026 — Reliability, OCR Fallback & Timeout Hardening

Updated `docs/university-updates/ExamFetchX-Code.gs` after diagnosing `ExamFetchX-GAS` and `ExamFetchX Database`:
- **Root cause:** No university posted new notices after 24 Dec 2026 (Palamuru latest 24 Dec, MGU latest 23 Dec), while recent 19–23 Dec notices from MGU & Palamuru were stuck in `OCR_FAILED` (`OCR_NO_ISSUE_DATE`) 7-day cooldowns. `continueOU` also timed out at 360s on Dec 27 (`SYNC_BUDGET_MS: 240000` left too little margin for Drive OCR), and Kakatiya University burned its 45s per-source budget re-OCRing undated `SYLLABUS` PDFs.
- **Fixes in `ExamFetchX-Code.gs`:**
  - `resolveDate_()` now reads Google Doc headers and footers in addition to body text, and `extractIssueDate_()` tolerates common OCR typos (`2o26`, `Dated;`).
  - Upload-timestamped PDFs (`uploadDateFromUrl_()` within `PDF_BACKFILL_MONTHS`) recover via `pdf_upload` fallback instead of getting stuck in `OCR_FAILED` cooldowns or after `MAX_OCR_ATTEMPTS` (5).
  - `extract_()` excludes pure `SYLLABUS` links (unless they also carry an exam/notification/timetable/result/fee/hall-ticket keyword).
  - `SYNC_BUDGET_MS` reduced from `240000` to `180000` with a pre-OCR budget guard in `syncOU()`.
  - Added `trimLogs_()` to cap `Sync Logs` at 1,500 rows (trimming oldest to 1,000).
- **Verified locally:** `verify_examfetchx.js` VM check passed (OCR header/typo resilience, KU syllabus exclusion, MGU/Palamuru `uploadDateFromUrl_` recovery).

## 17 December 2026 — Recovery and correctness fixes (GAS source prepared, not deployed)

## 17 December 2026 — Recovery and correctness fixes (GAS source prepared, not deployed)

`docs/university-updates/ExamFetchX-Code.gs` is the corrected, paste-ready Google Apps Script source for the external `ExamFetchX V3` project. The repository only consumes its JSON feed (`api/exam-updates.js`, unchanged); the live Apps Script project cannot be edited or deployed from this workspace.

### Implemented
- Extraction: nav/header/footer stripping; balanced `div.ticker-item` date parsing (VCW); table date cells and `View Document` links (KNRUHS); KU `Click Here` + trailing title context; URL-level dedupe choosing the longer title; exact extraction failure counters (`invalid_url`, `nav_title`, `short_title`, `no_keyword`, `url_filter`); fixed deadline-context word boundary that misread "Notification - DD-MM-YYYY" as a deadline; added `notice` and general notice keywords (`programme`, `orientation`, `sensiti[sz]ation`, `workshop`, etc.).
- Dates: `deriveCandidateDate_` only derives from filename/title; OCR issue dates use labeled/strong date rules with ambiguity rejection (`OCR_AMBIGUOUS_ISSUE_DATE: ...`), `Dated`, `Date of Issue`, `Dt.`, `Date:`, and month-first/second formats. URL upload timestamps are never published as issue dates; they are only used to skip old PDFs before OCR and to pick the newer revision URL for same-title/same-date notices.
- Candidate Tracking sheet (auto-created): per-candidate state, exact reason, published/dateSource, attempts, nextAttempt, first/last seen. Retry cooldown escalation (1h, 6h, 24h, 72h, 168h). Terminal `PUBLISHED`/`UPDATED` state preserved across rescans.
- Sync: 10 OCR attempts per source per run (`OCR_BATCH_PER_SOURCE`), remaining undated PDFs explicitly deferred (no silent cap consumption); PDF 2-month backfill cutoff applies only to OCR-derived dates, not free filename/title dates; source/candidate budgets with fair `SOURCE_CURSOR` that never skips unvisited sources; daily summary includes inserted/updated/published/unchanged/new/changed/duplicate/date-rejected/deferred/OCR-failed/source-errors/PDF cutoff; unvisited sources logged `DEFERRED`.
- Duplicates/revisions: title index across the sheet; same title + older date → `DUPLICATE_TITLE_OLDER`; same title + same date with newer upload stamp → update existing row; otherwise `DUPLICATE_SAME_TITLE`; same URL/title → previously processed. Existing records/IDs/settings preserved; no reset or cleanup of existing rows.
- Osmania University: rewritten `syncOU` always inspects page 1 newest rows, walks pages until retention boundary, downloads 3 missing PDFs per run (`OU_BATCH_SIZE`), OCRs only undated rows, tracks reasons/cooldowns, logs pages, clears legacy `OU_PAGE`/`OU_OFFSET`; continuation trigger is safely replaced and `continueOU` calls `syncOU`.
- JNTUH: TLS verification remains enabled; expired upstream certificate produces an explicit `TLS certificate validation failed ...` error log (never bypassed).
- Missing MGU MoreNotification source is appended once when MGU (Telangana) is enabled and the row is absent; existing Universities rows are preserved.

### Verification run locally (VM harness with live HTML snapshots + mocked Drive/Document/UrlFetch)
- Live-snapshot sync: 9/9 sources visited; run 1 inserted 54 new rows (KNRUHS 10, VCW 12, Palamuru 15, MGU 14, KU 3) with 0 duplicates; repeated runs inserted/updated 0; `getData()` returned all rows with new records visible and no duplicate IDs/URLs.
- Edge fixtures: new dated/undated OCR, unchanged, revised same-date/newer stamp update, revised later-date update, duplicate older-date, duplicate same-date, future, outside retention, old-upload PDF cutoff, OCR missing label, OCR ambiguous, non-document, HTTP 500, SSL and empty source errors all produced exact tracker states/reasons; second run idempotent and OCR failures entered cooldown.
- OU fixture: 3 inserted run 1 (PARTIAL, continuation trigger), remaining 2 inserted via `continueOU`, page 3 retention stop, third run 0 inserted; legacy props cleared.
- Fairness: zero-budget run visited 0/3 and left all sources deferred without advancing cursor; restored run visited 3/3 and inserted all.
- Required checks: `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, `npm run build` pass.

### Pending / blockers
- Paste/import `docs/university-updates/ExamFetchX-Code.gs` into the external Apps Script project and run `syncAll()` once manually (do not run `setup()` on the existing database); then check `Sync Logs` and `Candidate Tracking`.
- Real OCR quality for Palamuru/MGU/OU PDFs is unverified offline; failures appear as `OCR_FAILED` with exact reasons and retry cooldown. JNTUH needs upstream certificate renewal or a validated secure official fallback.
- Deliverable and handover notes are uncommitted; unrelated working-tree changes (`D AutoBlogX-V6.1-Source.zip`, `?? NUL`) were not touched.
