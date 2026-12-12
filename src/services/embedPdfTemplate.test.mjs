import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument, decodePDFRawStream, degrees, rgb } from 'pdf-lib';
import { embedPdfTemplate } from './embedPdfTemplate.js';
import { brandingDefaults } from './pdfBrandingDesign.js';

const source = await PDFDocument.create();
for (let index = 0; index < 82; index++) {
  const page = source.addPage(index % 2 ? [520, 320] : [330, 450]);
  page.setCropBox(15, 20, page.getWidth() - 30, page.getHeight() - 40);
  page.setRotation(degrees(index % 4 * 90));
  page.drawText('Original educational content, page ' + (index + 1), { x: 30, y: 130, size: 14 });
  page.drawLine({ start: { x: 30, y: 115 }, end: { x: 270, y: 115 }, thickness: 2, color: rgb(0, 0.25, 0.5) });
}
const original = await source.save();
const template = { id: 'test', design: {
  ...brandingDefaults, placement:'outside', headerGradient: true, pageBorder: true, leftStrip: true, rightStrip: true,
  footerText: '{website} • {url}', pageFormat: 'Page {page} of {pages}', watermarkEnabled: true,
  watermarkText: 'Onlibry study collection'
} };
const updates = [];
const options = { template, title: 'MBA sample study material',
  loadLogo: () => readFile(new URL('../assets/logo.png', import.meta.url)),
  onProgress: (...phase) => updates.push(phase)
};
const processed = await embedPdfTemplate(original, options);
assert.equal(updates.filter(([phase]) => phase === 'Processing pages').length, 82);
assert.deepEqual(updates.at(-1), ['Validating PDF']);
assert.equal(await embedPdfTemplate(processed, options), processed);
assert.equal(await embedPdfTemplate(original), original);
await assert.rejects(embedPdfTemplate(processed, { ...options, template: { ...template, id: 'other' } }), /original source PDF/);
await assert.rejects(embedPdfTemplate(new Uint8Array([1, 2, 3]), options));
const result = await PDFDocument.load(processed);
const overlay = await PDFDocument.load(await embedPdfTemplate(original, {
  ...options, template: { ...template, design: { ...template.design, placement:'overlay' } },
}));
assert.equal(result.getPageCount(), 82);
const bandSource = await PDFDocument.create();
bandSource.addPage([300, 400]);
const bandBytes = await bandSource.save();
for (const [placement, width] of [['overlay', 300], ['outside', 332]]) {
  const branded = await PDFDocument.load(await embedPdfTemplate(bandBytes, {
    template: { id: 'edge-to-edge', design: { ...brandingDefaults, placement, headerLogo: false } }
  }));
  const page = branded.getPage(0);
  const streams = page.node.Contents().asArray().map(ref => page.doc.context.lookup(ref));
  const commands = streams.map(stream => new TextDecoder().decode(decodePDFRawStream(stream).decode())).join('\n');
  assert.match(commands, new RegExp('^' + width + ' 0 l$', 'm'));
}
for (const [index, page] of result.getPages().entries()) {
  const before = source.getPage(index);
  assert.equal(page.getRotation().angle, before.getRotation().angle);
  assert.ok(page.getCropBox().width > before.getCropBox().width);
  assert.ok(page.getCropBox().height > before.getCropBox().height);
  assert.deepEqual(overlay.getPage(index).getCropBox(), before.getCropBox());
  assert.deepEqual(overlay.getPage(index).getMediaBox(), before.getMediaBox());
  assert.equal(overlay.getPage(index).getRotation().angle, before.getRotation().angle);
}
if (process.argv[2]) {
  await mkdir(process.argv[2], { recursive: true });
  await Promise.all([
    writeFile(join(process.argv[2], 'template-original.pdf'), original),
    writeFile(join(process.argv[2], 'template-processed.pdf'), processed)
  ]);
}
console.log('82-page mixed-format processing, rotation, progress, validation and repeat safety passed');
