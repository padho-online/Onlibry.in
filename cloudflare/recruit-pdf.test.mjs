// RecruitFetchX PDF text extraction fixtures.
//
// Proves the Cloudflare implementation keeps the Vercel contract: the same
// bearer, the same URL and domain allowlist, the same 8 MiB cap, the same page
// and text limits and the same 401/422 error behaviour. No browser, no network
// and no database.
import assert from 'node:assert/strict';
import { parseLegacyBody, responseAdapter } from './http.js';
import {
  PDF_MAX_BYTES, PDF_MAX_PAGES, PDF_MAX_TEXT,
  isPdf, parsePdfRequest, readPdfBytes, truncateText,
} from './recruit-pdf-guard.js';
import { pdfBearerAccepted, recruitPdfExtract } from './recruit-pdf.js';

const secret = 'r'.repeat(64);
const env = { RFX_AI_ADMIN_SECRET: secret };
const pdfBytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const extract = 'NATIONAL RECRUITMENT BOARD\nAdvertisement No: NRB/2026/117\nTotal vacancies: 1234 posts\n';

async function call(body, { headers = {}, dependencies = {}, method = 'POST' } = {}) {
  const request = new Request('https://onlibry-web.example/api/indexx?engine=recruitfetchx&pdfExtract=1', { method });
  const { res } = responseAdapter(request);
  const response = await recruitPdfExtract({ method, headers, body }, res, {
    env,
    origin: 'https://onlibry-web.example',
    fetchPdf: async () => new Response(pdfBytes, { status: 200 }),
    extract: async () => extract,
    ...dependencies,
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, headers: response.headers };
}

// 1. Bearer contract.
assert.equal(pdfBearerAccepted('Bearer ' + secret, secret), true);
assert.equal(pdfBearerAccepted('Bearer ' + secret + 'x', secret), false);
assert.equal(pdfBearerAccepted('bearer ' + secret, secret), false);
assert.equal(pdfBearerAccepted('', secret), false);
assert.equal(pdfBearerAccepted('Bearer ' + secret, 'short'), false);
assert.equal(pdfBearerAccepted('Bearer ' + secret, undefined), false);

// 2. Authorization is enforced before any fetch happens.
let fetched = 0;
const unauthorized = await call('{"url":"https://example.gov.in/a.pdf","domain":"example.gov.in"}', {
  headers: { authorization: 'Bearer wrong' },
  dependencies: { fetchPdf: async () => { fetched += 1; return new Response(pdfBytes); } },
});
assert.equal(fetched, 0);
assert.equal(unauthorized.status, 401);

// 3. URL and domain allowlist.
assert.equal(parsePdfRequest({ url: 'https://example.gov.in/notices/a.pdf', domain: 'example.gov.in' }).hostname, 'example.gov.in');
assert.equal(parsePdfRequest(JSON.stringify({ url: 'https://cdn.example.gov.in/a.pdf', domain: 'example.gov.in' })).hostname, 'cdn.example.gov.in');
for (const bad of [
  { url: 'http://example.gov.in/a.pdf', domain: 'example.gov.in' },
  { url: 'https://example.gov.in:8443/a.pdf', domain: 'example.gov.in' },
  { url: 'https://user:pass@example.gov.in/a.pdf', domain: 'example.gov.in' },
  { url: 'https://evil.example.com/a.pdf', domain: 'example.gov.in' },
  { url: 'https://notexample.gov.in/a.pdf', domain: 'example.gov.in' },
  { url: 'https://example.gov.in/a.pdf', domain: 'localhost' },
  { url: 'https://example.gov.in/a.pdf' },
  { url: 'not a url', domain: 'example.gov.in' },
]) {
  assert.throws(() => parsePdfRequest(bad), /Invalid URL/, JSON.stringify(bad));
}

// 4. A rejected target never reaches the browser.
let extracted = 0;
const rejected = await call('{"url":"https://evil.example.com/a.pdf","domain":"example.gov.in"}', {
  headers: { authorization: 'Bearer ' + secret },
  dependencies: { extract: async () => { extracted += 1; return ''; } },
});
assert.equal(extracted, 0);
assert.equal(rejected.status, 422);

// 5. Happy path returns the extracted text and the PDF magic is required.
const good = await call('{"url":"https://example.gov.in/notices/a.pdf","domain":"example.gov.in"}', {
  headers: { authorization: 'Bearer ' + secret },
});
assert.equal(good.status, 200);
assert.equal(good.body.success, true);
assert.equal(good.body.text, extract);
assert.equal(good.headers.get('Cache-Control'), 'private, no-store');
assert.equal(good.headers.get('X-Robots-Tag'), 'noindex, nofollow');

const notPdf = await call('{"url":"https://example.gov.in/a.pdf","domain":"example.gov.in"}', {
  headers: { authorization: 'Bearer ' + secret },
  dependencies: { fetchPdf: async () => new Response('<html>nope</html>') },
});
assert.equal(notPdf.status, 422);

// 6. Byte cap cancels the stream instead of buffering an oversized document.
let cancelled = false;
const oversized = new Response(new ReadableStream({
  pull(controller) {
    controller.enqueue(new Uint8Array(1024 * 1024));
  },
  cancel() { cancelled = true; },
}), { status: 200 });
await assert.rejects(() => readPdfBytes(oversized), /PDF too large/);
assert.equal(cancelled, true);

// 7. Caps and text truncation.
assert.equal(PDF_MAX_PAGES, 40);
assert.equal(PDF_MAX_TEXT, 60000);
assert.equal(truncateText('x'.repeat(PDF_MAX_TEXT + 10)).length, PDF_MAX_TEXT);
assert.equal(truncateText(undefined), '');
assert.equal(isPdf(Uint8Array.from([0x25, 0x50, 0x44, 0x46])), false);

// 8. Upstream failures stay a 422 with the documented message.
const offline = await call('{"url":"https://example.gov.in/a.pdf","domain":"example.gov.in"}', {
  headers: { authorization: 'Bearer ' + secret },
  dependencies: { fetchPdf: async () => { throw new Error('offline'); } },
});
assert.equal(offline.status, 422);
assert.equal(offline.body.error, 'PDF extraction unavailable');

// 9. Legacy POST bodies reach handlers in the shape they already expect.
assert.deepEqual(parseLegacyBody('{"action":"run-now"}'), { action: 'run-now' });
assert.equal(parseLegacyBody('not json'), 'not json');
assert.equal(parseLegacyBody(''), undefined);

console.log(`RecruitFetchX PDF extraction fixtures passed for bearer, allowlist, ${PDF_MAX_BYTES / 1024 / 1024} MiB cap, page/text limits and error contract`);
