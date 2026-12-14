import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { booksEnabled, requestBooks } from '../booksenginex/client';
import BookCard from '../booksenginex/BookCard';
import { getFilesFromD1, getLatestNotificationsFromD1 } from '../services/d1Service';
import { getCatalog } from '../services/examEngineService';
import { getExamUpdates, confirmedPublished, examDetailUrl } from '../services/examFetchService';
import { getAllBlogPosts } from '../blogger/services/blogService';
import { collectionsRequest } from '../services/fileCollectionsService';
import '../booksenginex/books.css';

const groups = { pages: 'Pages', ...(booksEnabled ? { books: 'Books' } : {}), files: 'PDF Files',
  exams: 'Mock tests and quizzes', collections: 'File collections', posts: 'Posts',
  affairs: 'Current affairs', notices: 'Notices and exam updates' };

const pages = [
  ['Home', '/'], ['Posts', '/blog'], ['Current Affairs', '/current-affairs'],
  ['Exam Updates', '/exam-updates'], ['PDF Files', '/files'], ['Folders', '/folders'],
  ...(booksEnabled ? [['Onlibry Books', '/books']] : []),
  ['Mock Tests', '/mock-tests'], ['Quizzes', '/quizzes'], ['Notices', '/notifications'],
  ['Pricing and Plans', '/subscriptionx'], ['Info Hub', '/info'], ['Contact Us', '/info/contact'],
  ['Feedback', '/info/feedback'], ['About Us', '/info/about'],
  ['Terms and Conditions', '/info/terms'], ['Privacy Policy', '/info/privacy'],
];

function localMatch(term, ...values) {
  return values.some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(term));
}

function SearchResults({ query, scope, onNavigate }) {
  const [result, setResult] = useState(null);
  const selected = scope === 'all' ? Object.keys(groups) : [scope];
  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    const term = query.toLocaleLowerCase();
    const sources = {
      async pages() {
        return pages.filter(([title, path]) => localMatch(term, title, path))
          .map(([title, path]) => ({ key: path, path, title }));
      },
      async posts() {
        const posts = await getAllBlogPosts(500);
        return posts.filter(post => localMatch(term, post.title, post.excerpt, post.slug)).slice(0, 12)
          .map(post => ({ key: post.id, title: post.title, path: '/blog/' + encodeURIComponent(post.slug) }));
      },
      async affairs() {
        const response = await fetch('/api/render?engine=currentaffairsx&format=json&view=listing', { signal: controller.signal });
        if (!response.ok) throw Error('Current affairs are unavailable');
        const rows = await response.json();
        return rows.filter(article => localMatch(term, article.title, article.category, article.description)).slice(0, 12)
          .map(article => ({ key: article.id, title: article.title, detail: article.category,
            path: '/current-affairs/article/' + encodeURIComponent(article.slug) }));
      },
      async notices() {
        const [manual, updates] = await Promise.allSettled([getLatestNotificationsFromD1(100), getExamUpdates()]);
        if (manual.status === 'rejected' && updates.status === 'rejected') throw Error('Notices are unavailable');
        return [...(manual.value ?? []).map(notice => ({ key: notice.id, title: notice.title, detail: notice.category,
          path: '/notification/' + encodeURIComponent(notice.id) })),
          ...(updates.value ?? []).filter(confirmedPublished).map(update => ({ key: 'exam:' + update.id, title: update.title,
            detail: update.university, path: examDetailUrl(update) }))]
          .filter(row => localMatch(term, row.title, row.detail)).slice(0, 12);
      },
      async books() {
        const data = await requestBooks('discover', { params: { q: query }, signal: controller.signal });
        return data.books;
      },
      async files() {
        const result = await getFilesFromD1(1, 12, query);
        if (!result.success) throw Error('PDF files are unavailable');
        return (result.files ?? []).slice(0, 12).map(file => ({ key: file.id, title: file.display_name || file.name,
          path: '/viewer/' + encodeURIComponent(file.id), detail: file.category }));
      },
      async exams() {
        const providers = await Promise.allSettled(['mock','quiz'].map(async kind =>
          (await getCatalog(kind)).map(exam => ({ ...exam, kind }))));
        if (providers.every(provider => provider.status === 'rejected')) throw new Error('Practice exams are unavailable');
        return providers.flatMap(provider => provider.status === 'fulfilled' ? provider.value : [])
          .filter(exam => localMatch(term, exam.displayName, exam.category, exam.subject)).slice(0,12)
          .map(exam => ({ key: exam.kind + ':' + exam.id, title: exam.displayName, detail: exam.category,
            path: (exam.kind === 'mock' ? '/mock-test/' : '/quiz/') + encodeURIComponent(exam.originalName) }));
      },
      async collections() {
        const result = await collectionsRequest(null, { q: query }, controller.signal);
        return (result.collections ?? []).slice(0,12).map(collection => ({ key: collection.slug, title: collection.name,
          path: '/files/collections/' + collection.slug, detail: collection.category }));
      },
    };
    const selected = scope === 'all' ? Object.keys(groups) : [scope];
    function receive(key, rows, error) {
      if (controller.signal.aborted) return;
      setResult(previous => ({ query, scope, entries: {
        ...(previous?.query === query && previous.scope === scope ? previous.entries : {}),
        [key]: { key, rows, error },
      } }));
    }
    for (const key of selected) sources[key]().then(rows => receive(key, rows, false), () => receive(key, [], true));
    return () => controller.abort();
  }, [query, scope]);
  if (!query) return null;
  const entries = result?.query === query && result.scope === scope ? result.entries : {};
  const shown = selected.map(key => entries[key]).filter(Boolean);
  const loading = shown.length < selected.length;
  const matches = shown.filter(group => group.rows.length);
  const unavailable = shown.filter(group => group.error).map(group => groups[group.key]);
  return <div className="mt-5 space-y-5">
    {loading && <p role="status">Searching Onlibry…</p>}
    {!loading && !matches.length && unavailable.length < selected.length && <p role="status">No matching results.</p>}
    {matches.map(group => <section key={group.key} aria-label={groups[group.key]}>
      <h2>{groups[group.key]}</h2>
      {group.key === 'books' ? <div className="onlibry-book-card-grid">
        {group.rows.map(book => <BookCard key={book.id} book={book} onNavigate={onNavigate} />)}
      </div> : <ul>{group.rows.map(row => <li key={row.key} className="border-b border-slate-100 py-2">
        <Link to={row.path} onClick={onNavigate}>{row.title}</Link>
        {row.detail && <span className="ml-2 text-sm text-slate-600">{row.detail}</span>}
      </li>)}</ul>}
    </section>)}
    {unavailable.length > 0 && <p role="status">Currently unavailable · {unavailable.join(', ')}</p>}
  </div>;
}

function SearchForm({ query = '', scope = 'all', onSearch }) {
  return <form className="books-form" key={query + ':' + scope} onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const term = values.get('q').trim();
    if (term.length >= 2) onSearch({ q: term, scope: values.get('scope') });
  }}>
    <label>Search titles or categories<input type="search" name="q" defaultValue={query} minLength={2} maxLength={80} required /></label>
    <label>Search in<select name="scope" defaultValue={scope}><option value="all">All content</option>
      {Object.entries(groups).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select></label>
    <button type="submit" className="books-primary">Search</button>
  </form>;
}

export function HomeSiteSearch() {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState({ q: '', scope: 'all' });
  const close = () => dialog.current.close();
  return <>
    <button type="button" onClick={() => {
      dialog.current.showModal();
      dialog.current.querySelector('input[type="search"]').focus();
      setOpen(true);
    }}
      className="mb-4 flex w-full items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-left font-medium text-emerald-900 shadow-sm hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-700">
      <Search size={19} aria-hidden="true" /> Search Onlibry
    </button>
    <dialog ref={dialog} aria-labelledby="home-search-title" onClose={() => setOpen(false)}
      className="books-shell books-dialog books-site-search-dialog m-auto max-h-[85dvh] w-[min(92vw,42rem)] overflow-auto rounded-xl border border-emerald-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 id="home-search-title">Search Onlibry</h1>
        <button type="button" onClick={close} aria-label="Close search"><X size={18} aria-hidden="true" /></button>
      </header>
      <SearchForm query={search.q} scope={search.scope} onSearch={setSearch} />
      {open && <SearchResults query={search.q} scope={search.scope} onNavigate={close} />}
    </dialog>
  </>;
}

export default function SiteSearch() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim().slice(0, 80);
  const given = params.get('scope');
  const scope = Object.hasOwn(groups, given) ? given : 'all';
  return <main className="books-shell">
    <title>Search Onlibry</title>
    <meta name="robots" content="noindex, follow" />
    <h1>Search Onlibry</h1>
    <SearchForm query={query} scope={scope} onSearch={setParams} />
    <SearchResults query={query.length >= 2 ? query : ''} scope={scope} />
  </main>;
}
