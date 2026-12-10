import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'vite';
import renderPage, { PAGES } from '../lib/renderx-pages.js';
import renderSitemap from '../api/sitemap.js';
import { renderBlogOg } from '../lib/blog-og-image.js';
import { normalizeOgTitle } from '../lib/blog-og-layout.js';
import { coverId } from './render-queue.js';
import { blogOrigin, currentAffairsOrigin, fetchPublicFixture } from './seo-fixtures.js';
import { responseAdapter } from './http.js';
import { noIndex, securityHeaders, spaRewrites, stagingConnectSrc } from './routes.js';

// Never include the existing upload key even if it is present in a local Vite env file.
process.env.VITE_CLOUDFLARE_ADMIN_KEY = '';
process.env.VITE_NOTIFICATION_ADMIN_KEY = '';
process.env.VITE_FILE_ADMIN_GATEWAY = '/api/file-admin';
await build();

await mkdir('dist/render-assets', { recursive: true });
for (const name of ['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf']) {
  await copyFile(`node_modules/pdfjs-dist/standard_fonts/${name}`, `dist/render-assets/${name}`);
}
await copyFile('src/assets/logo.png', 'dist/render-assets/logo.png');
await copyFile('lib/blog-og-layout.js', 'dist/render-assets/blog-og-layout.js');
await copyFile('node_modules/dompurify/dist/purify.min.js', 'dist/render-assets/purify.min.js');
await mkdir('dist/render-assets/pdf', { recursive: true });
for (const name of ['pdf.mjs', 'pdf.worker.mjs']) {
  await copyFile(`node_modules/pdfjs-dist/build/${name}`, `dist/render-assets/pdf/${name}`);
}
for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
  await cp(`node_modules/pdfjs-dist/${folder}`, `dist/render-assets/pdf/${folder}`, { recursive: true });
}
await writeFile('dist/render-assets/pdf/renderer.html', '<!doctype html><meta charset="utf-8"><title>PDF renderer</title>');
await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: 'dist/render-assets/instagram',
    emptyOutDir: false,
    lib: { entry: 'cloudflare/instagram-render-page.js', name: 'OnlibryCarousel', formats: ['iife'], fileName: () => 'render.js' },
  },
});

const template = await readFile('dist/renderx-template.html', 'utf8');
for (const path of Object.keys(PAGES)) {
  const { res, response } = responseAdapter(new Request('https://onlibry.in' + path));
  await renderPage({ method: 'GET', query: { path }, loadRenderTemplate: () => template }, res);
  if (response()?.status !== 200) throw new Error('RenderX static build failed for ' + path);
  const file = path === '/' ? 'dist/index.html' : `dist${path}/index.html`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, await response().text());
}

const rewrites = Object.keys(PAGES).filter(path => path !== '/').map(path => `${path} ${path}/index.html 200`);
rewrites.push('/ /index.html 200', '/info/habibul /habibul.html 200');
rewrites.push(...spaRewrites.map(path => `${path} /renderx-template.html 200`));
await writeFile('dist/_redirects', rewrites.join('\n') + '\n');

for (const section of [undefined, 'pages']) {
  const path = section ? '/sitemap-pages.xml' : '/sitemap.xml';
  const { res, response } = responseAdapter(new Request('https://onlibry.in' + path));
  await renderSitemap({ method: 'GET', query: { section } }, res);
  if (response()?.status !== 200) throw new Error('Static sitemap build failed for ' + path);
  await writeFile('dist' + path, await response().text());
}

const headerLine = entries => Object.entries(entries).map(([key, value]) => `  ${key}: ${value}`).join('\n');
const stageHeader = '  X-Robots-Tag: noindex, nofollow, noarchive';
const staging = process.env.ONLIBRY_BUILD_TARGET !== 'production';
if (staging) {
  const [posts, articles] = await Promise.all([
    fetchPublicFixture(blogOrigin + '/api/sitemap').then(response => response.json()),
    fetchPublicFixture(currentAffairsOrigin + '/public').then(response => response.json()),
  ]);
  await mkdir('dist/render-assets/covers', { recursive: true });
  for (const [category, rows] of [['blog', posts.posts], ['currentaffairs', articles]]) {
    for (const row of rows) {
      const title = normalizeOgTitle(row.title);
      if (!title) continue;
      const { res, response } = responseAdapter(new Request('https://onlibry.in/api/render'));
      await renderBlogOg({ query: { title, category } }, res);
      if (response()?.status !== 200) throw Error('Static cover build failed');
      const id = await coverId(title, category);
      await writeFile(`dist/render-assets/covers/${id}.png`, new Uint8Array(await response().arrayBuffer()));
    }
  }
}
const headers = ['/*\n' + headerLine(securityHeaders)];
if (staging) {
  headers[0] += '\n' + stageHeader;
  headers[0] += '\n  Content-Security-Policy: connect-src ' + stagingConnectSrc;
  await writeFile('dist/robots.txt', 'User-agent: *\nDisallow: /\n');
} else {
  headers.push(...noIndex.map(path => `${path}\n  X-Robots-Tag: noindex, nofollow`));
}
await writeFile('dist/_headers', headers.join('\n\n') + '\n');
