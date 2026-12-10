import { PDFDocument } from 'pdf-lib';
import { isOpenPreviewPage, previewPageRange } from '../lib/file-preview-pattern.js';

const assetPath = '/render-assets/pdf/';
const maxPreviewBytes = 900 * 1024;

async function rasterize(browser, origin, source, numbers, maxBytes, notice = false) {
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
    const images = await page.evaluate(async ({ source, numbers, maxBytes, assetPath, notice }) => {
      const pdfjs = await import(assetPath + 'pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = assetPath + 'pdf.worker.mjs';
      const task = pdfjs.getDocument({
        data: Uint8Array.from(atob(source), ch => ch.charCodeAt(0)),
        cMapUrl: assetPath + 'cmaps/', cMapPacked: true,
        standardFontDataUrl: assetPath + 'standard_fonts/', wasmUrl: assetPath + 'wasm/',
        isEvalSupported: false, disableFontFace: true, enableXfa: false, canvasMaxAreaInBytes: 16 * 1024 * 1024,
      });
      const results = [];
      try {
        const pdf = await task.promise;
        for (const number of numbers) {
          if (number > pdf.numPages) throw new RangeError('Preview page not found');
          const sheet = await pdf.getPage(number);
          const { width, height } = sheet.getViewport({ scale: 1 });
          const viewport = sheet.getViewport({ scale: Math.min((notice ? 2060 : 1440) / width, (notice ? 2600 : 1800) / height) });
          const canvas = document.createElement('canvas');
          canvas.width = notice ? 2160 : Math.max(1, Math.ceil(viewport.width));
          canvas.height = notice ? 2700 : Math.max(1, Math.ceil(viewport.height));
          const params = {
            canvasContext: canvas.getContext('2d'), viewport, background: '#fff',
            ...(notice ? { transform: [1, 0, 0, 1, (2160 - viewport.width) / 2, (2700 - viewport.height) / 2] }
              : { annotationMode: pdfjs.AnnotationMode.DISABLE }),
          };
          await sheet.render(params).promise;
          let jpeg;
          for (const quality of notice ? [0.92] : [0.84, 0.68, 0.48]) {
            jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1];
            if (atob(jpeg).length <= maxBytes) break;
          }
          if (!notice && atob(jpeg).length > maxBytes) {
            const scale = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
            const resized = document.createElement('canvas');
            resized.width = Math.max(1, Math.round(canvas.width * scale));
            resized.height = Math.max(1, Math.round(canvas.height * scale));
            resized.getContext('2d').drawImage(canvas, 0, 0, resized.width, resized.height);
            jpeg = resized.toDataURL('image/jpeg', 0.55).split(',')[1];
          }
          results.push({ jpeg, width, height });
          sheet.cleanup();
          canvas.width = canvas.height = 0;
        }
        return results;
      } finally {
        await task.destroy();
      }
    }, { source: Buffer.from(source).toString('base64'), numbers, maxBytes, assetPath, notice });
    return images.map(image => ({ ...image, jpeg: Buffer.from(image.jpeg, 'base64') }));
  } finally {
    await page.close();
  }
}

export async function renderBrowserNoticePages(browser, origin, source, offset, limit) {
  const total = (await PDFDocument.load(source, { updateMetadata: false })).getPageCount();
  if (total > 60) throw Error('PDF exceeds 60 pages');
  const numbers = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, index) => offset + index + 1);
  const images = await rasterize(browser, origin, source, numbers, Number.MAX_SAFE_INTEGER, true);
  return { slides: images.map(image => image.jpeg), total };
}

export async function renderBrowserPreview(browser, origin, source, number) {
  if (!isOpenPreviewPage(number)) throw new RangeError('Preview page is locked');
  const [image] = await rasterize(browser, origin, source, [number], maxPreviewBytes);
  return image.jpeg;
}

export async function renderBrowserSample(browser, origin, source, maxBytes, block) {
  const original = await PDFDocument.load(source, { updateMetadata: false });
  const { start, end } = previewPageRange(block, original.getPageCount());
  const budget = Math.floor((maxBytes - 64 * 1024) / (end - start));
  const numbers = Array.from({ length: end - start }, (_, index) => start + index + 1);
  const images = await rasterize(browser, origin, source, numbers, budget);
  const sample = await PDFDocument.create();
  for (const { jpeg, width, height } of images) {
    const image = await sample.embedJpg(jpeg);
    sample.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  const result = await sample.save();
  if (result.length > maxBytes) throw new RangeError('Preview sample exceeds the size limit');
  return Buffer.from(result);
}
