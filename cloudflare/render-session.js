import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from 'cloudflare:workers';
import puppeteer from '@cloudflare/puppeteer';
import { createRenderQueue, RenderCapacityError, RenderTimeoutError } from './render-queue.js';

const session = new AsyncLocalStorage();
const closeTimeoutMs = 10_000;

async function closeBrowser(state) {
  if (!state.browser) return true;
  const browser = state.browser;
  state.browser = null;
  try {
    return await Promise.race([
      browser.then(async instance => {
        await instance.close();
        return true;
      }, error => error?.status === 429).catch(() => false),
      new Promise(resolve => setTimeout(() => resolve(false), closeTimeoutMs)),
    ]);
  } catch {
    return false;
  }
}

async function finishBrowser(state) {
  const confirmedClosed = await closeBrowser(state);
  if (state.lease) {
    const lease = state.lease;
    state.lease = null;
    await state.queue?.release(lease, confirmedClosed).catch(() => {});
  }
  return confirmedClosed;
}

export async function withRenderSession(operation, options = {}) {
  if (session.getStore()) return operation();
  const state = { ...options, tail: Promise.resolve() };
  try {
    return await session.run(state, operation);
  } finally {
    await finishBrowser(state);
  }
}

// Close the browser and release its capacity before slow non-browser work
// (Cloudinary uploads) so the daily browser budget is not spent waiting.
export async function releaseRenderBrowser() {
  const state = session.getStore();
  if (!state) return;
  await state.tail.catch(() => {});
  await finishBrowser(state);
}

export function renderSessionValue(key, load) {
  const state = session.getStore();
  if (!state) return load();
  state.values ??= new Map();
  if (!state.values.has(key)) state.values.set(key, Promise.resolve().then(load));
  return state.values.get(key);
}

export async function withRenderingBrowser(operation) {
  return withRenderSession(async () => {
    const state = session.getStore();
    const result = state.tail.then(async () => {
      if (!state.queue && env.RENDER_JOBS) state.queue = createRenderQueue(env.RENDER_JOBS);
      if (state.queue && !state.lease) state.lease = await state.queue.reserve();
      // An exam notice renders PDF pages and template slides in the same
      // session, so allow enough time for both within the 120 s lease.
      const maxRunMs = state.maxRunMs ?? 90_000;
      const started = state.lease?.started ?? Date.now();
      const deadline = Math.min(state.lease?.until ?? Infinity, started + maxRunMs);
      if (deadline <= Date.now()) throw new RenderTimeoutError(Date.now() + 21_000);
      let timeout;
      try {
        const work = async () => {
          // Browser Run pauses after 60 s without a CDP command; a large PDF page
          // render can exceed that, so keep the session alive for the 90 s cap.
          state.browser ||= puppeteer.launch(env.RENDER_BROWSER, { keep_alive: 120_000 });
          return operation(await state.browser);
        };
        const cutoff = new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new RenderTimeoutError(Date.now() + 21_000)), Math.max(1, deadline - Date.now()));
        });
        return await Promise.race([work(), cutoff]);
      } finally {
        clearTimeout(timeout);
      }
    });
    state.tail = result.catch(() => {});
    return result;
  });
}
