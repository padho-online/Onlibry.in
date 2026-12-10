import { env } from 'cloudflare:workers';
import { renderBrowserNoticePages } from './pdf-renderer.js';
import { withRenderingBrowser } from './render-session.js';

export function renderNoticePages(source, offset, limit) {
  return withRenderingBrowser(browser => renderBrowserNoticePages(browser, env.RENDER_ASSET_ORIGIN, source, offset, limit));
}
