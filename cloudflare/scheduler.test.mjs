import assert from 'node:assert/strict';
import { executeMaster } from '../schedulerx/mastercron.js';
import { deploymentEnvironment } from '../lib/deployment-environment.js';

assert.equal(deploymentEnvironment({ ONLIBRY_DEPLOYMENT_ENV: 'preview', VERCEL_ENV: 'production' }), 'preview');
assert.equal(deploymentEnvironment({ ONLIBRY_DEPLOYMENT_ENV: 'production' }), 'production');
assert.equal(deploymentEnvironment({ VERCEL_ENV: 'production' }), 'production');

const calls = [];
const secret = 'scheduler-fixture-secret';
const event = { cron: '*/2 * * * *', scheduledTime: Date.UTC(2026, 11, 10, 6) };
const env = { SCHEDULERX_URL: 'https://onlibry.in', SCHEDULERX_SECRET: secret };
const originalFetch = globalThis.fetch;
const originalLog = console.log;
const originalError = console.error;
let ticks = 0;
try {
  console.log = () => {};
  console.error = () => {};
  globalThis.fetch = async (input, options) => {
    assert.equal(options.method, 'POST');
    if (input === 'https://onlibry-web.mdhabibul12212141.workers.dev/api/render-queue') {
      assert.equal(options.headers['X-Render-Queue-Secret'], 'fixture-render-queue-secret-32-characters');
      assert.equal(options.redirect, 'error');
      calls.push('/api/render-queue');
      return Response.json({ deferred: true }, { status: 202 });
    }
    assert.equal(options.headers['x-scheduler-secret'], secret);
    assert.equal(options.redirect, 'manual');
    const url = new URL(input);
    assert.equal(url.origin, 'https://onlibry.in');
    calls.push(url.pathname + url.search);
    const isTick = url.pathname === '/api/instagram-scheduler';
    return Response.json({ data: isTick ? { idle: ++ticks === 2 } : {} });
  };
  await assert.rejects(executeMaster(event, { ...env, SCHEDULERX_URL: 'https://onlibry-preview.example' }), /Invalid production/);
  assert.equal(calls.length, 0);
  await executeMaster(event, env);
  assert.equal(calls.length, 13);
  assert.equal(ticks, 2);
  assert.equal(new Set(calls.filter(path => !path.includes('instagram-scheduler'))).size, 11);
  assert.deepEqual(calls.filter(path=>/action=(compose|approval|transfer)-tick/.test(path)),[
    '/api/instagram-autorender?action=compose-tick',
    '/api/instagram-autorender?action=approval-tick',
    '/api/instagram-autorender?action=transfer-tick',
  ]);
  assert.deepEqual(calls.filter(path => path.includes('kind=')).sort(), [
    '/api/instagram-autodetect?action=tick&kind=blog',
    '/api/instagram-autodetect?action=tick&kind=currentaffairs',
    '/api/instagram-autodetect?action=tick&kind=exam',
  ]);
  ticks = 0;
  calls.length = 0;
  await executeMaster(event, { ...env, RENDER_QUEUE_URL: 'https://onlibry-web.mdhabibul12212141.workers.dev/api/render-queue',
    RENDER_QUEUE_SECRET: 'fixture-render-queue-secret-32-characters' });
  assert.equal(calls.filter(path => path === '/api/render-queue').length, 1);
  assert.equal(calls.length, 14);
} finally {
  globalThis.fetch = originalFetch;
  console.log = originalLog;
  console.error = originalError;
}
console.log('Scheduler fixture passed secret forwarding, preview rejection, unique dispatches and early idle exit');
