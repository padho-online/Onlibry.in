import { normalizeOgTitle } from '../lib/blog-og-layout.js';

const assets = ['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'logo.png', 'blog-og-layout.js'];
let assetData;

async function readAssets(binding, origin) {
  if (assetData) return assetData;
  const data = await Promise.all(assets.map(async name => {
    const response = await binding.fetch(new URL('/render-assets/' + name, origin));
    if (!response.ok) throw Error('Renderer asset is unavailable');
    return name.endsWith('.js') ? response.text() : Buffer.from(await response.arrayBuffer()).toString('base64');
  }));
  assetData = data;
  return data;
}

export async function drawOgInBrowser(browser, title, category, [regular, bold, logo, layout]) {
  const page = await browser.newPage();
  try {
    await page.setOfflineMode(true);
    await page.addScriptTag({ content: layout.replace(/^export /gm, '') + '\nwindow.paintBlogOg = paintBlogOg;' });
    return await page.evaluate(async ({ title, category, regular, bold, logo }) => {
      const fonts = [[regular, '400'], [bold, '700']].map(([data, weight]) => new FontFace('OnlibryOG', `url(data:font/ttf;base64,${data})`, { weight }));
      for (const font of await Promise.all(fonts.map(font => font.load()))) document.fonts.add(font);
      const mark = new Image();
      mark.src = 'data:image/png;base64,' + logo;
      await mark.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 630;
      window.paintBlogOg(canvas.getContext('2d'), mark, title, category);
      return canvas.toDataURL('image/png').split(',')[1];
    }, { title, category, regular, bold, logo });
  } finally {
    await page.close();
  }
}

export async function renderCoverPng(browser, env, { title, category }) {
  const data = await readAssets(env.ASSETS, env.RENDER_ASSET_ORIGIN);
  return Buffer.from(await drawOgInBrowser(browser, title, category, data), 'base64');
}

export async function renderStagedOg(request, env, context, query, res, queueCoverImage) {
  const title = normalizeOgTitle(query.title);
  if (!['GET', 'HEAD'].includes(request.method)) return res.status(405).send('Method not allowed');
  if (!title) return res.status(400).send('Invalid title');
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
  if (request.method === 'HEAD') return res.send();

  const category = ['currentaffairs', 'recruitment'].includes(query.category) ? query.category : 'blog';
  const url = new URL(request.url);
  url.search = new URLSearchParams({ og: '1', title, category });
  const cacheKey = new Request(url.href);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;

  try {
    const response = res.send(await queueCoverImage(env, context, title, category));
    context.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  } catch (error) {
    // Never break the card: serve a generic cover while the tailored one is
    // generated, so a visitor sees artwork instead of a broken image.
    const fallback = await env.ASSETS.fetch(
      new URL('/render-assets/covers/fallback-' + category + '.png', env.RENDER_ASSET_ORIGIN),
    ).catch(() => null);
    if (fallback?.ok) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=300');
      if (error?.status === 429) res.setHeader('Retry-After', '60');
      return res.send(new Uint8Array(await fallback.arrayBuffer()));
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (error?.status === 429) res.setHeader('Retry-After', String(Math.max(2, Math.ceil(((error.retryAt || Date.now() + 20_000) - Date.now()) / 1000))));
    return res.status(503).send('Image rendering temporarily unavailable');
  }
}
