// Same-account upstream routing fixtures.
//
// Every `*.workers.dev` backend host that the shared `lib/*` and `api/*`
// handlers address must have a service binding in `wrangler.jsonc`, otherwise
// the call fails with Cloudflare error 1042 after cutover.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { upstreamBindings, selfHost } from './upstreams.js';

const root = path.resolve(import.meta.dirname, '..');

// wrangler.jsonc is JSONC; strip `//` comments that sit outside string literals.
function readJsonc(file) {
  const text = fs.readFileSync(file, 'utf8');
  let out = '';
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      out += char;
      if (char === '\\') { out += text[++index]; continue; }
      if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = true; out += char; continue; }
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
      out += '\n';
      continue;
    }
    out += char;
  }
  return JSON.parse(out);
}

const config = readJsonc(path.join(root, 'wrangler.jsonc'));
const services = new Map((config.services || []).map(entry => [entry.binding, entry.service]));

// 1. Every mapped binding exists in wrangler.jsonc and points at a Worker.
const expected = {
  BLOG_SERVICE: 'onlibry-blog-api',
  CATALOG_SERVICE: 'onlibry-main-api',
  SUBSCRIPTION_SERVICE: 'onlibry-subscriptionx',
  EXAM_SERVICE: 'examenginex',
  FILE_SERVICE: 'onlibry',
  SCHEDULER_SERVICE: 'onlibry-schedulerx',
};
assert.deepEqual(Object.fromEntries(Object.entries(upstreamBindings).map(([host, binding]) => [binding, services.get(binding)])), expected);

// 2. Every workers.dev host referenced by the shared handlers is covered.
const referenced = new Set();
for (const dir of ['lib', 'api']) {
  for (const file of fs.readdirSync(path.join(root, dir))) {
    if (!file.endsWith('.js')) continue;
    const text = fs.readFileSync(path.join(root, dir, file), 'utf8');
    for (const match of text.matchAll(/https:\/\/([a-z0-9.-]+\.workers\.dev)/g)) referenced.add(match[1]);
  }
}
const missing = [...referenced].filter(host => host !== selfHost && !upstreamBindings[host]);
assert.deepEqual(missing, [], 'unmapped workers.dev hosts: ' + missing.join(', '));

// 3. The frontend never proxies to itself.
assert.equal(Object.hasOwn(upstreamBindings, selfHost), false);

// 4. The proxy only intercepts mapped hosts, and only when a binding exists.
const { withUpstreams } = await import('./upstreams.js');
const calls = [];
const fakeBinding = { fetch: request => { calls.push(new URL(request.url).pathname); return new Response('binding'); } };
const result = await withUpstreams({ BLOG_SERVICE: fakeBinding }, async () => {
  const blog = await fetch('https://onlibry-blog-api.mdhabibul12212141.workers.dev/recruit/public');
  const extern = await fetch('https://example.com/ok');
  const own = await fetch('https://' + selfHost + '/api/exam-updates');
  return { blog: await blog.text(), extern: extern.status, own: own.status };
});
assert.equal(result.blog, 'binding');
assert.deepEqual(calls, ['/recruit/public']);
assert.notEqual(result.extern, 200, 'external fetch must not be answered by a binding');

console.log('Upstream fixtures passed: ' + referenced.size + ' workers.dev hosts mapped to ' + services.size + ' service bindings');
