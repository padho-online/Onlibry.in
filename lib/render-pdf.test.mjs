import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { syncBuiltinESMExports } from 'node:module';
import { mock, test } from 'node:test';

test('Workers download notices with native fetch and checks every redirect', async () => {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { userAgent: 'Cloudflare-Workers' }
  });
  const resolver = mock.method(dns, 'lookup', async () => [{ address: '1.1.1.1', family: 4 }]);
  syncBuiltinESMExports();
  const fetcher = mock.method(globalThis, 'fetch');
  try {
    const { fetchPdf } = await import('./render-pdf.js');
    const url = 'https://university.ac.in/notices/source.pdf';
    fetcher.mock.mockImplementation(async (target, options) => {
      assert.equal(options.redirect, 'manual');
      if (target.pathname.endsWith('source.pdf')) {
        return new Response(null, { status: 302, headers: { location: '/notices/actual.pdf' } });
      }
      return new Response('%PDF-1.7');
    });
    assert.equal((await fetchPdf(url)).toString(), '%PDF-1.7');
    assert.equal(resolver.mock.callCount(), 2);
    assert.equal((await fetchPdf('https://www.palamuruuniversity.com/notice.docx', { raw: true })).toString(), '%PDF-1.7');
    fetcher.mock.mockImplementation(async () => new Response('%PDF-1.7'));
    assert.equal((await fetchPdf('https://www.kuonline.co.in/notice.pdf')).toString(), '%PDF-1.7');
    assert.equal((await fetchPdf('https://www.ouexams.in/notice.pdf')).toString(), '%PDF-1.7');
    fetcher.mock.mockImplementation(async () => new Response(null, {
      status: 302, headers: { location: 'https://127.0.0.1/private.pdf' }
    }));
    await assert.rejects(fetchPdf(url), /Unsafe PDF URL/);
    fetcher.mock.mockImplementation(async () => new Response(new Uint8Array(4 * 1024 * 1024 + 1)));
    await assert.rejects(fetchPdf(url), /PDF too large/);
    await assert.rejects(fetchPdf('https://arbitrary.example/notice.pdf'), /Unsupported notice host/);
    let lookups = 0;
    resolver.mock.mockImplementation(async () => {
      lookups++;
      if (lookups === 1) throw Object.assign(new Error('queryA ENOTFOUND www.knruhs.telangana.gov.in'), { code: 'ENOTFOUND' });
      return [{ address: '1.1.1.1', family: 4 }];
    });
    fetcher.mock.mockImplementation(async () => new Response('%PDF-1.7'));
    assert.equal((await fetchPdf('https://www.knruhs.telangana.gov.in/notice.pdf')).toString(), '%PDF-1.7');
    assert.equal(lookups, 2);
    resolver.mock.mockImplementation(async () => [{ address: '127.0.0.1', family: 4 }]);
    await assert.rejects(fetchPdf(url), /non-public address/);
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
    if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
    else delete globalThis.navigator;
  }
});
