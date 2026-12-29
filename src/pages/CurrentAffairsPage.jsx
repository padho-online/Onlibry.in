import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { useMeaningfulArticle } from '../algorithmx/activity';
import { ALL_CATEGORIES, categoryOf, isValidCategory } from '../../lib/currentaffairs-categories';
import PageSkeleton from '../components/PageSkeleton';
import { sanitizeHtml } from '../blogger/utils/sanitizeHtml';
import BlogArticleAds from '../adsmanagerx/components/BlogArticleAds';
import SurfaceAd from '../adsmanagerx/components/SurfaceAd';
import { startCurrentAffairsView } from '../services/loggerService';
import { updateCaxMetadata, clearCaxMetadata } from '../seo/caxMetadata';
import CaxShare from '../currentaffairs/components/CaxShare';
import '../blogger/styles/blogger.css';
import './CurrentAffairsPage.css';

const base = '/current-affairs';
const PAGE_SIZE = 24;
const isHtmlBody = s => /<(?:p|h[1-6]|div|ul|ol|li|table|blockquote|pre|img|br|hr|strong|em)\b[^>]*>/i.test(s || '');
const parse = s => { try { return JSON.parse(s) || []; } catch { return []; } };
const source = a => 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=' + encodeURIComponent(a.id) + '&lang=1&reg=1';

function metadataImage(article) {
  if (!article) return '';
  for (const value of parse(article.images)) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        ['pib.gov.in', 'www.pib.gov.in', 'static.pib.gov.in'].includes(url.hostname)) return url.href;
    } catch { /* skip invalid image */ }
  }
  return '';
}

function CaxSeo({ title, description, canonical, article, robots = '' }) {
  useEffect(() => {
    updateCaxMetadata({ title, description, canonical, image: metadataImage(article), article, robots });
    return () => clearCaxMetadata();
  }, [title, description, canonical, article, robots]);
  return null;
}

function Cover({ a, hero = false }) {
  const images = parse(a.images);
  const fallback = '/api/render?og=1&category=currentaffairs&title=' + encodeURIComponent(String(a.title || '').slice(0, 300));
  return (
    <figure className="m-0">
      <img
        src={images[0] || fallback}
        onError={e => { if (!e.currentTarget.dataset.fallback) { e.currentTarget.dataset.fallback = '1'; e.currentTarget.src = fallback; } }}
        loading={hero ? 'eager' : 'lazy'}
        width="1200"
        height="630"
        alt={a.title}
        className={hero ? 'blog-featured' : 'w-full aspect-[1200/630] object-cover rounded-lg'}
      />
      {hero && images.length > 0 && <figcaption className="text-xs">Source: PIB</figcaption>}
    </figure>
  );
}

function Practice({ questions }) {
  const [answers, setAnswers] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const qs = questions.filter(q => q && Array.isArray(q.options) && q.options.includes(q.answer));
  if (!qs.length) return null;
  const score = qs.filter((q, i) => answers[i] === q.answer).length;
  return (
    <section className="border rounded-xl p-4 my-8">
      <h2 className="text-2xl font-bold mb-3">Practice test</h2>
      <p className="text-sm text-gray-500">{qs.length} questions - 1 point each - No negative marking</p>
      {qs.map((q, i) => (
        <fieldset key={i} className="border-b py-4" disabled={submitted}>
          <legend className="font-semibold pt-4">{i + 1}. {q.question}</legend>
          {q.options.map((o, j) => (
            <label key={j} className={'flex gap-3 items-center border rounded-lg p-3 my-2 cursor-pointer ' + (submitted && o === q.answer ? 'bg-green-100 border-green-600' : submitted && answers[i] === o ? 'bg-red-100 border-red-500' : answers[i] === o ? 'bg-green-50 border-green-600' : '')}>
              <input type="radio" name={'cax-' + i} checked={answers[i] === o} onChange={() => setAnswers(a => ({ ...a, [i]: o }))} />
              {o}
            </label>
          ))}
          {submitted && <p className="text-sm p-2">{answers[i] === q.answer ? 'Correct' : answers[i] === undefined ? 'Unanswered' : 'Incorrect'} - Correct answer: {q.answer}. {q.explanation}</p>}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-3 items-center mt-4">
        {submitted ? (
          <>
            <strong>Score: {score}/{qs.length} - Wrong: {Object.keys(answers).length - score} - Unanswered: {qs.length - Object.keys(answers).length}</strong>
            <button className="border rounded px-4 py-2" onClick={() => { setAnswers({}); setSubmitted(false); }}>Retry</button>
          </>
        ) : (
          <button className="bg-green-700 text-white rounded px-5 py-2" onClick={() => setSubmitted(true)}>Submit test ({Object.keys(answers).length}/{qs.length})</button>
        )}
      </div>
    </section>
  );
}

function normalizeListing(data, { page, search, category, range, filter }) {
  if (data && !Array.isArray(data) && Array.isArray(data.items)) return data;
  let rows = Array.isArray(data) ? data : [];
  if (range && ({ daily: 1, weekly: 7, monthly: 30 })[range]) {
    const cutoff = Date.now() - ({ daily: 1, weekly: 7, monthly: 30 })[range] * 86400000;
    rows = rows.filter(row => Date.parse(String(row.published || '').replace(' ', 'T') + 'Z') >= cutoff);
  }
  if (category) rows = rows.filter(row => categoryOf(row.category) === category);
  if (filter) rows = rows.filter(row => String(row.category || '').toLowerCase().includes(filter.slice(0, -1)));
  if (search) {
    const needle = search.toLowerCase();
    rows = rows.filter(row => [row.title, row.category, categoryOf(row.category), row.description].join(' ').toLowerCase().includes(needle));
  }
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page || 1), totalPages);
  return {
    success: true,
    items: rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    page: safePage,
    pageSize: PAGE_SIZE,
    total,
    totalPages,
    categories: ALL_CATEGORIES
  };
}

export default function CurrentAffairsPage() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const cleanPathname = pathname.replace(/\/+$/, '') || '/';
  const path = cleanPathname.startsWith(base) ? cleanPathname.slice(base.length).replace(/^\/+|\/+$/g, '') : '';
  const rawSlug = path.startsWith('article/') ? path.slice('article/'.length) : '';
  let slug = '';
  if (rawSlug) { try { slug = decodeURIComponent(rawSlug); } catch { slug = ''; } }
  const params = new URLSearchParams(search);
  const page = Math.max(1, Math.trunc(Number(params.get('page')) || 1));
  const searchParam = params.get('q') || params.get('search') || '';
  const sort = params.get('sort') || '';
  let categoryPath = '';
  if (path.startsWith('category/')) { try { categoryPath = decodeURIComponent(path.slice('category/'.length)); } catch { categoryPath = ''; } }
  const range = ['daily', 'weekly', 'monthly'].includes(path) ? path : '';
  const filter = ['schemes', 'reports'].includes(path) ? path : '';
  const validPath = path === '' || ['articles', 'daily', 'weekly', 'monthly', 'schemes', 'reports'].includes(path) ||
    (path.startsWith('category/') && isValidCategory(categoryPath));
  const isListing = !slug && validPath;
  const requestKey = isListing ? cleanPathname + '?' + search : cleanPathname;
  const slugKey = slug ? 'article:' + slug : '';
  const [searchInput, setSearchInput] = useState(searchParam);
  const [listingLoaded, setListingLoaded] = useState(() => {
    const boot = typeof window !== 'undefined' ? window.__ONLIBRY_CAX_INITIAL__ : null;
    if (boot && boot.view === 'listing' && !slug && validPath) return { key: requestKey, payload: boot.payload };
    return null;
  });
  const [entry, setEntry] = useState(() => {
    const boot = typeof window !== 'undefined' ? window.__ONLIBRY_CAX_INITIAL__ : null;
    if (boot && boot.view === 'article' && slug && boot.slug === slug) return { key: slug, article: boot.payload || null, status: Number(boot.status || (boot.payload ? 200 : 404)) };
    return null;
  });
  const [error, setError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [topArticles, setTopArticles] = useState([]);
  const [related, setRelated] = useState([]);
  const topRequested = useRef(false);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { setSearchInput(searchParam); }, [searchParam]);

  // Debounced full-catalog search writes the query to the URL so pagination and
  // reloads keep the same server-side filter.
  useEffect(() => {
    if (!isListing) return undefined;
    if (searchInput === searchParam) return undefined;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(search);
      if (searchInput.trim()) next.set('q', searchInput.trim()); else next.delete('q');
      next.delete('search');
      next.delete('page');
      const qs = next.toString();
      navigate(cleanPathname + (qs ? '?' + qs : ''), { replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, searchParam, search, isListing, cleanPathname, navigate]);

  useEffect(() => {
    if (!isListing) return undefined;
    if (listingLoaded?.key === requestKey) return undefined;
    const controller = new AbortController();
    setError('');
    const endpoint = new URL('/api/render', window.location.origin);
    endpoint.searchParams.set('engine', 'currentaffairsx');
    endpoint.searchParams.set('format', 'json');
    endpoint.searchParams.set('view', 'cax-listing');
    endpoint.searchParams.set('limit', String(PAGE_SIZE));
    if (page > 1) endpoint.searchParams.set('page', String(page));
    if (searchParam) endpoint.searchParams.set('search', searchParam);
    if (categoryPath) endpoint.searchParams.set('category', categoryPath);
    if (range) endpoint.searchParams.set('range', range);
    if (filter) endpoint.searchParams.set('filter', filter);
    if (sort) endpoint.searchParams.set('sort', sort);
    fetch(endpoint.toString(), { signal: controller.signal })
      .then(async response => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw Error(payload?.error || 'Unable to load current affairs');
        return payload;
      })
      .then(payload => setListingLoaded({
        key: requestKey,
        payload: normalizeListing(payload, { page, search: searchParam, category: categoryPath, range, filter })
      }))
      .catch(e => { if (e.name !== 'AbortError') setError(e.message || 'Unable to load current affairs'); });
    return () => controller.abort();
  }, [isListing, requestKey, page, searchParam, categoryPath, range, filter, sort, reloadToken]);

  useEffect(() => {
    if (!slug || entry?.key === slug) return undefined;
    const controller = new AbortController();
    setError('');
    const endpoint = new URL('/api/render', window.location.origin);
    endpoint.searchParams.set('engine', 'currentaffairsx');
    endpoint.searchParams.set('format', 'json');
    endpoint.searchParams.set('slug', slug);
    fetch(endpoint.toString(), { signal: controller.signal })
      .then(async response => {
        if (response.status === 404) return { status: 404, article: null };
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw Error(payload?.error || 'Unable to load current affairs');
        return { status: 200, article: payload };
      })
      .then(result => setEntry({ key: slug, ...result }))
      .catch(e => { if (e.name !== 'AbortError') setError(e.message || 'Unable to load current affairs'); });
    return () => controller.abort();
  }, [slug, entry?.key, reloadToken]);

  const article = slug && entry?.key === slug ? entry.article : null;

  useEffect(() => {
    if (!slug || !article) { setRelated([]); return undefined; }
    const controller = new AbortController();
    const endpoint = new URL('/api/render', window.location.origin);
    endpoint.searchParams.set('engine', 'currentaffairsx');
    endpoint.searchParams.set('format', 'json');
    endpoint.searchParams.set('view', 'cax-listing');
    endpoint.searchParams.set('limit', '8');
    fetch(endpoint.toString(), { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(payload => {
        const list = normalizeListing(payload, { page: 1, search: '', category: '', range: '', filter: '' }).items;
        setRelated(list.filter(row => String(row.id) !== String(article.id)).slice(0, 8));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [slug, article?.id]);

  useEffect(() => {
    if (!isListing || topRequested.current) return undefined;
    topRequested.current = true;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch('/api/loggerx?action=public_top_current_affairs&limit=20', { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        const ids = Array.isArray(data?.ids) ? data.ids.slice(0, 20) : [];
        if (!ids.length) return;
        const endpoint = new URL('/api/render', window.location.origin);
        endpoint.searchParams.set('engine', 'currentaffairsx');
        endpoint.searchParams.set('format', 'json');
        endpoint.searchParams.set('ids', ids.join(','));
        const rowsResponse = await fetch(endpoint.toString(), { signal: controller.signal });
        if (!rowsResponse.ok) return;
        const rows = await rowsResponse.json();
        if (Array.isArray(rows)) setTopArticles(rows);
      } catch { /* Most Viewed falls back to current listing rows */ }
    })();
    return () => controller.abort();
  }, [isListing]);

  useMeaningfulArticle('current_affairs', article?.id);

  // Canonical view tracking only after the published article loaded and the
  // canonical route is visible; hidden-tab reading time is excluded.
  useEffect(() => {
    if (!article || !slug) return undefined;
    return startCurrentAffairsView({
      id: article.id,
      slug: article.slug || slug,
      title: article.title,
      category: categoryOf(article.category)
    });
  }, [article?.id, article?.slug, article?.title, article?.category, slug]);

  if (error && (!isListing || !listingLoaded || listingLoaded.key !== requestKey) && !(slug && entry?.key === slug)) {
    return <p role="alert">{error}</p>;
  }

  const currentPayload = isListing && listingLoaded?.key === requestKey ? listingLoaded.payload : null;
  const loadedArticle = slug && entry?.key === slug ? entry.article : null;
  const articleLoaded = Boolean(slug && entry?.key === slug);

  if (!validPath && !slug) {
    return (
      <div className="blog-shell min-w-0 cax-shell">
        <CaxSeo title="Page not found" description="The requested Current Affairs page could not be found." canonical="https://onlibry.in/current-affairs" robots="noindex, follow" />
        <p>Page not found. <Link to={base}>Back to current affairs</Link></p>
      </div>
    );
  }

  if (slug && !articleLoaded) return <PageSkeleton />;
  if (!slug && !currentPayload) return <PageSkeleton />;

  const nav = (
    <nav className="flex flex-wrap gap-2 mb-5">
      {['', 'articles', 'daily', 'weekly', 'monthly'].map(x => (
        <Link key={x} className={'border rounded-lg px-3 py-2 ' + (path === x ? 'bg-green-700 text-white' : 'text-green-700')} to={base + (x ? '/' + x : '')}>
          {x ? x[0].toUpperCase() + x.slice(1) : 'Current Affairs'}
        </Link>
      ))}
    </nav>
  );

  if (slug && !loadedArticle) {
    return (
      <div className="blog-shell min-w-0 cax-shell">
        <CaxSeo title="Page not found" description="The requested Current Affairs article could not be found." canonical={'https://onlibry.in/current-affairs/article/' + encodeURIComponent(slug)} robots="noindex, follow" />
        {nav}
        <p>Page not found. <Link to={base}>Back to current affairs</Link></p>
      </div>
    );
  }

  if (articleLoaded && loadedArticle) {
    const a = loadedArticle;
    const title = a.title || 'Current Affairs';
    const description = a.description || 'Exam-focused current affairs from official PIB releases.';
    const canonical = 'https://onlibry.in/current-affairs/article/' + encodeURIComponent(a.slug);
    return (
      <div className="blog-shell min-w-0 cax-shell">
        <CaxSeo title={title} description={description} canonical={canonical} article={a} />
        {nav}
        <div key={a.slug} className="blog-layout blog-reading-layout cax-reading-layout">
          <article className="blog-reading">
            <Link to={base} className="text-green-700">All current affairs</Link>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-4">
              <p className="text-sm text-green-700">{categoryOf(a.category)} - {a.published?.slice(0, 10)}</p>
              <CaxShare slug={a.slug} title={a.title} description={a.description} />
            </div>
            <h1 className="text-3xl md:text-4xl font-bold leading-tight my-4">{a.title}</h1>
            <p className="border-l-4 border-green-600 bg-green-50 p-4 text-gray-800 mb-6">{a.description}</p>
            <Cover key={a.id} a={a} hero />
            <div id="onlibry-article-body" className="blog-content break-words">
              {isHtmlBody(a.body) ? <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(a.body) }} /> : <ReactMarkdown>{a.body}</ReactMarkdown>}
            </div>
            <BlogArticleAds key={a.slug} post={a} prefix="current_affairs" />
            {parse(a.source_tables).filter(t => Array.isArray(t) && t.every(r => Array.isArray(r))).map((t, i) => (
              <div key={i} className="overflow-x-auto my-5 blog-content">
                <h2>Official source data {i + 1}</h2>
                <table>
                  <tbody>
                    {t.map((r, j) => (
                      <tr key={j}>{r.map((c, k) => j === 0 ? <th key={k}>{c}</th> : <td key={k}>{c}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {a.source !== 'admin' && <p className="my-5"><a className="text-green-700 underline" href={source(a)} target="_blank" rel="noreferrer">Read official PIB release</a></p>}
            <Practice key={a.id} questions={parse(a.mcqs)} />
          </article>
          <aside className="blog-sidebar min-w-0">
            <section>
              <h2 className="font-bold text-xl mb-4">Related current affairs</h2>
              {related.map(x => <Link className="block border-b py-3 text-green-700" key={x.id} to={base + '/article/' + x.slug}>{x.title}</Link>)}
              <SurfaceAd placement="current_affairs_sidebar" desktopMin={901} />
            </section>
          </aside>
        </div>
      </div>
    );
  }

  const payload = currentPayload;
  const items = Array.isArray(payload.items) ? payload.items : [];
  const total = Number(payload.total ?? items.length);
  const totalPages = Math.max(1, Number(payload.totalPages ?? Math.ceil(total / PAGE_SIZE)));
  const categories = Array.isArray(payload.categories) && payload.categories.length ? payload.categories : ALL_CATEGORIES;
  const title = categoryPath || (range ? range[0].toUpperCase() + range.slice(1) : null) || (filter ? filter[0].toUpperCase() + filter.slice(1) : null) || 'Current Affairs';
  const desc = 'Exam-focused current affairs from official PIB releases.';
  const canonicalPath = path.startsWith('category/') ? base + '/category/' + encodeURIComponent(categoryPath) : base + (path ? '/' + path : '');
  const canonical = 'https://onlibry.in' + canonicalPath;

  const mostViewed = (() => {
    const byId = new Map();
    for (const row of [...topArticles, ...items]) {
      if (row && row.id != null && !byId.has(String(row.id))) byId.set(String(row.id), row);
    }
    return [...byId.values()].slice(0, 20);
  })();

  const pageUrl = nextPage => {
    const next = new URLSearchParams(search);
    if (nextPage <= 1) next.delete('page'); else next.set('page', String(nextPage));
    const qs = next.toString();
    return cleanPathname + (qs ? '?' + qs : '');
  };

  return (
    <div className="blog-shell min-w-0 cax-shell">
      <CaxSeo title={title} description={desc} canonical={canonical} article={null} />
      {nav}
      <h1 className="text-3xl font-bold mb-2">{title}</h1>
      <p className="mb-4">{desc}</p>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input
          className="border rounded-lg p-3 flex-1 min-w-[180px]"
          placeholder="Search current affairs"
          aria-label="Search current affairs"
          value={searchInput}
          onChange={e => setSearchInput(e.target.value)}
        />
        <label className="sr-only" htmlFor="cax-sort">Sort</label>
        <select
          id="cax-sort"
          className="border rounded-lg p-3"
          value={sort}
          onChange={e => {
            const next = new URLSearchParams(search);
            if (e.target.value) next.set('sort', e.target.value); else next.delete('sort');
            next.delete('page');
            const qs = next.toString();
            navigate(cleanPathname + (qs ? '?' + qs : ''));
          }}
        >
          <option value="">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="title">Title A-Z</option>
        </select>
      </div>
      <div className="cax-mobile-filter">
        <label htmlFor="cax-category">Category</label>
        <select id="cax-category" value={categoryPath} onChange={e => navigate(e.target.value ? base + '/category/' + encodeURIComponent(e.target.value) : base)}>
          <option value="">All articles</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="cax-list-layout">
        <main className="cax-list-main">
          <p className="cax-count">{total} articles</p>
          <div className="cax-grid">
            {items.map(x => (
              <article key={x.id} className="cax-card">
                <Cover a={x} />
                <div className="cax-meta">
                  <span>{categoryOf(x.category)}</span>
                  <time>{x.published?.slice(0, 10)}</time>
                  <CaxShare slug={x.slug} title={x.title} description={x.description} className="cax-card-share" compact />
                </div>
                <h2><Link to={base + '/article/' + x.slug}>{x.title}</Link></h2>
                <p className="cax-description">{x.description}</p>
                <Link className="cax-read" to={base + '/article/' + x.slug}>Read article</Link>
              </article>
            ))}
          </div>
          {!items.length && <p>No matching published articles.</p>}
          {totalPages > 1 && (
            <nav className="cax-pagination" aria-label="Article pages">
              <button disabled={page <= 1} onClick={() => navigate(pageUrl(page - 1))}>Previous</button>
              <span>Page {Math.min(page, totalPages)} of {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => navigate(pageUrl(page + 1))}>Next</button>
            </nav>
          )}
        </main>
        <aside className="cax-list-sidebar">
          <section className="cax-categories">
            <h2>Browse categories</h2>
            <div className="cax-sidebar-scroll">
              <Link className={!path ? 'active' : ''} to={base}>All articles</Link>
              {categories.map(c => (
                <Link className={categoryPath === c ? 'active' : ''} key={c} to={base + '/category/' + encodeURIComponent(c)}>{c}</Link>
              ))}
            </div>
          </section>
          <section className="cax-categories">
            <h2>Most viewed</h2>
            <div className="cax-sidebar-scroll">
              {mostViewed.map(x => (
                <Link className="cax-sidebar-card" key={x.id} to={base + '/article/' + x.slug}>
                  <div className="cax-sidebar-card-meta">
                    <span>{categoryOf(x.category)}</span>
                    <time>{x.published?.slice(0, 10)}</time>
                  </div>
                  <h3>{x.title}</h3>
                  <p>{x.description}</p>
                </Link>
              ))}
            </div>
          </section>
          <SurfaceAd placement="current_affairs_listing_sidebar" desktopMin={901} />
        </aside>
      </div>
    </div>
  );
}
