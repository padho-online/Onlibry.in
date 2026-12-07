import { createCanvas } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { dirname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { PdfCanvasFactory, setupPdfCanvas } from './pdf-canvas-adapter.js';

const require = createRequire(import.meta.url);
const pdfAssets = dirname(require.resolve('pdfjs-dist/package.json')) + sep;

async function encodePage(canvas, maxBytes) {
  for (const quality of [84, 68, 48]) {
    const jpeg = await canvas.encode('jpeg', quality);
    if (jpeg.length <= maxBytes) return jpeg;
  }

  const scale = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
  const thumbnail = createCanvas(Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale)));
  thumbnail.getContext('2d').drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
  return thumbnail.encode('jpeg', 55);
}

export async function renderCompactSample(source, maxBytes) {
  setupPdfCanvas();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  const task = pdfjs.getDocument({
    data: new Uint8Array(source),
    CanvasFactory: PdfCanvasFactory,
    standardFontDataUrl: pdfAssets + 'standard_fonts/',
    cMapUrl: pdfAssets + 'cmaps/',
    cMapPacked: true,
    wasmUrl: pdfAssets + 'wasm/',
    isEvalSupported: false,
    disableFontFace: true,
    enableXfa: false,
    canvasMaxAreaInBytes: 16 * 1024 * 1024
  });

  try {
    const original = await task.promise;
    const sample = await PDFDocument.create();
    const count = Math.min(original.numPages, 3);
    const pageBudget = Math.floor((maxBytes - 64 * 1024) / count);
    for (let number = 1; number <= count; number++) {
      const page = await original.getPage(number);
      try {
        const originalSize = page.getViewport({ scale: 1 });
        const scale = Math.min(1440 / originalSize.width, 1800 / originalSize.height);
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff',
          annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
        const image = await sample.embedJpg(await encodePage(canvas, pageBudget));
        const target = sample.addPage([originalSize.width, originalSize.height]);
        target.drawImage(image, { x: 0, y: 0, width: originalSize.width, height: originalSize.height });
      } finally {
        page.cleanup();
      }
    }
    return Buffer.from(await sample.save());
  } finally {
    await task.destroy();
  }
}
