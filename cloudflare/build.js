import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'vite';
import renderPage, { PAGES } from '../lib/renderx-pages.js';
import renderSitemap from '../api/sitemap.js';
import { responseAdapter } from './http.js';
import { noIndex, securityHeaders, spaRewrites } from './routes.js';

// Never include the existing upload key even if it is present in a local Vite env file.
process.env.VITE_CLOUDFLARE_ADMIN_KEY = '';
process.env.VITE_NOTIFICATION_ADMIN_KEY = '';
process.env.VITE_FILE_ADMIN_GATEWAY = '/api/file-admin';
await build();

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
const headers = ['/*\n' + headerLine(securityHeaders)];
if (staging) {
  headers[0] += '\n' + stageHeader;
  headers[0] += "\n  Content-Security-Policy: connect-src 'self'";
  await writeFile('dist/robots.txt', 'User-agent: *\nDisallow: /\n');
} else {
  headers.push(...noIndex.map(path => `${path}\n  X-Robots-Tag: noindex, nofollow`));
}
await writeFile('dist/_headers', headers.join('\n\n') + '\n');
