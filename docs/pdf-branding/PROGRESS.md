# PDF Branding progress

## 12 December 2026

The live editor retains the current PDF and page pixels while preparing the next design. A completed render replaces the displayed pixels in place. The viewer retains its scroll position and zoom. Older processing jobs, PDF.js tasks, and object URLs are released as they are replaced.

The change is in `src/pages/admin/PdfTemplatePicker.jsx` and `src/viewer/PdfViewer.jsx`. The previous verified main commit was `0841f7f`.

The PDF renderer regression, required ExamEngineX and AdsManagerX checks, and Vite build passed. An offline Chromium test opened page two of a three-page upload at 125% zoom and applied three rapid width edits. It verified that the same canvas stayed populated, the scroll position held, and the latest width appeared. After deployment, repeat that check on the signed-in PDF Branding page.
