import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from 'cloudflare:workers';
import puppeteer from '@cloudflare/puppeteer';

const session = new AsyncLocalStorage();

export async function withRenderSession(operation) {
  if (session.getStore()) return operation();
  const state = {};
  try {
    return await session.run(state, operation);
  } finally {
    if (state.browser) await state.browser.then(browser => browser.close()).catch(() => {});
  }
}

export async function withRenderingBrowser(operation) {
  return withRenderSession(async () => {
    const state = session.getStore();
    state.browser ||= puppeteer.launch(env.RENDER_BROWSER);
    return operation(await state.browser);
  });
}
