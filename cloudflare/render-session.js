import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from 'cloudflare:workers';
import puppeteer from '@cloudflare/puppeteer';
import { createRenderQueue, RenderCapacityError } from './render-queue.js';

const session = new AsyncLocalStorage();

export async function withRenderSession(operation, options = {}) {
  if (session.getStore()) return operation();
  const state = { ...options, tail: Promise.resolve() };
  try {
    return await session.run(state, operation);
  } finally {
    let confirmedClosed = !state.browser;
    if (state.browser) {
      confirmedClosed = await state.browser.then(async browser => {
        await browser.close();
        return true;
      }, error => error?.status === 429).catch(() => false);
    }
    if (state.lease) await state.queue.release(state.lease, confirmedClosed).catch(() => {});
  }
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
      const maxRunMs = state.maxRunMs ?? 45_000;
      const deadline = (state.lease?.started ?? Date.now()) + maxRunMs;
      if (deadline <= Date.now()) throw new RenderCapacityError(Date.now() + 21_000);
      let timeout;
      try {
        const work = async () => {
          state.browser ||= puppeteer.launch(env.RENDER_BROWSER);
          return operation(await state.browser);
        };
        const cutoff = new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new RenderCapacityError(Date.now() + 21_000)), Math.max(1, deadline - Date.now()));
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
