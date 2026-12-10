import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import puppeteer from 'puppeteer-core';
import { imageToBrowserPng } from './document-render.js';
import { printWordHtml } from '../lib/word-html-print.js';

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_EXECUTABLE, headless: true });
try {
  const dompurify = await readFile('node_modules/dompurify/dist/purify.min.js', 'utf8');
  const pdf = await printWordHtml(browser,
    '<div class="word-header">University fixture</div><h1>Schedule</h1><table><thead><tr><th>Date</th></tr></thead><tbody><tr><td>15 December</td></tr></tbody></table><div class="word-footer">Onlibry</div>',
    dompurify);
  const [page] = (await PDFDocument.load(pdf)).getPages();
  assert.ok(Math.abs(page.getWidth() - 841.9) < 2 && Math.abs(page.getHeight() - 595.3) < 2);
  await assert.rejects(printWordHtml(browser, '<img src="https://example.test/image.png">', dompurify), /Unsupported Word image/);

  const source = createCanvas(3000, 500);
  source.getContext('2d').fillRect(100, 100, 500, 200);
  const raster = await imageToBrowserPng(browser, source.toBuffer('image/png'), 'png');
  const result = await loadImage(raster.png);
  assert.deepEqual([result.width, result.height], [2600, 433]);
  console.log('Document fixtures passed landscape Word page geometry, external-image rejection and image scaling');
} finally {
  await browser.close();
}
