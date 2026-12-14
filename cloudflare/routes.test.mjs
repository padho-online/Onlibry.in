import assert from 'node:assert/strict';
import { isSpaRoute } from './routes.js';

for (const path of [
  '/login', '/login/', '/user-manual', '/user-manual/', '/admin', '/admin/files', '/admin/examenginex',
  '/files/collections/biology', '/files/search/algebra', '/mock-test/cpget',
  '/quiz/general-knowledge', '/notification/123', '/info/contact',
  '/viewer/file-123', '/blog/edit/post-1',
]) assert.equal(isSpaRoute(path), true, `${path} should use the SPA shell`);

for (const path of ['/api/login', '/login/extra', '/user-manual/extra', '/admin-unknown', '/mock-test-results/extra']) {
  assert.equal(isSpaRoute(path), false, `${path} should not use the SPA shell`);
}

console.log('Cloudflare SPA routing checks passed');
