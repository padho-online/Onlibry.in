import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import puppeteer from 'puppeteer-core';
import { renderBlogOg } from '../lib/blog-og-image.js';
import { drawOgInBrowser } from './blog-og.js';
import { responseAdapter } from './http.js';

const origin = process.env.OG_PREVIEW_ORIGIN;
const browser = origin ? null : await puppeteer.launch({ executablePath: process.env.BROWSER_EXECUTABLE, headless: true });
const paths = ['node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf',
  'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf', 'src/assets/logo.png'];
const assets = await Promise.all(paths.map(path => readFile(path, 'base64')));
assets.push(await readFile('lib/blog-og-layout.js', 'utf8'));
const cases = [
  ['currentaffairs', 'Migration render comparison for Current Affairs'],
  ['recruitment', 'Recruitment and Competitive Examinations: eligibility, dates and application instructions for students'],
  ['blog', 'A long title to compare line breaking, logo sizing, text placement, font behavior and output dimensions for an Onlibry cover. '.repeat(2).trim()],
];

async function pixels(bytes) {
  const image = await loadImage(bytes);
  assert.equal(image.width, 1200);
  assert.equal(image.height, 630);
  const context = createCanvas(image.width, image.height).getContext('2d');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}

try {
  await mkdir('.wrangler/render-evidence', { recursive: true });
  for (const [index, [category, title]] of cases.entries()) {
    // Workers Free allows one new Browser Run session every 20 seconds.
    if (origin && index) await delay(21000);
    const url = new URL('/api/render', origin || 'https://preview.example');
    url.search = new URLSearchParams({ og: '1', category, title });
    const { res, response } = responseAdapter(new Request(url));
    await renderBlogOg({ query: { title, category } }, res);
    const original = Buffer.from(await response().arrayBuffer());
    const remote = origin ? await fetch(url, { signal: AbortSignal.timeout(45000) }) : null;
    if (remote) {
      assert.equal(remote.status, 200);
      assert.equal(remote.headers.get('content-type'), 'image/png');
      assert.match(remote.headers.get('x-robots-tag'), /noindex/);
    }
    const migrated = remote ? Buffer.from(await remote.arrayBuffer()) : Buffer.from(await drawOgInBrowser(browser, title, category, assets), 'base64');
    const [expected, actual] = await Promise.all([pixels(original), pixels(migrated)]);
    let error = 0;
    for (let i = 0; i < actual.length; i++) error += Math.abs(actual[i] - expected[i]);
    const mean = error / actual.length;
    assert.ok(mean < 5, `${category} mean channel difference ${mean.toFixed(2)}`);
    await writeFile(`.wrangler/render-evidence/${category}-reference.png`, original);
    await writeFile(`.wrangler/render-evidence/${category}-browser.png`, migrated);
    console.log(`${category}: 1200 × 630, mean channel difference ${mean.toFixed(2)} / 255`);
  }
} finally {
  await browser?.close();
}
