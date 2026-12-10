import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build, loadEnv } from 'vite';
import renderPage, { PAGES } from '../lib/renderx-pages.js';
import renderSitemap from '../api/sitemap.js';
import { renderBlogOg } from '../lib/blog-og-image.js';
import { normalizeOgTitle } from '../lib/blog-og-layout.js';
import { coverId } from './render-queue.js';
import { publicOrigins } from './public-origins.js';
import { isRecruitmentBlog } from '../src/blogger/utils/blogPresentation.js';
import { responseAdapter } from './http.js';
import { noIndex, securityHeaders, spaRewrites, stagingConnectSrc } from './routes.js';

// Deploying the default build target to the production custom domain would
// ship preview robots/CSP headers. Require an explicit production build mode.
const productionBuild = process.argv.includes('--production');
if (productionBuild) {
  process.env.ONLIBRY_BUILD_TARGET = 'production';
  const clientEnv = loadEnv('production', process.cwd(), 'VITE_');
  for (const key of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID']) {
    if (!clientEnv[key]?.trim()) throw new Error(`Production client configuration is missing ${key}`);
  }
}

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
const origins = publicOrigins(process.env);
await mkdir('dist/render-assets/covers', { recursive: true });

async function writeCover(title, category, name) {
  const normalized = normalizeOgTitle(title);
  if (!normalized) return false;
  const { res, response } = responseAdapter(new Request('https://onlibry.in/api/render'));
  await renderBlogOg({ query: { title: normalized, category } }, res);
  if (response()?.status !== 200) throw Error('Static cover build failed');
  const id = name || await coverId(normalized, category);
  await writeFile(`dist/render-assets/covers/${id}.png`, new Uint8Array(await response().arrayBuffer()));
  return true;
}

// A generic cover lets a card render immediately while its tailored cover is
// still being generated, instead of showing a broken image.
await writeCover('Onlibry', 'blog', 'fallback-blog');
await writeCover('Onlibry Recruitment Update', 'recruitment', 'fallback-recruitment');
await writeCover('Onlibry Current Affairs', 'currentaffairs', 'fallback-currentaffairs');

if (origins.fixtures) {
  // Synthetic set for tests and isolated previews.
  const [posts, articles] = await Promise.all([
    origins.fetchPublic(origins.blogOrigin + '/api/sitemap').then(response => response.json()),
    origins.fetchPublic(origins.currentAffairsOrigin + '/public').then(response => response.json()),
  ]);
  for (const [category, rows] of [['blog', posts.posts], ['currentaffairs', articles]]) {
    for (const row of rows) await writeCover(row.title, category);
  }
} else {
  // Real content: pre-render the covers the homepage and blog index ask for, so
  // the first visitor does not pay Browser Run latency for every card.
  try {
    const [posts, articles] = await Promise.all([
      origins.fetchPublic(origins.blogOrigin + '/api/posts?limit=100&page=1').then(response => response.json()),
      origins.fetchPublic(origins.currentAffairsOrigin + '/public?view=listing').then(response => response.json()),
    ]);
    let written = 0;
    for (const post of posts?.posts || []) {
      const title = Array.from(String(post.title || post.meta?.title || '').trim()).slice(0, 300).join('');
      const category = isRecruitmentBlog(post) ? 'recruitment' : 'blog';
      if (await writeCover(title, category)) written++;
    }
    for (const article of Array.isArray(articles) ? articles.slice(0, 40) : []) {
      // Articles with a published image use it directly and need no cover.
      let images = article.images;
      if (typeof images === 'string') {
        try { images = JSON.parse(images); } catch { images = []; }
      }
      if (Array.isArray(images) && images.length) continue;
      const title = Array.from(String(article.title || '').trim()).slice(0, 300).join('');
      if (await writeCover(title, 'currentaffairs')) written++;
    }
    console.log(`Pre-rendered ${written} social covers`);
  } catch (error) {
    console.warn('Cover pre-render skipped:', error.message);
  }
}
const headers = ['/*\n' + headerLine(securityHeaders)];
if (staging) {
  headers[0] += '\n' + stageHeader;
  headers[0] += '\n  Content-Security-Policy: connect-src ' + stagingConnectSrc;
  await writeFile('dist/robots.txt', 'User-agent: *\nDisallow: /\n');
} else {
  headers.push(...noIndex.map(path => `${path}\n  X-Robots-Tag: noindex, nofollow`));
  headers.push(`https://:worker.:account.workers.dev/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Content-Security-Policy: connect-src ${stagingConnectSrc}`);
}
await writeFile('dist/_headers', headers.join('\n\n') + '\n');
