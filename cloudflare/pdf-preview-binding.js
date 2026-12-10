import { env } from 'cloudflare:workers';
import puppeteer from '@cloudflare/puppeteer';
import { renderBrowserPreview, renderBrowserSample } from './pdf-renderer.js';

async function render(operation, ...args) {
  const browser = await puppeteer.launch(env.RENDER_BROWSER);
  try {
    return await operation(browser, env.RENDER_ASSET_ORIGIN, ...args);
  } finally {
    await browser.close();
  }
}

export function renderPreviewImage(source, number) {
  return render(renderBrowserPreview, source, number);
}

export function renderCompactSample(source, maxBytes, block) {
  return render(renderBrowserSample, source, maxBytes, block);
}
