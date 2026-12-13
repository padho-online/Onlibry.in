import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestBooks } from '../booksenginex/client';
import { getFilesFromD1 } from '../services/d1Service';
import { getCatalog } from '../services/examEngineService';
import { collectionsRequest } from '../services/fileCollectionsService';
import '../booksenginex/books.css';

const groups = { books: 'Books', files: 'PDF Files', exams: 'Practice exams', collections: 'File collections' };

function localMatch(term, ...values) {
  return values.some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(term));
}

export default function SiteSearch() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim().slice(0,80);
  const given = params.get('scope');
  const scope = Object.hasOwn(groups, given) ? given : 'all';
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    const term = query.toLocaleLowerCase();
    const sources = {
      async books() {
        const data = await requestBooks('discover', { params: { q: query }, signal: controller.signal });
        return data.books.map(book => ({ key: book.id, title: book.title, path: '/books/' + book.slug, detail: book.category }));
      },
      async files() {
        const result = await getFilesFromD1(1, 12, query);
        return (result.files ?? []).slice(0,12).map(file => ({ key: file.id, title: file.display_name || file.name,
          path: '/viewer/' + encodeURIComponent(file.cloudflare_key || file.id), detail: file.category }));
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
    Promise.allSettled(selected.map(key => sources[key]())).then(values => {
      if (!controller.signal.aborted) setResult({ query, scope, entries: values.map((value,index) => ({
        key: selected[index], error: value.status === 'rejected', rows: value.status === 'fulfilled' ? value.value : [],
      })) });
    });
    return () => controller.abort();
  }, [query, scope]);
  const shown = result?.query === query && result.scope === scope ? result.entries : null;
  return <main className="books-shell">
    <title>Search Onlibry</title>
    <meta name="robots" content="noindex, follow" />
    <h1>Search Onlibry</h1>
    <form className="books-form" key={query + ':' + scope} onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      setParams({ q: values.get('q').trim(), scope: values.get('scope') });
    }}>
      <label>Search titles or categories<input type="search" name="q" defaultValue={query} minLength={2} maxLength={80} required /></label>
      <label>Search in<select name="scope" defaultValue={scope}><option value="all">All content</option>
        {Object.entries(groups).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      <button type="submit">Search</button>
    </form>
    {query.length >= 2 && !shown && <p role="status">Searching Onlibry…</p>}
    {shown?.map(group => <section key={group.key} aria-label={groups[group.key]}>
      <h2>{groups[group.key]}</h2>
      {group.rows.length ? <ul>{group.rows.map(row => <li key={row.key}>
        <Link to={row.path}>{row.title}</Link>{row.detail && <> · {row.detail}</>}
      </li>)}</ul> : <p>{group.error ? 'This catalog is temporarily unavailable.' : 'No matching results.'}</p>}
    </section>)}
  </main>;
}
