import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import puppeteer from 'puppeteer-core';
import { stock } from '../lib/instagram-template.js';
import { renderTemplate } from '../lib/instagram-template-render.js';
import { renderInstagramInBrowser } from './instagram-render.js';

const paths = ['Regular', 'Bold'].map(weight => `node_modules/pdfjs-dist/standard_fonts/LiberationSans-${weight}.ttf`);
for (const path of paths) assert.ok(GlobalFonts.registerFromPath(path, 'OnlibrySans'));
const fonts = await Promise.all(paths.map(path => readFile(path, 'base64')));
const logo = await readFile('src/assets/logo.png');
const pack = structuredClone(stock[0]);
pack.slides.cover.layers.push({ type: 'text', label: 'Page number', value: '{{slide_number}} / {{total_slides}}', x: 820, y: 1190, w: 120, h: 48, size: 30, color: '#000000', align: 'left', font: 'OnlibrySans', bold: true });
const record = { kind: 'exam', title: 'University examination schedule', description: 'Migration fixture only', university: 'Onlibry' };
const options = { sections: [{ heading: 'Important Dates', content: 'Applications close on 15 December.' }] };
const recipes = [];
const native = await renderTemplate(pack, record, { ...options, logo: await loadImage(logo), onRecipe: recipe => recipes.push(recipe) });
const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_EXECUTABLE, headless: true });
try {
  const bundle = await readFile('dist/render-assets/instagram/render.js', 'utf8');
  const browserRender = (method, input) => renderInstagramInBrowser(browser, bundle, fonts, url => {
    assert.equal(url, 'onlibry-logo');
    return 'data:image/png;base64,' + logo.toString('base64');
  }, method, input);
  const migrated = await browserRender('renderCarousel', { pack, record, options });
  assert.equal(migrated.images.length, native.length);
  assert.deepEqual(migrated.recipes, recipes);
  assert.ok(recipes[0]?.changes.number && recipes[0]?.changes.total);
  const dimensions = async bytes => {
    const image = await loadImage(bytes);
    assert.deepEqual([image.width, image.height], [1080, 1350]);
    const context = createCanvas(1080, 1350).getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, 1080, 1350).data;
  };
  for (const [index, encoded] of migrated.images.entries()) {
    const [a, b] = await Promise.all([dimensions(native[index].toBuffer('image/jpeg', 92)), dimensions(Buffer.from(encoded, 'base64'))]);
    let delta = 0;
    for (let i = 0; i < a.length; i++) delta += Math.abs(a[i] - b[i]);
    assert.ok(delta / a.length < 5, `Slide ${index + 1} difference ${delta / a.length}`);
  }
  const renumbered = await browserRender('renderRecipe', { recipe: recipes[0], number: 2, total: 7 });
  assert.notEqual(renumbered, migrated.images[0]);
  console.log(`Instagram template fixtures passed ${native.length} native image comparisons and matching slide-number recipes`);
} finally {
  await browser.close();
}
