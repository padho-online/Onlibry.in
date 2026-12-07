import { createCanvas } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { dirname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { isOpenPreviewPage, previewPageRange } from './file-preview-pattern.js';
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

async function openRasterDocument(source) {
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

  return {task, annotationMode:pdfjs.AnnotationMode.DISABLE};
}

async function rasterPage(original, number, annotationMode, maxBytes) {
  const page = await original.getPage(number);
  try {
    const size = page.getViewport({scale:1});
    const scale = Math.min(1440 / size.width, 1800 / size.height);
    const viewport = page.getViewport({scale});
    const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'#fff',annotationMode}).promise;
    return {jpeg:await encodePage(canvas,maxBytes),width:size.width,height:size.height};
  } finally {
    page.cleanup();
  }
}

export async function renderPreviewImage(source, number) {
  if (!isOpenPreviewPage(number)) throw new RangeError('Preview page is locked');
  const {task, annotationMode} = await openRasterDocument(source);
  try {
    const original = await task.promise;
    if (number > original.numPages) throw new RangeError('Preview page not found');
    return (await rasterPage(original, number, annotationMode, 900 * 1024)).jpeg;
  } finally {
    await task.destroy();
  }
}

export async function renderCompactSample(source, maxBytes, block) {
  const {task, annotationMode} = await openRasterDocument(source);
  try {
    const original = await task.promise;
    const sample = await PDFDocument.create();
    const {start,end} = previewPageRange(block, original.numPages);
    const pageBudget = Math.floor((maxBytes - 64 * 1024) / (end - start));
    for (let number = start + 1; number <= end; number++) {
      const {jpeg,width,height} = await rasterPage(original, number, annotationMode, pageBudget);
      const image = await sample.embedJpg(jpeg);
      sample.addPage([width,height]).drawImage(image,{x:0,y:0,width,height});
    }
    return Buffer.from(await sample.save());
  } finally {
    await task.destroy();
  }
}
