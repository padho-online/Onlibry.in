/**
 * Resolves a notice URL to a direct PDF fetch URL when possible (e.g. Google Drive links).
 * @param {string} rawUrl
 * @returns {string}
 */
export function resolvePdfFetchUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  const driveMatch = trimmed.match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (driveMatch) {
    return `https://drive.google.com/uc?export=download&id=${driveMatch[1]}`;
  }
  return trimmed;
}

/**
 * Builds a clean `.pdf` filename from a notification title.
 * @param {string} title
 * @returns {string}
 */
export function buildPdfFilename(title) {
  const cleaned = String(title || 'exam-notice')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return `${cleaned || 'exam-notice'}.pdf`;
}

/**
 * Maps a PDF.js / fetch error into a user-friendly explanation.
 * @param {unknown} err
 * @returns {string}
 */
export function classifyPdfError(err) {
  const name = String(err?.name || '');
  const message = String(err?.message || '');
  if (name === 'PasswordException') {
    return 'This PDF is password-protected or encrypted and cannot be previewed in the browser.';
  }
  if (name === 'InvalidPDFException') {
    return 'The document is not a valid PDF or is corrupted.';
  }
  if (name === 'MissingPDFException') {
    return 'The PDF file could not be found at the source URL.';
  }
  if (/Unexpected server response \(4\d\d|5\d\d\)/i.test(message) || name === 'UnexpectedResponseException') {
    return `The remote server returned an error while loading the PDF (${message}).`;
  }
  if (/Failed to fetch|NetworkError|CORS|Load failed/i.test(message) || name === 'UnknownErrorException') {
    return 'Unable to load the PDF directly in the browser (the remote host may block cross-origin requests or the network failed). You can retry or open the original document.';
  }
  return 'Unable to load the PDF document. Please retry or open the original notice.';
}

/**
 * Triggers download of the original PDF URL with a meaningful filename when CORS allows,
 * falling back to opening the original URL when cross-origin fetch is blocked.
 * @param {string} pdfUrl
 * @param {string} title
 */
export async function downloadOriginalPdf(pdfUrl, title) {
  const targetUrl = resolvePdfFetchUrl(pdfUrl);
  if (!targetUrl) return { ok: false, fallback: false };
  const filename = buildPdfFilename(title);
  try {
    const response = await fetch(targetUrl, { mode: 'cors' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    return { ok: true, fallback: false };
  } catch {
    const link = document.createElement('a');
    link.href = targetUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return { ok: true, fallback: true };
  }
}
