import assert from 'node:assert/strict';
import { executeMaster } from '../schedulerx/mastercron.js';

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
  assert.equal(calls.length, 7);
  assert.equal(ticks, 2);
  assert.equal(new Set(calls.filter(path => !path.includes('instagram-scheduler'))).size, 5);
  assert.deepEqual(calls.filter(path => path.includes('kind=')).sort(), [
    '/api/instagram-autodetect?action=tick&kind=blog',
    '/api/instagram-autodetect?action=tick&kind=currentaffairs',
    '/api/instagram-autodetect?action=tick&kind=exam',
  ]);
} finally {
  globalThis.fetch = originalFetch;
  console.log = originalLog;
  console.error = originalError;
}
console.log('Scheduler fixture passed secret forwarding, preview rejection, unique dispatches and early idle exit');
