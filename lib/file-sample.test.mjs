import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { previewPageDisplay } from './file-preview-pattern.js';
import { createFileSample, FILE_SAMPLE_MAX_BYTES } from './file-sample.js';

const canvas = createCanvas(1500, 1500);
const context = canvas.getContext('2d');
const pixels = context.createImageData(canvas.width, canvas.height);
const noise = randomBytes(canvas.width * canvas.height * 3);
for (let pixel = 0; pixel < pixels.data.length / 4; pixel += 1) {
  pixels.data.set(noise.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
  pixels.data[pixel * 4 + 3] = 255;
}
context.putImageData(pixels, 0, 0);

const original = await PDFDocument.create();
const image = await original.embedPng(canvas.toBuffer('image/png'));
for (const width of [500, 510, 520, 990]) {
  const page = original.addPage([width, 720]);
  if (width < 990) page.drawImage(image, {x: 0, y: 0, width, height: 720});
  else page.drawText('Paid-only fourth page');
}

const source = await original.save();
const before = await PDFDocument.create();
const pages = await before.embedPages(original.getPages().slice(0, 3));
for (const page of pages) before.addPage([page.width, page.height]).drawPage(page);
const oldPreview = await before.save();
assert.ok(oldPreview.length > FILE_SAMPLE_MAX_BYTES);

const result = await createFileSample(source);
assert.equal(result.totalPages, 4);
assert.ok(result.bytes.length < FILE_SAMPLE_MAX_BYTES);
const compact = await PDFDocument.load(result.bytes);
assert.deepEqual(compact.getPages().map(page => page.getWidth()), [500, 510, 520]);
console.log('Oversized preview reduced from', oldPreview.length, 'to', result.bytes.length, 'bytes, retaining only pages 1–3.');

const sequence = await PDFDocument.create();
for (let page = 1; page <= 12; page++) {
  sequence.addPage([490 + page, 720]).drawText('Page ' + page);
}
const sequenceBytes = await sequence.save();
for (const [block, expected] of [[0,[491,492,493]],[1,[496,497,498]],[2,[501,502]]]) {
  const result = await createFileSample(sequenceBytes, block);
  assert.equal(result.totalPages,12);
  assert.deepEqual((await PDFDocument.load(result.bytes)).getPages().map(page => page.getWidth()), expected);
}
await assert.rejects(createFileSample(sequenceBytes, -1), /Invalid preview block/);
await assert.rejects(createFileSample(sequenceBytes, 3), /Preview pages not found/);
console.log('Only pages 1–3, 6–8 and 11–12 are included in their corresponding sample blocks.');

assert.deepEqual(Array.from({length:12},(_,i)=>previewPageDisplay(i+1,3,true)),
 ['sample','sample','sample','locked','locked','image','image','image','locked','locked','image','image']);
assert.equal(previewPageDisplay(6,3,false),'locked');
