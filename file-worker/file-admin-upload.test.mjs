import assert from 'node:assert/strict';
import admin from './file-admin.js';

let storedKey = '';
let storedBytes;
const env = {
  ADMIN_SECRET_KEY: 'fixture-admin-secret',
  MY_BUCKET: {
    async put(key, value, options) {
      storedKey = key;
      assert.equal(options.httpMetadata.contentType, 'application/pdf');
      const reader = value.getReader();
      const chunks = [];
      while (true) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        chunks.push(chunk);
      }
      storedBytes = Buffer.concat(chunks.map(chunk => Buffer.from(chunk)));
    },
  },
};
const form = new FormData();
form.append('file', new Blob(['%PDF-stream-fixture'], { type: 'application/pdf' }), 'fixture.pdf');
form.append('fileId', 'fixture_upload_12345678');
const response = await admin.fetch(new Request('https://files.example/upload', {
  method: 'POST',
  headers: { 'X-Admin-Key': env.ADMIN_SECRET_KEY, 'X-Request-ID': 'fixture-request-12345678', 'Idempotency-Key': 'fixture_upload_12345678' },
  body: form,
}), env);

assert.equal(response.status, 200);
assert.equal(storedKey, 'fixture_upload_12345678.pdf');
assert.equal(storedBytes.toString(), '%PDF-stream-fixture');
assert.equal((await response.json()).success, true);
console.log('File admin upload stream fixture passed');
