import assert from 'node:assert/strict';
import { responseAdapter } from './http.js';
import renderPage from '../lib/renderx-pages.js';
import renderSitemap from '../api/sitemap.js';
import { examDetailUrl, isExamNoticePath } from '../src/services/examFetchService.js';

const template = '<head><!-- RENDERX_HEAD --></head><div id="root"></div>';
const notice = {
  id: 'exam-1', title: 'MBA Exam & Timetable <December>', university: 'Example University',
  examPeriod: '2099-01', url: 'https://example.edu/notice.pdf?x=1&y=2', source: 'javascript:alert(1)',
};
const olderNotice = { ...notice, id: 'older', examPeriod: '', published: '2000-01-01' };
const universityNotices = async () => [notice, { ...notice, title: ' ' }, olderNotice, notice, { id: 'incomplete' }];
const noticePath = examDetailUrl(notice);

async function run(handler, path, query, overrides = {}) {
  const method = overrides.method || 'GET';
  const { res, response } = responseAdapter(new Request('https://onlibry.in' + path, { method }));
  await handler({ method, query, universityNotices, loadRenderTemplate: async () => template, ...overrides }, res);
  return { status: response().status, headers: response().headers, body: await response().text() };
}

assert.ok(isExamNoticePath(noticePath));
assert.ok(isExamNoticePath('/notification/examfetch:exam-1'));
assert.ok(!isExamNoticePath('/notification/123'));
assert.ok(!isExamNoticePath('/notification/recruitfetch%3Aexam-1'));
const index = await run(renderSitemap, '/sitemap.xml', {});
assert.match(index.body, /sitemap-exam-updates\.xml/);
assert.match(index.body, /sitemap-exams\.xml/);
const sitemap = await run(renderSitemap, '/sitemap-exam-updates.xml', { section: 'exam-updates' });
assert.equal(sitemap.status, 200);
assert.deepEqual([...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]),
  ['https://onlibry.in' + noticePath]);

const listing = await run(renderPage, '/exam-updates', { path: '/exam-updates' });
assert.equal(listing.status, 200);
assert.ok(listing.body.includes('href="' + noticePath + '"'));
assert.ok(!listing.body.includes(examDetailUrl(olderNotice)));
const detail = await run(renderPage, noticePath, { path: '/notification/examfetch:exam-1' });
assert.equal(detail.status, 200);
assert.ok(detail.body.includes('href="https://onlibry.in' + noticePath + '"'));
assert.match(detail.body, /<h1>MBA Exam &amp; Timetable &lt;December&gt;<\/h1>/);
assert.match(detail.body, /notice\.pdf\?x=1&amp;y=2/);
assert.doesNotMatch(detail.body, /javascript:/);
assert.equal((await run(renderPage, noticePath, { path: noticePath }, { method: 'HEAD' })).body, '');
const missing = await run(renderPage, noticePath, { path: '/notification/examfetch%3Amissing' });
assert.equal(missing.status, 404);
const fail = async () => { throw new Error('Fixture: exam feed down'); };
const unavailable = await run(renderSitemap, '/sitemap-exam-updates.xml', { section: 'exam-updates' }, { universityNotices: fail });
assert.equal(unavailable.status, 503);
assert.equal(unavailable.headers.get('cache-control'), 'no-store');

console.log('University notice SEO covers sitemap discovery, canonical crawlable HTML, date eligibility, escaping and missing URLs');
