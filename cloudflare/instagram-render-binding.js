import { env } from 'cloudflare:workers';
import { templateImageUrl } from '../lib/instagram-template.js';
import { renderInstagramInBrowser } from './instagram-render.js';
import { renderSessionValue, withRenderingBrowser } from './render-session.js';

async function loadAsset(name) {
  const response = await env.ASSETS.fetch(new URL('/render-assets/' + name, env.RENDER_ASSET_ORIGIN));
  if (!response.ok) throw Error('Carousel rendering asset unavailable');
  return response;
}

function imageData(url) {
  return renderSessionValue('instagram-image:'+url,()=>readImage(url));
}

async function readImage(url) {
  const source = url === 'onlibry-logo' ? await loadAsset('logo.png') : await fetchImage(url);
  const type = source.headers.get('Content-Type')?.split(';')[0];
  if (!source.ok || !/^image\/(?:png|jpeg|webp|gif)$/.test(type || '')) throw Error('Template image is unavailable');
  const chunks = [];
  let length = 0;
  for await (const chunk of source.body) {
    length += chunk.length;
    if (length > 5000000) throw Error('Template image exceeds 5 MB');
    chunks.push(chunk);
  }
  return `data:${type};base64,${Buffer.concat(chunks).toString('base64')}`;
}

function fetchImage(input) {
  const url = templateImageUrl(input);
  if (!url) throw Error('Image host is unsupported');
  return fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
}

async function rendererAssets() {
  const [regular, bold, script] = await Promise.all(['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'instagram/render.js'].map(loadAsset));
  const fonts = await Promise.all([regular, bold].map(async response => Buffer.from(await response.arrayBuffer()).toString('base64')));
  const bundle = await script.text();
  return {bundle,fonts};
}

async function run(method, input, loadImage = imageData) {
  const {bundle,fonts}=await renderSessionValue('instagram-renderer',rendererAssets);
  return withRenderingBrowser(browser => renderInstagramInBrowser(browser, bundle, fonts, loadImage, method, input));
}

export const templateLogo = 'onlibry-logo';
export const loadTemplateImage = imageData;

export async function renderNumberedSlide(recipe, number, total, image) {
  const load = async url => {
    const value = await image(url);
    return value === templateLogo ? imageData(templateLogo) : value;
  };
  return Buffer.from(await run('renderRecipe', { recipe, number, total }, load), 'base64');
}

export async function renderLegacyCurrentAffairs(article) {
  return (await run('renderLegacy', { article })).map(encoded => Buffer.from(encoded, 'base64'));
}

export async function renderSavedSlide(recipe, number, total) {
  return Buffer.from(await run('renderRecipe', { recipe, number, total }), 'base64');
}

export async function renderTemplate(pack, record, { onRecipe, pages = [], sections, richSections } = {}) {
  const result = await run('renderCarousel', { pack, record, options: { sections, richSections, pages: pages.map(page => Buffer.from(page).toString('base64')) } });
  for (const recipe of result.recipes) onRecipe?.(recipe);
  return result.images.map(image => Buffer.from(image, 'base64'));
}
