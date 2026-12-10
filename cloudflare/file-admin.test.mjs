import assert from 'node:assert/strict';
import { routeFileAdmin } from './file-admin.js';

const origin = 'https://onlibry-preview.test/api/file-admin';
const env = { FILE_ADMIN_UPSTREAM_SECRET: 'storage-fixture-key' };
let calls = 0;
const dependencies = {
  verifyAdmin: async req => ({ allowed: req.headers.authorization === 'Bearer allowed-fixture', status: 403 }),
  async forward(url, init) {
    calls++;
    assert.equal(url.origin, 'https://onlibry.mdhabibul12212141.workers.dev');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.get('Authorization'), null);
    assert.equal(init.headers.get('X-Admin-Key'), env.FILE_ADMIN_UPSTREAM_SECRET);
    if (url.pathname === '/upload') {
      assert.equal(init.method, 'POST');
      const forwarded = new Response(init.body, { headers: init.headers });
      const form = await forwarded.formData();
      assert.equal(form.get('fileId'), 'fixture-document');
      assert.equal(await form.get('file').text(), '%PDF-fixture');
    }
    if (url.pathname === '/list') assert.equal(url.search, '?cursor=page-2');
    if (init.method === 'DELETE') assert.equal(url.pathname, '/delete/fixture%20document');
    return Response.json({ success: true });
  },
};
const admin = { Authorization: 'Bearer allowed-fixture', 'X-Admin-Key': 'browser-supplied' };
const request = (path, init) => new Request(origin + path, init);
const dispatch = (path, init, settings = env) => routeFileAdmin(request(path, init), settings, dependencies);

assert.equal((await dispatch('/list')).status, 401);
assert.equal((await dispatch('/list', { headers: { Authorization: 'Bearer denied-fixture' } })).status, 403);
assert.equal((await dispatch('/list', { headers: admin }, {})).status, 503);
assert.equal((await dispatch('/delete/invalid%2Fid', { method: 'DELETE', headers: admin })).status, 400);
assert.equal((await dispatch('/upload', { method: 'POST', headers: admin, body: 'not a form' })).status, 415);
assert.equal(calls, 0);

const body = new FormData();
body.append('file', new Blob(['%PDF-fixture'], { type: 'application/pdf' }), 'fixture.pdf');
body.append('fileId', 'fixture-document');
const uploaded = await dispatch('/upload', { method: 'POST', headers: admin, body });
assert.deepEqual(await uploaded.json(), { success: true });
assert.equal(uploaded.headers.get('Cache-Control'), 'private, no-store');
assert.equal((await dispatch('/list?cursor=page-2&unsupported=ignored', { headers: admin })).status, 200);
assert.equal((await dispatch('/delete/fixture%20document', { method: 'DELETE', headers: admin })).status, 200);
assert.equal(calls, 3);
console.log('File admin fixture passed for authorization, safe paths, streamed multipart, listing and deletion');
