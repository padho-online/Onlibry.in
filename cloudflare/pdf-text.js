// Browser-based PDF text extraction for Cloudflare Workers.
//
// PDF.js cannot initialise in the Workers runtime (it needs DOMMatrix and other
// browser globals). The migrated renderer already serves the PDF.js assets from
// the static bundle at `/render-assets/pdf/`, so text extraction runs in the same
// Browser Run page as the raster path: one shared session, one page, no new
// service and no new browser launch per document.
import { PDF_MAX_PAGES, PDF_MAX_TEXT } from './recruit-pdf-guard.js';

const assetPath = '/render-assets/pdf/';

export async function extractPdfText(browser, origin, source) {
  const base = new URL(assetPath, origin);
  const page = await browser.newPage();
  try {
    await page.setRequestInterception(true);
    page.on('request', request => {
      const target = new URL(request.url());
      if (request.method() === 'GET' && target.origin === base.origin && target.pathname.startsWith(assetPath)) return request.continue();
      if (target.protocol === 'blob:' || target.protocol === 'data:') return request.continue();
      return request.abort();
    });
    await page.goto(new URL('renderer.html', base).href, { waitUntil: 'domcontentloaded' });
    return await page.evaluate(async ({ source, assetPath, maxPages, maxText }) => {
      const pdfjs = await import(assetPath + 'pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = assetPath + 'pdf.worker.mjs';
      const task = pdfjs.getDocument({
        data: Uint8Array.from(atob(source), character => character.charCodeAt(0)),
        cMapUrl: assetPath + 'cmaps/',
        cMapPacked: true,
        standardFontDataUrl: assetPath + 'standard_fonts/',
        wasmUrl: assetPath + 'wasm/',
        isEvalSupported: false,
        disableFontFace: true,
        enableXfa: false,
      });
      try {
        const pdf = await task.promise;
        if (pdf.numPages > maxPages) throw new RangeError('Too many pages');
        let text = '';
        for (let number = 1; number <= pdf.numPages; number += 1) {
          const sheet = await pdf.getPage(number);
          const content = await sheet.getTextContent();
          text += content.items.map(item => (typeof item.str === 'string' ? item.str : '')).join(' ') + '\n';
          sheet.cleanup();
          if (text.length > maxText) throw new RangeError('Text limit');
        }
        return text;
      } finally {
        await task.destroy();
      }
    }, { source: Buffer.from(source).toString('base64'), assetPath, maxPages: PDF_MAX_PAGES, maxText: PDF_MAX_TEXT });
  } finally {
    await page.close();
  }
}
