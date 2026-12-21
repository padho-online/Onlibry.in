import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { effectiveOgUrl } from '../src/blogger/utils/blogPresentation.js';
import { isExamNoticePath } from '../src/services/examFetchService.js';
import { universityNoticePage } from './university-notice-seo.js';
// api/render.js
// RenderX V1.0 - Onlibry SEO Engine

const DOMAIN = "https://onlibry.in";

export const PAGES = {
  "/": [
    "Study Materials, Mock Tests & Exam Updates | Onlibry",
    "Prepare for competitive and university exams with study materials, previous year papers, mock tests, quizzes and latest exam updates."
  ],

  "/pricing": [
    "Subscription Plans & Pricing | Onlibry",
    "Explore Onlibry subscription plans and access premium educational resources."
  ],

  "/files": [
    "Previous Year Question Papers & Study Materials | Onlibry",
    "Explore previous year question papers, books, notes and educational resources for university and competitive examinations."
  ],

  "/folders": [
    "Educational Resource Library | Onlibry",
    "Browse organized folders containing academic resources, question papers and study materials."
  ],

  "/mock-tests": [
    "Online Mock Tests for Competitive Exams | Onlibry",
    "Practice online mock tests for ICET, CUET, CPGET and other competitive examinations."
  ],

  "/quizzes": [
    "Online Practice Quizzes | Onlibry",
    "Improve your exam preparation with interactive quizzes and practice questions."
  ],

  "/blog": [
    "Education News & Latest Exam Updates | Onlibry",
    "Read the latest education news, recruitment notifications, examination updates and preparation guides."
  ],

  "/exam-updates": [
    "Latest University Exam Notifications | Onlibry",
    "Find university examination notifications, timetables, registration updates and important announcements."
  ],

  "/notifications": [
    "Latest Education Notifications | Onlibry",
    "Stay updated with important educational announcements and examination notifications."
  ],

  "/info": [
    "Help & Information Center | Onlibry",
    "Find information about Onlibry, its services, policies and support."
  ]
};

const RESERVED = new Set([
  "dashboard",
  "create",
  "edit",
  "admin",
  "login"
]);

function escapeHTML(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanText(value = "") {
  return String(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeImage(value) {
  if (!value) return null;

  try {
    const url = new URL(value, DOMAIN);

    return url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function createMetadata({
  title,
  description,
  canonical,
  image,
  type
}) {
  const t = escapeHTML(title);
  const d = escapeHTML(description);
  const c = escapeHTML(canonical);
  const i = escapeHTML(image || "");

  return `
    <!-- RenderX V1 -->

    <title data-renderx>${t}</title>

    <meta data-renderx name="description"
      content="${d}" />

    <meta data-renderx name="author"
      content="Onlibry" />

    <link data-renderx rel="canonical"
      href="${c}" />

    <meta data-renderx property="og:type"
      content="${type}" />

    <meta data-renderx property="og:site_name"
      content="Onlibry" />

    <meta data-renderx property="og:title"
      content="${t}" />

    <meta data-renderx property="og:description"
      content="${d}" />

    <meta data-renderx property="og:url"
      content="${c}" />

    ${image ? `
    <meta data-renderx property="og:image"
      content="${i}" />

    <meta data-renderx name="twitter:image"
      content="${i}" />
    ` : ""}

    <meta data-renderx name="twitter:card"
      content="${image ? "summary_large_image" : "summary"}" />

    <meta data-renderx name="twitter:title"
      content="${t}" />

    <meta data-renderx name="twitter:description"
      content="${d}" />
  `;
}

async function renderCatalogPage(path,res,fetchPublic) {
  const { catalogCategories,publicFiles,publicExams } = await import('./public-catalog-seo.js');
  const catalog = path.startsWith('/study-file/') ? await publicFiles(undefined,fetchPublic) :
    path.startsWith('/practice/') ? await publicExams(fetchPublic) :
    catalogCategories((await Promise.all([publicFiles(undefined,fetchPublic),publicExams(fetchPublic)])).flat());
  const item=catalog.find(entry=>entry.path===path);
  if(!item)return res.status(404).send('Page not found');
  const canonical=DOMAIN+item.path;
  const description=item.description || ('Browse '+item.title+' on Onlibry.');
  const metadata=createMetadata({title:item.title+' | Onlibry',description,canonical,type:'website'});
  const schema=JSON.stringify({
    '@context':'https://schema.org','@type':item.items?'CollectionPage':'WebPage',
    name:item.title,description,url:canonical
  }).replace(/</g,'\\u003c');
  const tags=item.tags?.length?'<p>'+item.tags.map(escapeHTML).join(' · ')+'</p>':'';
  const content=item.items
    ? '<ul>'+item.items.map(row=>'<li><a href="'+escapeHTML(row.path)+'">'+escapeHTML(row.title)+'</a></li>').join('')+'</ul>'
    : '<p><a href="'+escapeHTML(item.href)+'">'+(item.kind==='file'?'Open file':'Start practice')+'</a></p>';
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','public, s-maxage=60');
  return res.send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    metadata+'<script type="application/ld+json">'+schema+'</script>'+
    '<style>body{font:1rem/1.6 system-ui;margin:clamp(1rem,6vw,5rem);color:#17352a}a{color:#136840}</style></head><body>'+
    '<nav><a href="/">Onlibry</a></nav><main><h1>'+escapeHTML(item.title)+'</h1><p>'+escapeHTML(description)+'</p>'+tags+content+'</main></body></html>');
}

export default async function renderPage(req, res, renderOg) {
  try {
    const fetchPublic = req.fetchPublic || fetch;
    if (!["GET", "HEAD"].includes(req.method)) {
      res.setHeader("Allow", "GET, HEAD");
      return res.status(405).send("Method not allowed");
    }

    if (req.query.og === '1' && renderOg) return await renderOg(req, res);
    const rawPath = req.query.path;

    if (typeof rawPath !== "string") {
      return res.status(400).send("Invalid path");
    }

    const path = rawPath.replace(/\/+$/, "") || "/";

    if (/^\/(?:study-file|practice\/(?:mock-test|quiz)|study\/(?:category|subject))\/[a-z0-9._-]+$/i.test(path)) {
      return await renderCatalogPage(path,res,fetchPublic);
    }

    let title;
    let description;
    let image = normalizeImage(
      process.env.SEO_DEFAULT_IMAGE
    );

    let type = "website";
    let canonical = DOMAIN + path;
    let extraHead = "";
    let body = "";

    if (req.universityNotices && (path === '/exam-updates' || isExamNoticePath(path))) {
      const listing = path === '/exam-updates';
      // Keep the interactive listing available for retry if the notice feed is down.
      const rows = await (listing ? req.universityNotices().catch(() => []) : req.universityNotices());
      const noticePage = universityNoticePage(path, rows, escapeHTML);
      if (!noticePage) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(404).send('University exam notice not found');
      }
      const [defaultTitle, defaultDescription] = PAGES[path] || [];
      ({ title = defaultTitle, description = defaultDescription, canonical = DOMAIN + path, body } = noticePage);
    }
    // Static public pages
    else if (Object.hasOwn(PAGES, path)) {
      [title, description] = PAGES[path];
    }
    else if (path === '/books' && req.bookSeo) {
      title = 'Onlibry Books | Textbooks, Study Notes and Practice';
      description = 'Explore textbooks, study notes and practice questions.';
    }
    else if (/^\/books\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) && req.bookSeo) {
      const book = await req.bookSeo(path.slice('/books/'.length));
      if (!book) return res.status(404).send('Book not found');
      title = book.title + ' | Onlibry Books';
      description = (book.description || book.sample_text || 'Read on Onlibry Books.').slice(0,160);
      if (book.indexable) {
        const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Book', name: book.title, url: canonical, description })
          .replace(/</g, '\\u003c');
        extraHead = '<script data-renderx type="application/ld+json">' + schema + '</script>';
      } else {
        extraHead = '<meta data-renderx name="robots" content="noindex, follow">';
        res.setHeader('X-Robots-Tag','noindex, follow');
      }
    }

    // Dynamic blog articles
    else if (/^\/blog\/[a-zA-Z0-9_-]+$/.test(path)) {
      const slug = path.split("/").pop();

      if (RESERVED.has(slug.toLowerCase())) {
        return res.status(404).send("Not found");
      }

      const API_URL = req.blogOrigin || process.env.VITE_BLOG_API_URL;

      if (!API_URL) {
        throw new Error("Blog API URL missing");
      }

      const response = await fetchPublic(
        `${API_URL.replace(/\/+$/, "")}/api/post/${encodeURIComponent(slug)}`,
        {
          signal: AbortSignal.timeout(8000)
        }
      );

      if (response.status === 404) {
        return res.status(404).send("Post not found");
      }

      if (!response.ok) {
        throw new Error("Blog API unavailable");
      }

      const data = await response.json();

      if (!data.success || !data.post) {
        throw new Error("Invalid blog API response");
      }

      const post = data.post;

      if (post.slug !== slug) {
        throw new Error("Unexpected post slug");
      }

      title = cleanText(
        post.meta?.title || post.title
      );

      description = cleanText(
        post.meta?.description ||
        post.excerpt ||
        post.content ||
        ""
      ).slice(0, 160);

      image = normalizeImage(
        effectiveOgUrl(post, DOMAIN)
      ) || image;

      canonical =
        `${DOMAIN}/blog/${encodeURIComponent(post.slug)}`;

      type = "article";
    }

    else {
      return res.status(404).send("Not found");
    }

    // Load compiled Vite HTML template.
    // /index.html must remain outside RenderX routing.

    let template;
    if (req.loadRenderTemplate) {
      template = await req.loadRenderTemplate();
    } else if (process.env.VERCEL_ENV === 'preview' &&
        process.env.ONLIBRY_FRESH_COMMERCIAL === 'true') {
      template = await readFile(join(process.cwd(), 'dist', 'renderx-template.html'), 'utf8');
    } else {
      const templateResponse = await fetch(
        `${DOMAIN}/renderx-template.html`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!templateResponse.ok) throw new Error("HTML template unavailable");
      template = await templateResponse.text();
    }
    const marker = "<!-- RENDERX_HEAD -->";

    if (!template.includes(marker)) {
      throw new Error("RenderX marker missing");
    }

    const metadata = createMetadata({
      title,
      description,
      canonical,
      image,
      type
    });

    let html = template.replace(marker, () => metadata + extraHead);
    if (body) {
      const root = '<div id="root"></div>';
      if (!html.includes(root)) throw new Error("RenderX root missing");
      html = html.replace(root, () => '<div id="root">' + body + '</div>');
    }

    res.setHeader(
      "Content-Type",
      "text/html; charset=utf-8"
    );

    res.setHeader(
      "Cache-Control",
      "public, s-maxage=60, stale-while-revalidate=30"
    );

    return res.status(200).send(html);

  } catch (error) {
    console.error("RenderX:", error);

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Retry-After", "60");

    return res.status(503).send(
      "Page temporarily unavailable"
    );
  }
}
