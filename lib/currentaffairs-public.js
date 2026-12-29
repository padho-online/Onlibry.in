import { categoryFromPath, categoryOf, ALL_CATEGORIES } from './currentaffairs-categories.js';
import { readFile } from 'node:fs/promises';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BASE = 'https://onlibry.in/current-affairs';
const ORIGIN = 'https://onlibry.in';
const PAGE_SIZE = 24;
const LISTING_PATHS = new Set(['', 'articles', 'daily', 'weekly', 'monthly', 'schemes', 'reports']);

const SAFE_TAGS = new Set(['p','br','h1','h2','h3','h4','h5','h6','ul','ol','li','strong','b','em','i','u','blockquote','code','pre','table','thead','tbody','tfoot','tr','th','td','a','img','hr','span','div','sup','sub','figure','figcaption']);
const DROP_CONTENT = new Set(['script','style','iframe','object','embed','svg','math','template','noscript','textarea','select','form']);
const SAFE_ATTRS = {
  a: new Set(['href','title']),
  img: new Set(['src','alt','title','width','height','loading']),
  td: new Set(['colspan','rowspan']),
  th: new Set(['colspan','rowspan','scope'])
};

function safeUrl(value, { image = false } = {}) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  if (raw.startsWith('#')) return image ? null : raw;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
    if (!image && url.protocol === 'mailto:') return url.href;
  } catch { /* invalid URL */ }
  return null;
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    if (name.startsWith('on') || name === 'style' || name === 'srcset' || name === 'formaction' || name === 'xlink:href') continue;
    attrs[name] = value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }
  return attrs;
}

// Conservative allowlist renderer for article HTML. Scripts, event handlers,
// unsafe protocols and embedded content never survive to the SSR response.
export function sanitizeArticleHtml(input) {
  const source = String(input || '').replace(/<!--[\s\S]*?-->/g, '');
  let out = '';
  let i = 0;
  const dropStack = [];
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt < 0) {
      if (!dropStack.length) out += source.slice(i).replace(/&(?!#?\w+;)/g, '&amp;');
      break;
    }
    if (lt > i && !dropStack.length) out += source.slice(i, lt).replace(/&(?!#?\w+;)/g, '&amp;');
    const gt = source.indexOf('>', lt + 1);
    if (gt < 0) {
      if (!dropStack.length) out += esc(source.slice(lt));
      break;
    }
    const token = source.slice(lt + 1, gt).trim();
    const closing = token.startsWith('/');
    const nameMatch = (closing ? token.slice(1) : token).match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    const tag = nameMatch ? nameMatch[1].toLowerCase() : '';
    const selfClosing = /\/\s*$/.test(token) || ['br','hr','img'].includes(tag);
    i = gt + 1;
    if (!tag) { if (!dropStack.length) out += esc(source.slice(lt, gt + 1)); continue; }
    if (DROP_CONTENT.has(tag)) {
      if (!closing) { if (!selfClosing) dropStack.push(tag); }
      else if (dropStack.length && dropStack.at(-1) === tag) dropStack.pop();
      continue;
    }
    if (dropStack.length) continue;
    if (!SAFE_TAGS.has(tag)) continue;
    if (closing) { out += '</' + tag + '>'; continue; }
    const attrText = token.slice(tag.length).replace(/\/\s*$/, '');
    const attrs = parseAttrs(attrText);
    const kept = [];
    for (const [key, value] of Object.entries(attrs)) {
      if (!SAFE_ATTRS[tag]?.has(key)) continue;
      if (key === 'href' || key === 'src') {
        const checked = safeUrl(value, { image: key === 'src' });
        if (!checked) continue;
        kept.push(key + '="' + esc(checked) + '"');
      } else if (['colspan','rowspan','width','height'].includes(key)) {
        if (!/^\d{1,4}$/.test(value)) continue;
        kept.push(key + '="' + value + '"');
      } else {
        kept.push(key + '="' + esc(String(value).slice(0, 300)) + '"');
      }
    }
    if (tag === 'img') {
      if (!kept.some(a => a.startsWith('src='))) continue;
      if (!kept.some(a => a.startsWith('loading='))) kept.push('loading="lazy"');
    }
    if (tag === 'a') kept.push('rel="noopener noreferrer"');
    out += '<' + tag + (kept.length ? ' ' + kept.join(' ') : '') + '>';
  }
  return out;
}

function inlineMarkdown(raw) {
  let text = esc(raw);
  const stash = [];
  const hold = html => { const key = '\u0000' + stash.length + '\u0000'; stash.push(html); return key; };
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, src) => {
    const url = safeUrl(src.replace(/&amp;/g, '&'), { image: true });
    return url ? hold('<img src="' + esc(url) + '" alt="' + esc(alt) + '" loading="lazy">') : esc(alt);
  });
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, label, href) => {
    const url = safeUrl(href.replace(/&amp;/g, '&'));
    return url ? hold('<a href="' + esc(url) + '" rel="noopener noreferrer">' + label + '</a>') : label;
  });
  text = text.replace(/`([^`]+)`/g, (_, code) => hold('<code>' + code + '</code>'));
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>');
  return text.replace(/\u0000(\d+)\u0000/g, (_, index) => stash[Number(index)] || '');
}

function markdownToHtml(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const html = [];
  let i = 0;
  const flushParagraph = buffer => {
    if (!buffer.length) return;
    html.push('<p>' + buffer.map(line => inlineMarkdown(line)).join(' ') + '</p>');
    buffer.length = 0;
  };
  const paragraph = [];
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) { flushParagraph(paragraph); i++; continue; }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) {
      flushParagraph(paragraph);
      const level = Math.min(6, Math.max(2, heading[1].length));
      html.push('<h' + level + '>' + inlineMarkdown(heading[2]) + '</h' + level + '>');
      i++; continue;
    }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { flushParagraph(paragraph); html.push('<hr>'); i++; continue; }
    if (/^\s*```/.test(line)) {
      flushParagraph(paragraph);
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      html.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushParagraph(paragraph);
      const splitRow = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(splitRow(lines[i++]));
      html.push('<div class="overflow-x-auto my-5"><table><thead><tr>' + head.map(c => '<th>' + inlineMarkdown(c) + '</th>').join('') +
        '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(c => '<td>' + inlineMarkdown(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    if (bullet) {
      flushParagraph(paragraph);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*[-*+]\s+(.+)$/);
        if (!m) break;
        items.push('<li>' + inlineMarkdown(m[1]) + '</li>');
        i++;
      }
      html.push('<ul>' + items.join('') + '</ul>');
      continue;
    }
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (ordered) {
      flushParagraph(paragraph);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*\d+[.)]\s+(.+)$/);
        if (!m) break;
        items.push('<li>' + inlineMarkdown(m[1]) + '</li>');
        i++;
      }
      html.push('<ol>' + items.join('') + '</ol>');
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph(paragraph);
      const quotes = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) quotes.push(inlineMarkdown(lines[i++].replace(/^\s*>\s?/, '')));
      html.push('<blockquote>' + quotes.join('<br>') + '</blockquote>');
      continue;
    }
    paragraph.push(line.trim());
    i++;
  }
  flushParagraph(paragraph);
  return html.join('\n');
}

function isHtmlBody(value) {
  return /<(?:p|h[1-6]|div|ul|ol|li|table|blockquote|pre|img|br|hr|strong|em)\b[^>]*>/i.test(String(value || ''));
}

export function renderArticleBody(body) {
  return isHtmlBody(body) ? sanitizeArticleHtml(body) : markdownToHtml(body);
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}

function publishedImage(article) {
  if (!article) return null;
  for (const source of parseJsonArray(article.images)) {
    try {
      const url = new URL(source);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        ['pib.gov.in', 'www.pib.gov.in', 'static.pib.gov.in'].includes(url.hostname)) return url.href;
    } catch { /* ignore */ }
  }
  return null;
}

function renderMcqs(mcqs) {
  const questions = parseJsonArray(mcqs).filter(q => q && typeof q.question === 'string' && Array.isArray(q.options));
  if (!questions.length) return '';
  return '<section class="cax-ssr-practice"><h2>Practice test</h2>' + questions.map((q, index) =>
    '<div class="cax-ssr-question"><h3>' + (index + 1) + '. ' + esc(q.question) + '</h3><ol type="A">' +
    q.options.map(option => '<li>' + esc(option) + '</li>').join('') + '</ol>' +
    (q.answer ? '<p>Answer: ' + esc(q.answer) + (q.explanation ? '. ' + esc(q.explanation) : '') + '</p>' : '') + '</div>').join('') + '</section>';
}

function renderSourceTables(tables) {
  const list = parseJsonArray(tables).filter(table => Array.isArray(table) && table.every(row => Array.isArray(row)));
  return list.map((table, index) => '<div class="overflow-x-auto my-5"><h2>Official source data ' + (index + 1) + '</h2><table><tbody>' +
    table.map((row, rowIndex) => '<tr>' + row.map(cell => rowIndex === 0 ? '<th>' + esc(cell) + '</th>' : '<td>' + esc(cell) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>').join('');
}

const metaTag = (key, attrs) => '<meta data-renderx data-cax-renderx data-cax-key="' + key + '" ' + attrs + '>';
const linkTag = (key, attrs) => '<link data-renderx data-cax-renderx data-cax-key="' + key + '" ' + attrs + '>';

function buildMetadata({ title, description, canonical, image, type, status, article }) {
  const t = esc(title);
  const d = esc(description);
  const c = esc(canonical);
  const published = article?.published ? String(article.published).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(article.published)) ? '' : 'Z') : '';
  const modified = article?.updated ? String(article.updated).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(article.updated)) ? '' : 'Z') : '';
  const schema = article ? {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.title,
    description: article.description,
    ...(image ? { image: [image] } : {}),
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    url: canonical,
    datePublished: published || undefined,
    dateModified: modified || published || undefined,
    articleSection: article.category || undefined,
    author: { '@type': 'Organization', name: 'Onlibry' },
    publisher: { '@type': 'Organization', name: 'Onlibry', url: ORIGIN }
  } : {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: title,
    description,
    url: canonical,
    isPartOf: { '@type': 'WebSite', name: 'Onlibry', url: ORIGIN + '/' }
  };
  return [
    '<title data-renderx data-cax-renderx data-cax-key="title">' + t + ' | Onlibry</title>',
    metaTag('description', 'name="description" content="' + d + '"'),
    linkTag('canonical', 'rel="canonical" href="' + c + '"'),
    metaTag('og:type', 'property="og:type" content="' + (article ? 'article' : 'website') + '"'),
    metaTag('og:site_name', 'property="og:site_name" content="Onlibry"'),
    metaTag('og:title', 'property="og:title" content="' + t + '"'),
    metaTag('og:description', 'property="og:description" content="' + d + '"'),
    metaTag('og:url', 'property="og:url" content="' + c + '"'),
    image ? metaTag('og:image', 'property="og:image" content="' + esc(image) + '"') : '',
    metaTag('twitter:card', 'name="twitter:card" content="' + (image ? 'summary_large_image' : 'summary') + '"'),
    metaTag('twitter:title', 'name="twitter:title" content="' + t + '"'),
    metaTag('twitter:description', 'name="twitter:description" content="' + d + '"'),
    image ? metaTag('twitter:image', 'name="twitter:image" content="' + esc(image) + '"') : '',
    published ? metaTag('article:published_time', 'property="article:published_time" content="' + esc(published) + '"') : '',
    modified ? metaTag('article:modified_time', 'property="article:modified_time" content="' + esc(modified) + '"') : '',
    status === 404 ? metaTag('robots', 'name="robots" content="noindex, follow"') : '',
    '<script data-renderx data-cax-renderx data-cax-key="ld+json" type="application/ld+json">' + JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>'
  ].filter(Boolean).join('');
}

function listingUrl(path, params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && !(key === 'page' && Number(value) <= 1)) search.set(key, String(value));
  }
  const query = search.toString();
  return '/current-affairs' + (path ? '/' + path : '') + (query ? '?' + query : '');
}

function renderListingPage({ payload, path, query, title, description, canonical }) {
  const items = Array.isArray(payload?.items) ? payload.items : Array.isArray(payload) ? payload : [];
  const page = Number(payload?.page || query.page || 1);
  const totalPages = Number(payload?.totalPages || Math.max(1, Math.ceil((payload?.total || items.length) / PAGE_SIZE)));
  const total = Number(payload?.total || items.length);
  const categories = Array.isArray(payload?.categories) && payload.categories.length ? payload.categories : ALL_CATEGORIES;
  const activeCategory = path.startsWith('category/') ? decodeURIComponent(path.slice('category/'.length)) : (query.category || '');
  const basePath = path.startsWith('category/') ? path : '';
  const keep = { q: query.q || query.search || '', sort: query.sort || '', dateFrom: query.dateFrom || '', dateTo: query.dateTo || '', date: query.date || '' };
  const card = item => {
    const image = publishedImage(item);
    return '<article class="cax-card"><a href="/current-affairs/article/' + encodeURIComponent(item.slug) + '">' +
      (image ? '<img src="' + esc(image) + '" alt="' + esc(item.title) + '" loading="lazy">' : '') +
      '</a><div class="cax-meta"><span>' + esc(categoryOf(item.category)) + '</span><time>' + esc(String(item.published || '').slice(0, 10)) + '</time></div>' +
      '<h2><a href="/current-affairs/article/' + encodeURIComponent(item.slug) + '">' + esc(item.title) + '</a></h2>' +
      '<p class="cax-description">' + esc(item.description || '') + '</p>' +
      '<a class="cax-read" href="/current-affairs/article/' + encodeURIComponent(item.slug) + '">Read article</a></article>';
  };
  const pagination = totalPages > 1 ? '<nav class="cax-pagination" aria-label="Article pages">' +
    (page > 1 ? '<a href="' + esc(listingUrl(basePath, { ...keep, page: page - 1 })) + '">Previous</a>' : '<button disabled>Previous</button>') +
    '<span>Page ' + page + ' of ' + totalPages + '</span>' +
    (page < totalPages ? '<a href="' + esc(listingUrl(basePath, { ...keep, page: page + 1 })) + '">Next</a>' : '<button disabled>Next</button>') +
    '</nav>' : '';
  const categoryLinks = '<a class="' + (!activeCategory && !basePath ? 'active' : '') + '" href="/current-affairs">All articles</a>' +
    categories.map(category => '<a class="' + (activeCategory === category ? 'active' : '') + '" href="/current-affairs/category/' + encodeURIComponent(category) + '">' + esc(category) + '</a>').join('');
  const categoryOptions = '<option value="">All articles</option>' + categories.map(category =>
    '<option value="' + esc(category) + '"' + (activeCategory === category ? ' selected' : '') + '>' + esc(category) + '</option>').join('');
  return '<div class="blog-shell min-w-0 cax-shell"><h1 class="text-3xl font-bold mb-2">' + esc(title) + '</h1><p class="mb-4">' + esc(description) + '</p>' +
    '<form method="get" action="' + esc('/current-affairs' + (basePath ? '/' + basePath : '')) + '"><input class="border rounded-lg p-3 w-full mb-4" name="q" value="' + esc(query.q || query.search || '') + '" placeholder="Search current affairs" aria-label="Search current affairs">' +
    (query.sort ? '<input type="hidden" name="sort" value="' + esc(query.sort) + '">' : '') + '</form>' +
    '<div class="cax-mobile-filter"><label for="cax-category">Category</label><select id="cax-category" onchange="if(this.value){window.location.href=this.value}else{window.location.href=\'/current-affairs\'}">' +
    categories.map(category => '<option value="' + esc('/current-affairs/category/' + encodeURIComponent(category)) + '"' + (activeCategory === category ? ' selected' : '') + '>' + esc(category) + '</option>').join('') + '</select></div>' +
    '<div class="cax-list-layout"><main class="cax-list-main"><p class="cax-count">' + total + ' articles</p>' +
    '<div class="cax-grid">' + items.map(card).join('') + '</div>' +
    (!items.length ? '<p>No matching published articles.</p>' : '') + pagination + '</main>' +
    '<aside class="cax-list-sidebar"><section class="cax-categories"><h2>Browse categories</h2><div class="cax-sidebar-scroll">' + categoryLinks + '</div></section>' +
    '<section class="cax-categories" id="cax-most-viewed"><h2>Most viewed</h2><div class="cax-sidebar-scroll" data-cax-most-viewed><p>Loading most viewed...</p></div></section></aside></div></div>';
}

function renderArticlePage(article) {
  const image = publishedImage(article);
  const sourceLink = article.source !== 'admin' ? '<p class="my-5"><a class="text-green-700 underline" href="https://www.pib.gov.in/PressReleasePage.aspx?PRID=' + encodeURIComponent(article.id) + '&amp;lang=1&amp;reg=1" target="_blank" rel="noopener noreferrer">Read official PIB release</a></p>' : '';
  return '<div class="blog-shell min-w-0 cax-shell"><div class="blog-layout blog-reading-layout cax-reading-layout"><article class="blog-reading">' +
    '<a class="text-green-700" href="/current-affairs">All current affairs</a>' +
    '<p class="text-sm text-green-700 mt-4">' + esc(categoryOf(article.category)) + ' - ' + esc(String(article.published || '').slice(0, 10)) + '</p>' +
    '<h1 class="text-3xl md:text-4xl font-bold leading-tight my-4">' + esc(article.title) + '</h1>' +
    '<p class="border-l-4 border-green-600 bg-green-50 p-4 text-gray-800 mb-6">' + esc(article.description) + '</p>' +
    (image ? '<figure class="m-0"><img src="' + esc(image) + '" alt="' + esc(article.title) + '" width="1200" height="630" loading="eager"></figure>' : '') +
    '<div id="onlibry-article-body" class="blog-content break-words">' + renderArticleBody(article.body) + '</div>' +
    renderSourceTables(article.source_tables) + sourceLink + renderMcqs(article.mcqs) +
    '</article></div></div>';
}

function initialDataScript(data) {
  return '<script id="cax-initial-data" type="application/json">' + JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + '</script>';
}

async function fetchJson(url, fetcher = fetch) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(10000) });
  let payload = null;
  try { payload = await response.json(); } catch { payload = null; }
  return { response, payload };
}

export default async function handler(req, res) {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).end();
    const rawPath = String(req.query.path || '').replace(/\/+$/, '');
    if (rawPath === 'pdf' || rawPath === 'quiz') return res.redirect(301, '/current-affairs');
    const originBase = req.currentAffairsOrigin || process.env.CAX_WORKER_URL;
    if (!originBase) throw Error('Current Affairs service is not configured');
    const endpoint = new URL('/public', originBase);
    const fetcher = req.fetchPublic || fetch;
    const json = req.query.format === 'json';
    const articlePath = rawPath.startsWith('article/');
    const rawSlug = json ? req.query.slug : articlePath ? rawPath.slice('article/'.length) : '';
    const slug = typeof rawSlug === 'string' ? rawSlug : '';
    const view = String(req.query.view || '');
    const pathCategoryRaw = rawPath.startsWith('category/') ? rawPath.slice('category/'.length) : '';
    let pathCategory = '';
    if (pathCategoryRaw) {
      try { pathCategory = decodeURIComponent(pathCategoryRaw); } catch { pathCategory = ''; }
    }
    const query = {
      page: req.query.page, q: req.query.q || req.query.search, sort: req.query.sort,
      category: pathCategory || req.query.category, date: req.query.date,
      dateFrom: req.query.dateFrom, dateTo: req.query.dateTo,
      range: req.query.range || (['daily', 'weekly', 'monthly'].includes(rawPath) ? rawPath : ''),
      filter: req.query.filter || (['schemes', 'reports'].includes(rawPath) ? rawPath : '')
    };

    if (json) {
      if (req.query.recent) {
        endpoint.searchParams.set('recent', String(req.query.recent));
      } else if (req.query.ids) {
        endpoint.searchParams.set('ids', String(req.query.ids));
        endpoint.searchParams.set('view', 'listing');
      } else if (slug) {
        endpoint.searchParams.set('slug', slug);
      } else if (view === 'cax-listing' || view === 'sitemap') {
        for (const [key, value] of new URLSearchParams(req.query || {})) {
          if (key !== 'engine' && key !== 'format' && key !== 'path') endpoint.searchParams.set(key, value);
        }
      } else if (view === 'listing' || !view) {
        endpoint.searchParams.set('view', 'listing');
        for (const key of ['search', 'q', 'category', 'date', 'dateFrom', 'dateTo', 'range', 'filter', 'sort', 'limit', 'offset']) {
          if (req.query[key] !== undefined) endpoint.searchParams.set(key, String(req.query[key]));
        }
      }
      const { response, payload } = await fetchJson(endpoint, fetcher);
      if (slug && (!response.ok || !payload)) {
        const data = Array.isArray(payload) ? payload.find(article => article.slug === slug) ?? null : null;
        res.setHeader('Cache-Control', 'no-store');
        return res.status(data ? 200 : 404).json(data);
      }
      if (!response.ok) throw Error('Worker unavailable');
      const data = slug && Array.isArray(payload) ? payload.find(article => article.slug === slug) ?? null : payload;
      res.setHeader('Cache-Control', slug ? 'no-store' : 'public, max-age=15, s-maxage=30');
      if (req.query.recent && Array.isArray(data)) {
        return res.json(data.map(({ id, slug: s, title, published, images }) => ({ id, slug: s, title, published, images })));
      }
      if ((view === 'listing' || !view) && Array.isArray(data)) {
        return res.json(data.map(({ id, slug: s, title, description, category, published, images }) => ({ id, slug: s, title, description, category, published, images })));
      }
      return res.status(response.status).json(data);
    }

    let payload;
    let status = 200;
    let article = null;
    let queryInfo = query;
    if (slug) {
      endpoint.searchParams.set('slug', slug);
      const { response, payload: result } = await fetchJson(endpoint, fetcher);
      if (response.status === 404 || !result) status = 404;
      else if (!response.ok) throw Error('Worker unavailable');
      article = Array.isArray(result) ? result.find(row => row.slug === slug) ?? null : result;
      if (!article) status = 404;
    } else {
      endpoint.searchParams.set('view', 'cax-listing');
      endpoint.searchParams.set('limit', String(PAGE_SIZE));
      if (query.page) endpoint.searchParams.set('page', String(Math.max(1, Math.trunc(Number(query.page) || 1))));
      if (query.q) endpoint.searchParams.set('search', String(query.q));
      if (query.category) endpoint.searchParams.set('category', String(query.category));
      if (query.date) endpoint.searchParams.set('date', String(query.date));
      if (query.dateFrom) endpoint.searchParams.set('dateFrom', String(query.dateFrom));
      if (query.dateTo) endpoint.searchParams.set('dateTo', String(query.dateTo));
      if (query.range) endpoint.searchParams.set('range', String(query.range));
      if (query.filter) endpoint.searchParams.set('filter', String(query.filter));
      if (query.sort) endpoint.searchParams.set('sort', String(query.sort));
      const { response, payload: result } = await fetchJson(endpoint, fetcher);
      if (!response.ok) throw Error('Worker unavailable');
      if (Array.isArray(result)) {
        // Mixed-version fallback while the previous Worker is still live.
        let rows = result;
        if (query.range) {
          const days = { daily: 1, weekly: 7, monthly: 30 }[query.range];
          rows = rows.filter(row => Date.parse(String(row.published).replace(' ', 'T') + 'Z') >= Date.now() - days * 86400000);
        }
        if (query.category) rows = rows.filter(row => categoryOf(row.category) === query.category);
        if (query.filter) rows = rows.filter(row => String(row.category || '').toLowerCase().includes(query.filter.slice(0, -1)));
        if (query.q) {
          const needle = String(query.q).toLowerCase();
          rows = rows.filter(row => [row.title, row.category, categoryOf(row.category), row.description].join(' ').toLowerCase().includes(needle));
        }
        const page = Math.max(1, Number(query.page) || 1);
        const total = rows.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        payload = { success: true, items: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, total, totalPages, categories: ALL_CATEGORIES };
      } else {
        payload = result;
      }
    }

    const rows = slug ? (article ? [article] : []) : (Array.isArray(payload?.items) ? payload.items : Array.isArray(payload) ? payload : []);
    const categories = Array.isArray(payload?.categories) && payload.categories.length ? payload.categories : ALL_CATEGORIES;
    const category = slug ? '' : (pathCategory && categories.some(c => c.toLowerCase() === pathCategory.toLowerCase())
      ? categories.find(c => c.toLowerCase() === pathCategory.toLowerCase())
      : (rawPath === 'category' ? '' : categoryFromPath(rawPath, rows)));
    const valid = Boolean(article) || LISTING_PATHS.has(rawPath) || Boolean(category);
    if (!slug && !valid) status = 404;
    if (!slug && pathCategory && !category) status = 404;
    const heading = article?.title || (category ? category : rawPath === '' ? 'Current Affairs' : rawPath[0].toUpperCase() + rawPath.slice(1));
    const title = status === 404 ? 'Page not found' : heading;
    const description = article?.description || (status === 404
      ? 'The requested Current Affairs page could not be found.'
      : 'Exam-focused current affairs from official PIB releases.');
    const canonical = article
      ? BASE + '/article/' + encodeURIComponent(article.slug)
      : category
        ? BASE + '/category/' + encodeURIComponent(category)
        : BASE + (rawPath ? '/' + rawPath : '');
    const image = publishedImage(article);
    const metadata = buildMetadata({ title, description, canonical, image, type: article ? 'article' : 'website', status, article });
    const body = status === 404
      ? '<main><h1>Page not found</h1><p><a href="/current-affairs">Back to current affairs</a></p></main>'
      : article
        ? renderArticlePage(article)
        : renderListingPage({ payload, path: rawPath, query: queryInfo, title, description, canonical });
    const initial = { path: req.originalUrl || req.url || '/current-affairs', slug, view: slug ? 'article' : 'listing', payload: slug ? article : payload, status };
    const template = req.loadRenderTemplate ? await req.loadRenderTemplate() : await readFile(process.cwd() + '/dist/renderx-template.html', 'utf8').catch(async () => {
      const host = process.env.VERCEL_URL;
      const origin = host ? 'https://' + host : ORIGIN;
      const response = await fetcher(origin + '/renderx-template.html', {
        signal: AbortSignal.timeout(8000),
        headers: process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {}
      });
      if (!response.ok) throw Error('Template unavailable');
      return response.text();
    });
    if (!template.includes('<!-- RENDERX_HEAD -->') || !template.includes('<div id="root"></div>')) throw Error('Template markers missing');
    const html = template
      .replace('<!-- RENDERX_HEAD -->', () => metadata)
      .replace('<div id="root"></div>', () => '<div id="root" data-cax-ssr="1">' + body + '</div>' + initialDataScript(initial));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', slug ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=30');
    return res.status(status).send(html);
  } catch (error) {
    console.error('CurrentAffairsX SSR:', error?.message || error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).send('Current Affairs temporarily unavailable');
  }
}
