import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, PDFDict, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { ensurePreviewPdf, PreviewNotFoundError } from './preview.js';
import deliverPdf from './delivery.js';
import worker from './worker.js';
import { createPreviewPdf, PREVIEW_MAX_PAGES, PREVIEW_SOURCE_MAX_BYTES } from '../lib/preview-pdf.js';
import {
  isOpenPreviewPage, PREVIEW_POLICY, previewCacheKey, previewOpenPageCount, previewPageIndex
} from '../lib/file-preview-pattern.js';
import { PdfCanvasFactory, setupPdfCanvas } from '../lib/pdf-canvas-adapter.js';

const require = createRequire(import.meta.url);
const pdfjsRoot = dirname(require.resolve('pdfjs-dist/package.json')) + sep;
const secret = 'local-pdf-test-secret';
const id = 'locked-50';
const objectKey = id;

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

class MemoryBucket {
  constructor() {
    this.objects = new Map();
    this.gets = [];
    this.puts = [];
  }
  meta(entry, key) {
    if (!entry) return null;
    return {
      key,
      size: entry.bytes.byteLength,
      etag: entry.etag,
      httpEtag: '"' + entry.etag + '"',
      customMetadata: entry.customMetadata || {},
      httpMetadata: entry.httpMetadata || {},
    };
  }
  async head(key) {
    return this.meta(this.objects.get(key), key);
  }
  async get(key, options = {}) {
    this.gets.push(key);
    const entry = this.objects.get(key);
    if (!entry) return null;
    if (options.onlyIf?.etagMatches && options.onlyIf.etagMatches !== entry.etag) return null;
    const bytes = options.range
      ? entry.bytes.slice(options.range.offset, options.range.offset + options.range.length)
      : entry.bytes;
    return {
      ...this.meta(entry, key),
      body: bytes,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
  }
  async put(key, value, options = {}) {
    this.puts.push(key);
    if (options.onlyIf?.etagDoesNotMatch === '*' && this.objects.has(key)) return null;
    const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
    const entry = {
      bytes,
      etag: digest(bytes),
      customMetadata: options.customMetadata || {},
      httpMetadata: options.httpMetadata || {},
    };
    this.objects.set(key, entry);
    return this.meta(entry, key);
  }
  replace(key, bytes) {
    this.objects.set(key, {
      bytes: new Uint8Array(bytes),
      etag: digest(bytes),
      customMetadata: {},
      httpMetadata: {},
    });
  }
}

function catalogDb(file) {
  return {
    prepare(query) {
      return {
        bind(...params) {
          return {
            all: async () => {
              if (query.includes("SELECT folder_id FROM file_folder_membership")) return { results: [] };
              const key = params[0];
              if (key !== file.id && key !== file.objectKey) return { results: [] };
              return { results: [{ ...file, price: 10, show_on_website: 1, folders: [] }] };
            },
          };
        },
      };
    },
  };
}

function grant(idValue, mode, seconds = 600) {
  const expiry = Math.floor(Date.now() / 1000) + seconds;
  const signature = createHmac('sha256', secret).update(JSON.stringify([idValue, mode, expiry])).digest('hex');
  return expiry + '.' + signature;
}

async function makeSource(totalPages = 50) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Secret Original Title');
  pdf.setAuthor('Private Author');
  pdf.setSubject('Locked Subject');
  pdf.setCreator('Secret Creator');
  pdf.setProducer('Secret Producer');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= totalPages; number += 1) {
    const page = pdf.addPage([400 + (number % 3) * 10, 600]);
    page.drawRectangle({ x: 24, y: 80, width: 180, height: 70, color: rgb(0.1, 0.4, 0.25) });
    page.drawText(`PAGE ${number} ${isOpenPreviewPage(number) ? 'OPEN-CONTENT' : 'LOCKED-SECRET'}`,
      { x: 24, y: 460, font, size: 16 });
    if (number === 1 || number === 4) {
      page.node.set(PDFName.of('Annots'), pdf.context.obj([{
        Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 60, 60], Contents: 'SECRET-ANNOTATION'
      }]));
    }
  }
  await pdf.attach(new TextEncoder().encode('SECRET-ATTACHMENT-BYTES'), 'secret-attachment.txt',
    { mimeType: 'text/plain', description: 'private attachment' });
  return pdf.save();
}

async function openPdf(bytes) {
  setupPdfCanvas();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    CanvasFactory: PdfCanvasFactory,
    standardFontDataUrl: pdfjsRoot + 'standard_fonts/',
    cMapUrl: pdfjsRoot + 'cmaps/',
    cMapPacked: true,
    wasmUrl: pdfjsRoot + 'wasm/',
    isEvalSupported: false,
    disableFontFace: true,
    enableXfa: false,
    useSystemFonts: true,
  });
  const doc = await task.promise;
  return {
    doc,
    async texts() {
      const result = [];
      for (let number = 1; number <= doc.numPages; number += 1) {
        const page = await doc.getPage(number);
        const content = await page.getTextContent();
        result.push(content.items.map(item => item.str).join(' '));
        page.cleanup();
      }
      return result;
    },
    async raster(number, scale = 1.4) {
      const page = await doc.getPage(number);
      try {
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff' }).promise;
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        return { width: canvas.width, height: canvas.height, data };
      } finally {
        page.cleanup();
      }
    },
    destroy: () => task.destroy(),
  };
}

function averageDifference(a, b) {
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  let total = 0;
  for (let i = 0; i < a.data.length; i += 1) total += Math.abs(a.data[i] - b.data[i]);
  return total / a.data.length;
}

const source = await makeSource(50);
const expectedOpen = Array.from({ length: 50 }, (_, i) => i + 1).filter(isOpenPreviewPage);
assert.equal(expectedOpen.length, previewOpenPageCount(50));

// 1. Preview PDF contains only permitted open pages, in order, with clean structure.
const generated = await createPreviewPdf(source);
assert.equal(generated.totalPages, 50);
assert.equal(generated.openPageCount, 30);
assert.equal(generated.policy, PREVIEW_POLICY);
assert.ok(generated.bytes.byteLength < source.byteLength);
const previewDoc = await PDFDocument.load(generated.bytes, { updateMetadata: false });
assert.equal(previewDoc.getPageCount(), 30);
assert.deepEqual(previewDoc.getPages().map(page => page.getWidth()),
  expectedOpen.map(page => 400 + (page % 3) * 10));
for (const page of previewDoc.getPages()) {
  for (const key of ['Annots', 'Metadata', 'PieceInfo', 'StructParents', 'Thumb', 'AA', 'OpenAction']) {
    assert.equal(page.node.has(PDFName.of(key)), false, 'preview page has ' + key);
  }
}
for (const key of ['Metadata', 'Outlines', 'Names', 'OpenAction', 'AA', 'AcroForm', 'StructTreeRoot', 'MarkInfo', 'Lang', 'PageLabels', 'Threads', 'Perms']) {
  assert.equal(previewDoc.catalog.has(PDFName.of(key)), false, 'preview catalog has ' + key);
}
assert.equal(previewDoc.getTitle(), 'Onlibry preview');
assert.equal(previewDoc.getAuthor(), undefined);
assert.equal(previewDoc.getSubject(), undefined);
const previewLatin = Buffer.from(generated.bytes).toString('latin1');
assert.ok(!previewLatin.includes('secret-attachment.txt'));
assert.ok(!previewLatin.includes('Secret Original Title'));
const sourceDoc = await PDFDocument.load(source, { updateMetadata: false });
assert.equal(sourceDoc.catalog.has(PDFName.of('Names')), true, 'source has attachment Names tree');
assert.equal(sourceDoc.getPage(0).node.has(PDFName.of('Annots')), true, 'source page 1 has annotation');
assert.equal(sourceDoc.getPage(3).node.has(PDFName.of('Annots')), true, 'source page 4 has annotation');

// 2. Extracted text proves locked pages and annotations are absent; open pages keep order.
const previewPdf = await openPdf(generated.bytes);
try {
  const texts = await previewPdf.texts();
  assert.equal(texts.length, 30);
  for (let i = 0; i < expectedOpen.length; i += 1) {
    assert.ok(texts[i].includes(`PAGE ${expectedOpen[i]} OPEN-CONTENT`), `preview page ${i + 1} mismatch: ${texts[i]}`);
    assert.ok(!texts[i].includes('LOCKED-SECRET'));
    assert.ok(!texts[i].includes('SECRET-ANNOTATION'));
    assert.ok(!texts[i].includes('SECRET-ATTACHMENT'));
  }
  const allText = texts.join(' ');
  for (const locked of [4, 5, 9, 10, 49, 50]) {
    assert.ok(!allText.includes(`PAGE ${locked} `), `locked page ${locked} leaked`);
  }
  for (let page = 1; page <= 50; page += 1) {
    assert.equal(previewPageIndex(page), expectedOpen.indexOf(page) + 1);
  }

  // 3. Rendering accuracy: preview page matches original open page pixels.
  const originalPdf = await openPdf(source);
  try {
    for (const page of [1, 6, 48]) {
      const originalImage = await originalPdf.raster(page);
      const previewImage = await previewPdf.raster(previewPageIndex(page));
      const difference = averageDifference(originalImage, previewImage);
      assert.ok(difference < 1, `page ${page} pixel difference ${difference}`);
    }
  } finally {
    await originalPdf.destroy();
  }
} finally {
  await previewPdf.destroy();
}

// 4. Worker internal preview route, cache lifecycle and 100 concurrent readers.
const file = { id, objectKey, is_premium: 1 };
const bucket = new MemoryBucket();
bucket.replace(objectKey + '.pdf', source);
const env = {
  FILE_DELIVERY_SECRET: secret,
  FILE_FOLDER_SCOPES: 'false',
  CATALOG: catalogDb(file),
  MY_BUCKET: bucket,
};
const unauthorized = await worker.fetch(new Request('https://example.test/internal/preview', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
}), env);
assert.equal(unauthorized.status, 403);
assert.equal(bucket.gets.length, 0);
const first = await worker.fetch(new Request('https://example.test/internal/preview', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
  body: JSON.stringify({ id }),
}), env);
assert.equal(first.status, 200);
assert.deepEqual(await first.json(), { totalPages: 50, previewPattern: '3-open-2-locked', cached: false });
assert.equal(bucket.gets.filter(key => key === objectKey + '.pdf').length, 1);
const previewEtag = await bucket.head(objectKey + '.pdf');
const expectedCacheKey = previewCacheKey({ id, version: previewEtag.etag });
const cachedObject = await bucket.head(expectedCacheKey);
assert.ok(cachedObject);
assert.equal(cachedObject.customMetadata.totalPages, '50');
assert.equal(cachedObject.customMetadata.previewPolicy, PREVIEW_POLICY);
assert.equal(cachedObject.customMetadata.previewPattern, '3-open-2-locked');
assert.equal(cachedObject.httpMetadata.contentType, 'application/pdf');
const second = await worker.fetch(new Request('https://example.test/internal/preview', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
  body: JSON.stringify({ id }),
}), env);
assert.deepEqual(await second.json(), { totalPages: 50, previewPattern: '3-open-2-locked', cached: true });
assert.equal(bucket.gets.filter(key => key === objectKey + '.pdf').length, 1, 'cache hit must not refetch original PDF');

// Concurrent readers in one isolate share a single generation.
const concurrentBucket = new MemoryBucket();
concurrentBucket.replace(objectKey + '.pdf', source);
let generationCount = 0;
const results = await Promise.all(Array.from({ length: 100 }, () => ensurePreviewPdf(concurrentBucket, file, {
  generate: async bytes => {
    generationCount += 1;
    return createPreviewPdf(bytes);
  },
})));
assert.equal(generationCount, 1);
assert.ok(results.every(result => result.totalPages === 50));
assert.equal(concurrentBucket.gets.filter(key => key === objectKey + '.pdf').length, 1);
assert.equal(concurrentBucket.puts.filter(key => key.startsWith('file-previews/')).length, 1);
const reuse = await ensurePreviewPdf(concurrentBucket, file, {
  generate: async () => { throw Error('cache hit must not regenerate'); },
});
assert.equal(reuse.cached, true);
assert.equal(reuse.totalPages, 50);

// 100 concurrent student preview deliveries read the same cached preview object.
const envDelivery = { FILE_DELIVERY_SECRET: secret, CATALOG: catalogDb(file), MY_BUCKET: concurrentBucket };
const beforeDeliveries = concurrentBucket.gets.filter(key => key === objectKey + '.pdf').length;
const previewCacheKeyValue = previewCacheKey({ id, version: (await concurrentBucket.head(objectKey + '.pdf')).etag });
const deliveries = await Promise.all(Array.from({ length: 100 }, () =>
  deliverPdf(new Request(`https://example.test/preview/${objectKey}?grant=${grant(id, 'preview')}`), envDelivery)));
for (const response of deliveries) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/pdf');
  assert.match(response.headers.get('Cache-Control'), /no-store/);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual(bytes, generated.bytes);
}
assert.equal(concurrentBucket.gets.filter(key => key === objectKey + '.pdf').length, beforeDeliveries,
  'preview delivery must not read the original protected PDF');
assert.equal(concurrentBucket.gets.filter(key => key === previewCacheKeyValue).length, 100);

// Grant separation: preview grant cannot open original view; view grant cannot open preview.
assert.equal((await deliverPdf(new Request(`https://example.test/preview/${objectKey}?grant=${grant(id, 'view')}`), envDelivery)).status, 403);
assert.equal((await deliverPdf(new Request(`https://example.test/view/${objectKey}?grant=${grant(id, 'preview')}`), envDelivery)).status, 403);
assert.equal((await deliverPdf(new Request(`https://example.test/preview/${objectKey}`), envDelivery)).status, 403);
const ranged = await deliverPdf(new Request(`https://example.test/preview/${objectKey}?grant=${grant(id, 'preview')}`,
  { headers: { Range: 'bytes=0-3' } }), envDelivery);
assert.equal(ranged.status, 206);
assert.deepEqual([...new Uint8Array(await ranged.arrayBuffer())], [...generated.bytes.slice(0, 4)]);

// Invalidation: replacing the original PDF changes the content version and cache key.
const replacement = await makeSource(12);
concurrentBucket.replace(objectKey + '.pdf', replacement);
generationCount = 0;
const replaced = await ensurePreviewPdf(concurrentBucket, file, {
  generate: async bytes => { generationCount += 1; return createPreviewPdf(bytes); },
});
assert.equal(generationCount, 1);
assert.equal(replaced.totalPages, 12);
assert.equal(replaced.cached, false);
assert.notEqual(replaced.cacheKey, previewCacheKeyValue);
assert.equal(replaced.openPageCount, undefined);
const replacedPreview = await PDFDocument.load(await previewBytesFor(concurrentBucket, replaced.cacheKey), { updateMetadata: false });
assert.equal(replacedPreview.getPageCount(), previewOpenPageCount(12));
// Policy change also produces a new cache key.
const policyChanged = await ensurePreviewPdf(concurrentBucket, file, { policy: PREVIEW_POLICY + '-next' });
assert.notEqual(policyChanged.cacheKey, replaced.cacheKey);
assert.equal((await concurrentBucket.head(policyChanged.cacheKey))?.customMetadata.previewPolicy, PREVIEW_POLICY + '-next');

// 5. Referenced objects, actions, outlines and hidden layers are stripped or rejected.
const adversarial = await PDFDocument.create();
adversarial.setTitle('Adversarial Original Title');
const adversarialFont = await adversarial.embedFont(StandardFonts.Helvetica);
const adversarialPage = adversarial.addPage([300, 400]);
adversarialPage.drawText('OPEN PAGE', { x: 20, y: 340, font: adversarialFont, size: 14 });
adversarialPage.node.set(PDFName.of('PieceInfo'), adversarial.context.obj({ Secret: 'PAGE-SECRET-PIECEINFO' }));
adversarialPage.node.set(PDFName.of('AA'), adversarial.context.obj({ O: { S: 'JavaScript', JS: 'PAGE-SECRET-AA' } }));
adversarial.catalog.set(PDFName.of('OpenAction'), adversarial.context.obj({ S: 'JavaScript', JS: 'CATALOG-SECRET-JS' }));
adversarial.catalog.set(PDFName.of('AA'), adversarial.context.obj({ WC: { S: 'JavaScript', JS: 'CATALOG-SECRET-AA' } }));
adversarial.catalog.set(PDFName.of('Outlines'), adversarial.context.obj({ Type: 'Outlines', Count: 0 }));
const referencedStream = [...adversarial.context.enumerateIndirectObjects()]
  .find(([, object]) => object?.dict instanceof PDFDict);
assert.ok(referencedStream, 'fixture has a referenced stream');
referencedStream[1].dict.set(PDFName.of('PieceInfo'), adversarial.context.obj({ Secret: 'REFERENCED-SECRET-METADATA' }));
const unreferenced = adversarial.context.obj({ Type: 'EmbeddedFile', Secret: 'UNREFERENCED-EMBEDDED-SECRET' });
adversarial.context.assign(adversarial.context.nextRef(), unreferenced);
const adversarialPreview = await createPreviewPdf(await adversarial.save());
const adversarialLatin = Buffer.from(adversarialPreview.bytes).toString('latin1');
for (const secret of ['Adversarial Original Title', 'PAGE-SECRET-PIECEINFO', 'PAGE-SECRET-AA',
  'CATALOG-SECRET-JS', 'CATALOG-SECRET-AA', 'REFERENCED-SECRET-METADATA', 'UNREFERENCED-EMBEDDED-SECRET']) {
  assert.ok(!adversarialLatin.includes(secret), 'preview leaked ' + secret);
}
const adversarialDoc = await PDFDocument.load(adversarialPreview.bytes, { updateMetadata: false });
for (const key of ['OpenAction', 'AA', 'Outlines', 'OCProperties', 'Names', 'AcroForm', 'Metadata']) {
  assert.equal(adversarialDoc.catalog.has(PDFName.of(key)), false, 'preview catalog has ' + key);
}
for (const [, object] of adversarialDoc.context.enumerateIndirectObjects()) {
  const dict = object instanceof PDFDict ? object : object?.dict instanceof PDFDict ? object.dict : null;
  if (!dict) continue;
  for (const key of ['PieceInfo', 'Metadata', 'AA', 'OpenAction', 'JavaScript', 'JS', 'EmbeddedFiles', 'EF', 'RF']) {
    assert.equal(dict.has(PDFName.of(key)), false, 'preview object has ' + key);
  }
}

// Optional content (hidden layers) is rejected instead of exposing hidden content.
const layered = await PDFDocument.create();
layered.addPage([200, 200]);
layered.catalog.set(PDFName.of('OCProperties'), layered.context.obj({
  OCGs: [], D: { Name: 'Hidden layer', OFF: [] },
}));
await assert.rejects(createPreviewPdf(await layered.save()),
  error => error.code === 'PREVIEW_OPTIONAL_CONTENT' && error.status === 422);

// 6. Unsupported cases fail clearly with no browser fallback.
await assert.rejects(createPreviewPdf(new Uint8Array(PREVIEW_SOURCE_MAX_BYTES + 1)),
  error => error.code === 'PREVIEW_TOO_LARGE' && error.status === 413);
await assert.rejects(createPreviewPdf(new TextEncoder().encode('not a pdf')),
  error => error.code === 'PREVIEW_UNREADABLE');
const many = await PDFDocument.create();
for (let page = 0; page < PREVIEW_MAX_PAGES + 1; page += 1) many.addPage([100, 100]);
await assert.rejects(createPreviewPdf(await many.save()),
  error => error.code === 'PREVIEW_TOO_MANY_PAGES');
let oversizedRead = false;
const oversizedBucket = {
  async head() { return { size: PREVIEW_SOURCE_MAX_BYTES + 1, etag: 'oversized' }; },
  async get() { oversizedRead = true; throw Error('must not read oversized source'); },
  async put() { throw Error('must not write'); },
};
await assert.rejects(ensurePreviewPdf(oversizedBucket, { id: 'big', objectKey: 'big' }),
  error => error.code === 'PREVIEW_TOO_LARGE' && error.status === 413);
assert.equal(oversizedRead, false);
// A pre-generated cached preview for an existing large source is still served.
const oversizedCachedBucket = {
  async head(key) {
    if (key === 'big.pdf') return { size: PREVIEW_SOURCE_MAX_BYTES + 1, etag: 'big-etag' };
    if (key === previewCacheKey({ id: 'big', version: 'big-etag' })) {
      return { size: 123, etag: 'preview-etag', customMetadata: { totalPages: '50' } };
    }
    return null;
  },
  async get() { throw Error('cached large preview must not read the source'); },
  async put() { throw Error('cached large preview must not write'); },
};
const cachedLarge = await ensurePreviewPdf(oversizedCachedBucket, { id: 'big', objectKey: 'big' });
assert.equal(cachedLarge.cached, true);
assert.equal(cachedLarge.totalPages, 50);
const missingBucket = { async head() { return null; } };
await assert.rejects(ensurePreviewPdf(missingBucket, { id: 'missing', objectKey: 'missing' }), PreviewNotFoundError);

// 7. Locked preview workflow has no Browser Run import/call.
const gatewaySource = readFileSync(new URL('../lib/subscriptionx-core.js', import.meta.url), 'utf8');
assert.ok(!gatewaySource.includes('#file-sample-raster'));
assert.ok(!gatewaySource.includes('renderPreviewImage'));
assert.ok(!gatewaySource.includes('renderBrowserPreview'));
const serviceSource = readFileSync(new URL('../src/services/subscriptionService.js', import.meta.url), 'utf8');
assert.ok(!serviceSource.includes('getFilePreviewImage'));

async function previewBytesFor(bucketValue, key) {
  const object = await bucketValue.get(key);
  return new Uint8Array(await object.arrayBuffer());
}

console.log('Locked preview PDF tests passed: only open pages, clean metadata/structure, pixel match, 100 concurrent readers, cache reuse, invalidation, limits, zero Browser Run calls');
