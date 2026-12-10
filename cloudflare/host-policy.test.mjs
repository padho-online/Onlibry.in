import assert from 'node:assert/strict';
import { isNoIndexPath, isStagingHost, previewRobots, withHostHeaders } from './host-policy.js';

assert.equal(isStagingHost('onlibry.in'), false);
assert.equal(isStagingHost('www.onlibry.in'), false);
assert.equal(isStagingHost('onlibry-web.mdhabibul12212141.workers.dev'), true);
assert.equal(isNoIndexPath('/admin'), true);
assert.equal(isNoIndexPath('/admin/examenginex'), true);
assert.equal(isNoIndexPath('/login'), true);
assert.equal(isNoIndexPath('/files'), false);
assert.match(previewRobots, /Disallow: \/\n/);

const publicPage = withHostHeaders(new Response('public'), 'onlibry.in', '/');
assert.equal(publicPage.headers.get('x-robots-tag'), null);
assert.equal(publicPage.headers.get('x-content-type-options'), 'nosniff');
const privateAdmin = withHostHeaders(new Response('admin'), 'www.onlibry.in', '/admin/examenginex');
assert.equal(privateAdmin.headers.get('x-robots-tag'), 'noindex, nofollow');
const preview = withHostHeaders(new Response('preview'), 'onlibry-web.mdhabibul12212141.workers.dev', '/');
assert.equal(preview.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
assert.match(preview.headers.get('content-security-policy'), /identitytoolkit\.googleapis\.com/);

console.log('Cloudflare production and workers.dev host policies passed');
