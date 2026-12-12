import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { blockTypes, bookTypes, newId, validateBook } from '../../booksenginex/content.mjs';
import { BookContents } from './PublicBooks';
import { requestBooks } from './client';
import { contentToHtml, htmlToContent } from './html';

const root = '/admin/books';
const labels = value => value.replaceAll('-', ' ');
const fields = ({ title, slug, description, category, content }) => ({ title, slug, description, category, content });

function Metadata({ value, change, creating = false }) {
  return <>
    <label>Title<input required maxLength={180} value={value.title} onChange={event => change('title', event.target.value)} /></label>
    <label>Slug<input required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" readOnly={!creating} value={value.slug} onChange={event => change('slug', event.target.value)} /></label>
    <label>Category<input maxLength={120} value={value.category} onChange={event => change('category', event.target.value)} /></label>
    <label>Description<textarea maxLength={3000} value={value.description} onChange={event => change('description', event.target.value)} /></label>
  </>;
}

function EditorList({ items, change, make, label, render }) {
  function move(from, to) {
    const updated = [...items];
    updated.splice(to, 0, updated.splice(from, 1)[0]);
    change(updated);
  }
  return <>
    {items.map((item, index) => <fieldset key={item.id}>
      <legend>{label} {index + 1}</legend>
      {render(item, replacement => change(items.map(row => row.id === item.id ? replacement : row)))}
      <div className="books-actions">
        <button type="button" disabled={!index} onClick={() => move(index, index - 1)}>Move up</button>
        <button type="button" disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>Move down</button>
        <button type="button" onClick={() => {
          if (window.confirm('Remove this ' + label.toLowerCase() + ' from the draft?')) change(items.filter(row => row.id !== item.id));
        }}>Remove {label.toLowerCase()}</button>
      </div>
    </fieldset>)}
    <button type="button" onClick={() => change([...items, { id: newId(), ...make() }])}>Add {label.toLowerCase()}</button>
  </>;
}

function BlockEditor({ block, update }) {
  return <>
    <label>Block type<select value={block.type} onChange={event => {
      const type = event.target.value;
      update({ id: block.id, type, text: block.text, ...(type === 'question' ? { answer: '' } :
        type === 'mcq' ? { options: ['', ''], correct: 0, answer: '' } : {}) });
    }}>{blockTypes.map(type => <option key={type} value={type}>{labels(type)}</option>)}</select></label>
    {block.type !== 'separator' && <label>Text<textarea value={block.text} onChange={event => update({ ...block, text: event.target.value })} /></label>}
    {block.options?.map((option, index) => <label key={index}>Choice {index + 1}<input value={option} onChange={event =>
      update({ ...block, options: block.options.map((item, i) => index === i ? event.target.value : item) })} /></label>)}
    {block.options && <>
      <label>Correct choice<select value={block.correct} onChange={event => update({ ...block, correct: Number(event.target.value) })}>
        {block.options.map((_, index) => <option key={index} value={index}>{index + 1}</option>)}
      </select></label>
      <button type="button" disabled={block.options.length >= 8} onClick={() => update({ ...block, options: [...block.options, ''] })}>Add choice</button>
    </>}
    {['question', 'mcq'].includes(block.type) && <label>Answer or explanation<textarea value={block.answer ?? ''} onChange={event => update({ ...block, answer: event.target.value })} /></label>}
  </>;
}

function Structure({ content, change }) {
  return <>
    <label>Book type<select value={content.bookType} onChange={event => change({ ...content, bookType: event.target.value })}>
      {bookTypes.map(type => <option key={type} value={type}>{labels(type)}</option>)}
    </select></label>
    <EditorList items={content.units} change={units => change({ ...content, units })} label="Unit"
      make={() => ({ title: 'New unit', topics: [] })} render={(unit, updateUnit) => <>
        <label>Unit title<input value={unit.title} onChange={event => updateUnit({ ...unit, title: event.target.value })} /></label>
        <EditorList items={unit.topics} change={topics => updateUnit({ ...unit, topics })} label="Topic"
          make={() => ({ title: 'New topic', blocks: [] })} render={(topic, updateTopic) => <>
            <label>Topic title<input value={topic.title} onChange={event => updateTopic({ ...topic, title: event.target.value })} /></label>
            <EditorList items={topic.blocks} change={blocks => updateTopic({ ...topic, blocks })} label="Block"
              make={() => ({ type: 'paragraph', text: '' })} render={(block, update) => <BlockEditor block={block} update={update} />} />
          </>} />
      </>} />
  </>;
}

function CreateBook({ user }) {
  const navigate = useNavigate();
  const [book, setBook] = useState({ title: '', slug: '', description: '', category: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="books-form" onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { id } = await requestBooks('create', { body: book, user });
      navigate(root + '/' + id + '/edit', { replace: true });
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }}>
    <Metadata value={book} change={(key, value) => setBook({ ...book, [key]: value })} creating />
    <button disabled={busy}>Create draft</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

function DraftEditor({ initial, user }) {
  const [book, setBook] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [mode, setMode] = useState('visual');
  const [source, setSource] = useState('');
  const [sourceChanged, setSourceChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState(null);
  const dirty = book !== saved || sourceChanged;
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function edit(key, value) { setBook(current => ({ ...current, [key]: value })); }
  function parsedSource() {
    const content = mode === 'html' ? htmlToContent(source) : JSON.parse(source);
    validateBook({ ...fields(book), content });
    return content;
  }
  function switchMode(next) {
    if (next === mode) return;
    setError('');
    try {
      const content = sourceChanged ? parsedSource() : book.content;
      if (sourceChanged) edit('content', content);
      setSourceChanged(false);
      if (next === 'json') setSource(JSON.stringify(content, null, 2));
      if (next === 'html') setSource(contentToHtml(content));
      setMode(next);
    } catch (error) { setError(error.message); }
  }
  async function run(action, extra = {}) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action === 'versions') {
        const page = await requestBooks(action, { user, params: { id: saved.id, ...extra } });
        setHistory(current => extra.before ? { ...page, versions: [...current.versions, ...page.versions] } : page);
        return;
      }
      const body = { id: saved.id, revision: saved.revision, ...extra };
      if (action === 'save') body.book = { ...fields(book), content: sourceChanged ? parsedSource() : book.content };
      await requestBooks(action, { body, user });
      const { book: updated } = await requestBooks('draft', { params: { id: saved.id }, user });
      setBook(updated);
      setSaved(updated);
      setSource(mode === 'html' ? contentToHtml(updated.content) : JSON.stringify(updated.content, null, 2));
      setSourceChanged(false);
      if (action === 'publish') setHistory(null);
      setNotice({ save: 'Draft saved', publish: 'Book published', restore: 'Version copied to draft', status: 'Status updated' }[action]);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  const statusAction = { draft: ['archived', 'Archive'], published: ['unpublished', 'Unpublish'],
    unpublished: ['archived', 'Archive'], archived: [saved.published_version ? 'unpublished' : 'draft', 'Restore archived book'] }[saved.status];

  return <>
    <h2>{saved.title}</h2>
    <p>Status: {saved.status}{saved.published_version ? ' · Version ' + saved.published_version : ''}</p>
    <fieldset disabled={busy} className="books-form">
      <div className="books-actions">
        <button aria-pressed={mode === 'visual'} onClick={() => switchMode('visual')}>Visual Editor</button>
        <button aria-pressed={mode === 'json'} onClick={() => switchMode('json')}>JSON Editor</button>
        <button aria-pressed={mode === 'html'} onClick={() => switchMode('html')}>HTML Editor</button>
        <button aria-pressed={mode === 'preview'} onClick={() => switchMode('preview')}>Draft preview</button>
        <button disabled={!dirty} onClick={() => run('save')}>Save draft</button>
        <button disabled={dirty || saved.status === 'archived'} onClick={() => run('publish')}>Publish saved draft</button>
        <button disabled={dirty} onClick={() => {
          if (window.confirm(statusAction[1] + '?')) run('status', { status: statusAction[0] });
        }}>{statusAction[1]}</button>
        <button onClick={() => run('versions')}>Version history</button>
      </div>
      {dirty && <p>Unsaved edits</p>}
      {busy && <p role="status">Working…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {history && <section><h3>Version history</h3>
        {!history.versions.length && <p>No publications yet.</p>}
        {history.versions.map(item => <div key={item.version} className="books-actions">
          <span>Version {item.version} · {item.title} · {item.published_at} UTC</span>
          <button disabled={dirty} onClick={() => {
            if (window.confirm('Replace the draft with version ' + item.version + '?')) run('restore', { version: item.version });
          }}>Copy to draft</button>
        </div>)}
        {history.next && <button onClick={() => run('versions', { before: history.next })}>Older versions</button>}
      </section>}
      {mode !== 'preview' && <Metadata value={book} change={edit} />}
      {mode === 'visual' && <Structure content={book.content} change={content => edit('content', content)} />}
      {['json', 'html'].includes(mode) && <label>{mode === 'json' ? 'Canonical content JSON' : 'Structured book HTML'}
        <textarea className="books-json" spellCheck={false} value={source}
          onChange={event => { setSource(event.target.value); setSourceChanged(true); }} /></label>}
      {mode === 'preview' && <BookContents book={book} reading preview />}
    </fieldset>
  </>;
}

function AdminList({ user }) {
  const [result, setResult] = useState({ books: [], next: null });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    requestBooks('list', { user, signal: controller.signal }).then(setResult).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [user]);
  return <>
    <Link className="books-primary" to={root + '/create'}>Create book</Link>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Loading books…</p>}
    {!busy && !error && !result.books.length && <p>No books yet.</p>}
    <div className="books-grid">{result.books.map(book => <article key={book.id}>
      <h2><Link to={root + '/' + book.id + '/edit'}>{book.title}</Link></h2>
      <p>{book.status} · {book.slug}</p>
    </article>)}</div>
    {result.next && <button disabled={busy} onClick={async () => {
      setBusy(true);
      setError('');
      try {
        const page = await requestBooks('list', { user, params: { after: result.next } });
        setResult({ ...page, books: [...result.books, ...page.books.filter(book => !result.books.some(item => item.id === book.id))] });
      } catch (error) { setError(error.message); }
      finally { setBusy(false); }
    }}>Load more books</button>}
  </>;
}

export default function BookAdmin({ create = false }) {
  const { user } = useAuth();
  const { bookId } = useParams();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!bookId || !user) return;
    const controller = new AbortController();
    setError('');
    requestBooks('draft', { params: { id: bookId }, user, signal: controller.signal }).then(data => setDraft(data.book)).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [bookId, user]);
  return <main className="books-shell">
    <h1>BookAdminX</h1>
    {(bookId || create) && <p><Link to={root}>All books</Link></p>}
    {error && <p role="alert">{error}</p>}
    {user && (create ? <CreateBook user={user} /> : bookId ?
      draft?.id === bookId ? <DraftEditor key={bookId} initial={draft} user={user} /> :
        !error && <p role="status">Loading draft…</p> : <AdminList user={user} />)}
  </main>;
}
