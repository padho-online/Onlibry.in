import { env } from 'cloudflare:workers';
import { renderBrowserPreview, renderBrowserSample } from './pdf-renderer.js';
import { withRenderingBrowser } from './render-session.js';

async function render(operation, ...args) {
  return withRenderingBrowser(browser => operation(browser, env.RENDER_ASSET_ORIGIN, ...args));
}

export function renderPreviewImage(source, number) {
  return render(renderBrowserPreview, source, number);
}

export function renderCompactSample(source, maxBytes, block) {
  return render(renderBrowserSample, source, maxBytes, block);
}
