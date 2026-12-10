import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import puppeteer from 'puppeteer-core';
import { renderBrowserNoticePages, renderBrowserPreview, renderBrowserSample } from './pdf-renderer.js';
import { renderPreviewImage } from '../lib/file-sample-raster.js';
import { renderNoticePages } from '../lib/notice-render-native.js';

const root = new URL('../dist/render-assets/pdf/', import.meta.url);
const mime = { '.mjs': 'text/javascript', '.html': 'text/html', '.wasm': 'application/wasm' };
const server = createServer(async (request, response) => {
  const prefix = '/render-assets/pdf/';
  const path = request.url.slice(prefix.length);
  if (!request.url.startsWith(prefix) || !/^[a-z0-9_./-]+$/i.test(path) || path.split('/').includes('..')) return response.writeHead(404).end();
  try {
    const body = await readFile(new URL(path, root));
    response.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream' }).end(body);
  } catch { response.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = process.env.PDF_PREVIEW_ORIGIN || `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await puppeteer.launch({ executablePath: process.env.BROWSER_EXECUTABLE, headless: true });
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= 8; number++) {
    const page = pdf.addPage(number < 6 ? [300, 450] : [440, 300]);
    page.drawRectangle({ x: 20, y: 60, width: 120 + number, height: 70, color: rgb(0.1, 0.45, 0.28) });
    page.drawText(`Onlibry preview page ${number}`, { x: 20, y: 180, font, size: 16 });
  }
  const bytes = await pdf.save();
  await assert.rejects(renderBrowserPreview(browser, origin, bytes, 4), /locked/);
  await assert.rejects(renderBrowserPreview(browser, origin, bytes, 9), /locked/);
  const native = await loadImage(await renderPreviewImage(bytes, 6));
  const portable = await loadImage(await renderBrowserPreview(browser, origin, bytes, 6));
  assert.deepEqual([portable.width, portable.height], [native.width, native.height]);
  function pixels(image) {
    const context = createCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height).data;
  }
  const a = pixels(native);
  const b = pixels(portable);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference += Math.abs(a[i] - b[i]);
  assert.ok(difference / a.length < 3);
  const compact = await renderBrowserSample(browser, origin, bytes, 3 * 1024 * 1024, 1);
  const sample = await PDFDocument.load(compact);
  assert.deepEqual(sample.getPages().map(page => page.getSize()), Array.from({ length: 3 }, () => ({ width: 440, height: 300 })));
  const legacyNotice = await renderNoticePages(bytes, 5, 1);
  const notice = await renderBrowserNoticePages(browser, origin, bytes, 5, 1);
  assert.equal(notice.total, legacyNotice.total);
  const noticeImage = await loadImage(notice.slides[0]);
  assert.deepEqual([noticeImage.width, noticeImage.height], [legacyNotice.slides[0].width, legacyNotice.slides[0].height]);
  console.log(`Portable PDF raster passed locked-page enforcement, native visual comparison (${(difference / a.length).toFixed(2)} / 255), and compact sample page selection`);
} finally {
  await browser?.close();
  server.close();
}
