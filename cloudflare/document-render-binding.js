import { env } from 'cloudflare:workers';
import { printWordHtml } from '../lib/word-html-print.js';
import { imageToBrowserPng } from './document-render.js';
import { withRenderingBrowser } from './render-session.js';

export function imageToPng(bytes, kind) {
  return withRenderingBrowser(browser => imageToBrowserPng(browser, bytes, kind));
}

export async function printWord(html) {
  const script = await env.ASSETS.fetch(new URL('/render-assets/purify.min.js', env.RENDER_ASSET_ORIGIN));
  if (!script.ok) throw Error('Document sanitizer is unavailable');
  const source = await script.text();
  return withRenderingBrowser(browser => printWordHtml(browser, html, source));
}
