import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createPreviewPdf } from '../../lib/preview-pdf.js';
import { isOpenPreviewPage } from '../../lib/file-preview-pattern.js';

// Build a 50-page source and extract the safe 30-open-page preview PDF.
const source = await PDFDocument.create();
const font = await source.embedFont(StandardFonts.Helvetica);
for (let number = 1; number <= 50; number += 1) {
  const page = source.addPage([400 + (number % 3) * 10, 600]);
  page.drawRectangle({ x: 24, y: 80, width: 180, height: 70, color: rgb(0.1, 0.4, 0.25) });
  page.drawText(`PAGE ${number} ${isOpenPreviewPage(number) ? 'OPEN-CONTENT' : 'LOCKED-SECRET'}`,
    { x: 24, y: 460, font, size: 16 });
}
const preview = await createPreviewPdf(await source.save());
let pdfRequests = 0;

const fixtureHtml = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body,#root{margin:0;height:100%;} #root{height:100vh;}</style></head>
<body><div id="root"></div><script type="module" src="/__pattern-fixture.jsx"></script></body></html>`;
const fixtureCode = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import PatternPdfPreview from '/src/viewer/PatternPdfPreview.jsx';
const locked = page => React.createElement('div', {'data-locked-banner': page}, 'Locked page ' + page + ' purchase banner');
createRoot(document.getElementById('root')).render(React.createElement(PatternPdfPreview, {
  pdfUrl: '/__preview.pdf',
  fileId: 'locked-50',
  fileName: 'Locked 50 page test.pdf',
  totalPages: 50,
  renderLockedPage: locked,
  onClose: () => { window.__closed = true; }
}));
`;

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{
    name: 'pattern-preview-fixture',
    configureServer(dev) {
      dev.middlewares.use((request, response, next) => {
        const path = new URL(request.url, 'http://fixture').pathname;
        if (path === '/__fixture') {
          response.setHeader('Content-Type', 'text/html');
          response.end(fixtureHtml);
          return;
        }
        if (path === '/favicon.ico') {
          response.writeHead(204);
          response.end();
          return;
        }
        if (path === '/__preview.pdf') {
          pdfRequests += 1;
          response.setHeader('Content-Type', 'application/pdf');
          response.setHeader('Cache-Control', 'no-store');
          response.end(Buffer.from(preview.bytes));
          return;
        }
        next();
      });
    },
    resolveId(id) { if (id === '/__pattern-fixture.jsx') return id; },
    load(id) { if (id === '/__pattern-fixture.jsx') return fixtureCode; },
  }],
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const requests = [];
  const errors = [];
  page.on('request', request => requests.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(origin + '/__fixture', { waitUntil: 'networkidle0' });

  const renderedCanvas = async number => page.waitForFunction(pageNumber => {
    const canvas = document.querySelector(`[data-page="${pageNumber}"] canvas`);
    if (!canvas || !canvas.width || !canvas.height) return false;
    const context = canvas.getContext('2d');
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < data.length; i += 97) {
      if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) return true;
    }
    return false;
  }, { timeout: 15000 }, number);
  const scrollTo = number => page.evaluate(pageNumber => {
    document.querySelector(`[data-page="${pageNumber}"]`).scrollIntoView({ block: 'start' });
  }, number);

  await renderedCanvas(1);
  assert.equal(await page.evaluate(() => document.querySelectorAll('[data-page]').length), 50,
    'original page numbering keeps 50 page sections');
  assert.match(await page.$eval('[data-page="1"]', element => element.textContent), /Page 1/);
  assert.match(await page.$eval('body', element => element.textContent), /Page 1 \/ 50/);

  // Locked positions show unlock banners, not page content.
  for (const lockedPage of [4, 5, 49, 50]) {
    await scrollTo(lockedPage);
    await page.waitForFunction(pageNumber => {
      const section = document.querySelector(`[data-page="${pageNumber}"]`);
      return Boolean(section?.querySelector(`[data-locked-banner="${pageNumber}"]`)
        && section.textContent.includes(`Page ${pageNumber}`)
        && section.textContent.includes(`Locked page ${pageNumber}`));
    }, { timeout: 8000 }, lockedPage);
    assert.equal(await page.$(`[data-page="${lockedPage}"] canvas`), null);
    assert.equal(await page.$(`[data-page="${lockedPage}"] img`), null);
  }

  // Open pages keep original labels and use client-side PDF.js canvases.
  for (const openPage of [6, 48]) {
    await scrollTo(openPage);
    await renderedCanvas(openPage);
    assert.equal(await page.$(`[data-page="${openPage}"] img`), null);
    assert.match(await page.$eval(`[data-page="${openPage}"]`, element => element.textContent), new RegExp(`Page ${openPage}`));
  }

  // Mobile toolbar menu, zoom and page jump work without server rendering.
  assert.ok(await page.$eval('[aria-label="Reader menu"]', element => getComputedStyle(element).display !== 'none'));
  const clickControl = label => page.$eval(`[aria-label="${label}"], button[aria-label="${label}"]`, element => element.click());
  await clickControl('Reader menu');
  await scrollTo(1);
  await renderedCanvas(1);
  const widthBefore = await page.$eval('[data-page="1"]', element => parseFloat(element.style.width));
  const canvasBefore = await page.$eval('[data-page="1"] canvas', element => element.width);
  await clickControl('Zoom in');
  await page.waitForFunction(() => document.body.textContent.includes('125%'));
  await renderedCanvas(1);
  const widthAfter = await page.$eval('[data-page="1"]', element => parseFloat(element.style.width));
  const canvasAfter = await page.$eval('[data-page="1"] canvas', element => element.width);
  assert.ok(widthAfter > widthBefore, 'zoom changes page width');
  assert.ok(canvasAfter > canvasBefore, 'zoom re-renders the client canvas');

  await page.$$eval('button', buttons => buttons.find(button => button.textContent.trim() === 'Fit width')?.click());
  await page.$eval('[aria-label="Page number"]', input => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '46');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.$eval('[aria-label="Page number"]', input => input.form.requestSubmit());
  await page.waitForFunction(() => document.body.textContent.includes('Page 46 / 50'));
  await renderedCanvas(46);

  for (const width of [390, 360]) {
    await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.waitForFunction(viewportWidth => document.querySelector('[data-page="1"]')?.style.width
      && parseFloat(document.querySelector('[data-page="1"]').style.width) <= viewportWidth, {}, width);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `mobile overflow at ${width}: ${overflow}px`);
  }

  const allowed = requests.every(value => {
    const url = new URL(value);
    return url.origin === origin && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/preview/')
      && !url.hostname.includes('workers.dev');
  });
  assert.ok(allowed, 'browser test made no API or Browser Run requests');
  assert.equal(pdfRequests, 1, 'preview PDF downloaded once as one cached file');
  assert.deepEqual(errors, []);
  console.log('Headless mobile viewer test passed at 390px and 360px: 50 original page positions, locked banners, client PDF.js rendering, zoom/jump, no API or Browser Run requests');
} finally {
  await browser?.close();
  await server.close();
}
