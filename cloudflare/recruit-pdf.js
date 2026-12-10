// RecruitFetchX PDF text extraction on Cloudflare.
//
// Replaces the Vercel-only `POST /api/indexx?engine=recruitfetchx&pdfExtract=1`
// call that `recruitfetchx/worker.js` makes through `PDF_EXTRACT_URL`. The
// request contract, the bearer check, the URL/domain allowlist and the size,
// page and text limits are unchanged; only the extraction runtime moved from
// Node PDF.js to the shared Browser Run session.
//
// See docs/CLOUDFLARE_MIGRATION.md#phase-5-verification-10-december-2026.
import { timingSafeEqual } from 'node:crypto';
import { PDF_FETCH_TIMEOUT_MS, isPdf, parsePdfRequest, readPdfBytes } from './recruit-pdf-guard.js';

export function pdfBearerAccepted(header, secret) {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  const supplied = Buffer.from(String(header || ''));
  const expected = Buffer.from('Bearer ' + secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

// `dependencies` is injectable so fixtures can prove authorization, the domain
// allowlist, the byte cap and the error contract without a browser or network.
export async function recruitPdfExtract(req, res, dependencies = {}) {
  const env = dependencies.env || {};
  const fetchPdf = dependencies.fetchPdf || fetch;
  // Loaded lazily so this module (and its fixtures) never pulls the Workers-only
  // render session into a plain Node process.
  const extract = dependencies.extract || (async (bytes, origin) => {
    const [{ withRenderingBrowser }, { extractPdfText }] = await Promise.all([
      import('./render-session.js'),
      import('./pdf-text.js'),
    ]);
    return withRenderingBrowser(browser => extractPdfText(browser, origin, bytes));
  });

  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (!pdfBearerAccepted(req.headers?.authorization, env.RFX_AI_ADMIN_SECRET)) {
    return res.status(401).json({ success: false });
  }

  let target;
  try {
    target = parsePdfRequest(req.body);
  } catch {
    return res.status(422).json({ success: false, error: 'PDF extraction unavailable' });
  }

  try {
    const response = await fetchPdf(target, {
      redirect: 'error',
      signal: AbortSignal.timeout(PDF_FETCH_TIMEOUT_MS),
    });
    const bytes = await readPdfBytes(response);
    if (!isPdf(bytes)) throw new Error('Not PDF');
    const text = await extract(bytes, dependencies.origin);
    return res.json({ success: true, text });
  } catch {
    return res.status(422).json({ success: false, error: 'PDF extraction unavailable' });
  }
}
