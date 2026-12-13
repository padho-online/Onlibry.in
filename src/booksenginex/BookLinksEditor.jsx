import React, { useState } from 'react';
import { getCatalog } from '../services/examEngineService';
import { slugPattern } from '../../booksenginex/content.mjs';

export default function BookLinksEditor({ content, change }) {
  const [catalog, setCatalog] = useState(null);
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const settings = content.settings ?? {};
  const exams = settings.relatedExams ?? [];
  const collections = settings.relatedCollections ?? [];
  const update = (key, value) => change({ ...content, settings: { ...settings, [key]: value } });
  const term = query.trim().toLocaleLowerCase();
  const matches = catalog?.filter(row => (!term || (row.title + ' ' + row.slug).toLocaleLowerCase().includes(term)) &&
    !exams.some(ref => ref.kind === row.kind && ref.slug === row.slug)).slice(0,20);

  async function loadExams() {
    setBusy(true);
    setError('');
    const lists = await Promise.allSettled(['mock','quiz'].map(async kind =>
      (await getCatalog(kind)).map(row => ({ kind, slug: row.originalName, title: row.displayName }))));
    setCatalog(lists.flatMap(result => result.status === 'fulfilled' ? result.value : []));
    if (lists.some(result => result.status === 'rejected')) setError('Some published practice exams could not be loaded.');
    setBusy(false);
  }

  return <details>
    <summary>Related exams and collections</summary>
    <div className="books-form">
      <button type="button" onClick={loadExams} disabled={busy}>{busy ? 'Loading…' : 'Load published practice exams'}</button>
      {catalog && <label>Filter practice exams<input value={query} onChange={event => setQuery(event.target.value)} /></label>}
      {!!matches?.length && <ul>{matches.map(row => <li key={row.kind + ':' + row.slug}>
        {row.title} <button type="button" disabled={exams.length >= 12}
          onClick={() => update('relatedExams', [...exams, row])}>Link {row.kind === 'mock' ? 'mock test' : 'quiz'}</button>
      </li>)}</ul>}
      {!!exams.length && <ul aria-label="Related practice exams">{exams.map(row => <li key={row.kind + ':' + row.slug}>
        {row.title} <button type="button" onClick={() => update('relatedExams', exams.filter(item => item !== row))}>Remove exam link</button>
      </li>)}</ul>}
      <label>Published collection URL slug<input value={collection} maxLength={120}
        onChange={event => setCollection(event.target.value.trim())} /></label>
      <button type="button" disabled={!slugPattern.test(collection) || collections.includes(collection) || collections.length >= 12}
        onClick={() => { update('relatedCollections', [...collections, collection]); setCollection(''); }}>Link file collection</button>
      {!!collections.length && <ul aria-label="Related file collections">{collections.map(slug => <li key={slug}>
        {slug} <button type="button" onClick={() => update('relatedCollections', collections.filter(item => item !== slug))}>Remove collection link</button>
      </li>)}</ul>}
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
