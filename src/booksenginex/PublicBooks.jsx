import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { requestBooks } from './client';
import './books.css';

const basePath = slug => '/books/' + slug;
const topicPath = (slug, unit, topic) => basePath(slug) + '/read/' + unit.id + '/' + topic.id;

export function BookBlock({ block }) {
  const { id, type, text, answer, options, correct } = block;
  if (type === 'separator') return <hr id={id} />;
  if (type === 'heading') return <h3 id={id}>{text}</h3>;
  if (type === 'code' || type === 'formula') return <pre id={id}><code>{text}</code></pre>;
  if (type === 'quote') return <blockquote id={id}>{text}</blockquote>;
  if (type === 'question' || type === 'mcq') return <section id={id} className="books-question">
    <h3>{text}</h3>
    {options && <ol type="A">{options.map((option, i) => <li key={i}>{option}</li>)}</ol>}
    <details><summary>Show answer</summary>{options && <p>Correct answer: {options[correct]}</p>}{answer && <p>{answer}</p>}</details>
  </section>;
  return <p id={id}>{text}</p>;
}

export function BookContents({ book, reading, unitId, topicId, questionId, preview = false }) {
  const { units } = book.content;
  const [search, setSearch] = useState('');
  const term = search.trim().toLocaleLowerCase();
  const unit = unitId ? units.find(item => item.id === unitId) : units[0];
  const topic = topicId ? unit?.topics.find(item => item.id === topicId) : unit?.topics[0];
  const question = questionId && topic?.blocks.find(block => block.id === questionId && ['question', 'mcq'].includes(block.type));
  useEffect(() => {
    if (question) document.getElementById(question.id)?.scrollIntoView({ block: 'center' });
  }, [question]);
  if ((unitId && !unit) || (topicId && !topic) || (questionId && !question)) return <p role="alert">This reading location could not be found.</p>;
  const topics = units.flatMap(group => group.topics.map(item => ({ group, item })));
  const matches = term && topics.flatMap(({ group, item }) => item.blocks
    .filter(block => [block.text, block.answer, ...(block.options ?? [])]
      .some(value => value?.toLocaleLowerCase().includes(term)))
    .map(block => ({ group, item, block }))).slice(0, 30);
  const current = topics.findIndex(({ item }) => item === topic);
  const next = topics[current + 1];
  const previous = topics[current - 1];
  return <div className="books-reader">
    <nav aria-label="Book contents">
      <h2>Contents</h2>
      {!preview && <div className="books-search">
        <label>Search this book<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
        {term && <ul aria-label="Book search results">{matches.length ? matches.map(({ group, item, block }) => {
          const target = topicPath(book.slug, group, item);
          return <li key={block.id}><Link onClick={() => setSearch('')} to={['question', 'mcq'].includes(block.type) ?
            target + '/' + block.id : target + '#' + block.id}>{block.text?.slice(0, 105) || item.title}</Link></li>;
        }) : <li>No matches</li>}</ul>}
      </div>}
      {units.map(group => <section key={group.id}>
        <strong>{group.title}</strong>
        <ul>{group.topics.map(item => <li key={item.id}>
          {preview ? <a href={'#' + item.id}>{item.title}</a> :
            <Link aria-current={reading && item === topic ? 'location' : undefined} to={topicPath(book.slug, group, item)}>{item.title}</Link>}
        </li>)}</ul>
      </section>)}
    </nav>
    {reading && <article className="books-reading" key={topic?.id}>
      {preview ? topics.map(({ item }) => <section id={item.id} key={item.id}>
        <h2>{item.title}</h2>{item.blocks.map(block => <BookBlock key={block.id} block={block} />)}
      </section>) : topic ? <>
        <p>{unit.title}</p><h2>{topic.title}</h2>
        {topic.blocks.map(block => <BookBlock key={block.id} block={block} />)}
        <div className="books-actions">
          {previous && <Link to={topicPath(book.slug, previous.group, previous.item)}>Previous topic</Link>}
          {next && <Link to={topicPath(book.slug, next.group, next.item)}>Next topic</Link>}
        </div>
      </> : <p>This book has no topics yet.</p>}
    </article>}
  </div>;
}

export default function PublicBooks({ reading = false }) {
  const { bookSlug, unitId, topicId, questionId } = useParams();
  const { hash } = useLocation();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    requestBooks(bookSlug ? 'book' : 'catalog', {
      params: bookSlug ? { slug: bookSlug } : {}, signal: controller.signal,
    }).then(setResult).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [bookSlug]);

  async function loadMore() {
    setMore(true);
    setError('');
    try {
      const page = await requestBooks('catalog', { params: { after: result.next } });
      setResult(current => current?.books ? { ...page, books: [...current.books, ...page.books] } : current);
    } catch (error) { setError(error.message); }
    finally { setMore(false); }
  }

  const book = result?.book?.slug === bookSlug ? result?.book : null;
  useEffect(() => {
    if (reading && book && /^#[a-zA-Z0-9_-]{1,80}$/.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center' });
    }
  }, [reading, book, hash, topicId]);
  return <main className="books-shell">
    {bookSlug && <Link to={reading ? basePath(bookSlug) : '/books'}>{reading ? 'Book details' : 'Onlibry Books'}</Link>}
    <header className="books-hero"><BookOpen aria-hidden="true" />
      <h1>{book?.title || 'Onlibry Books'}</h1>
      <p>{book ? book.description : 'Explore textbooks, study notes and practice questions.'}</p>
    </header>
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Loading books…</p>}
    {result?.books && !bookSlug && <>
      {!result.books.length && <p>No books have been published yet.</p>}
      <div className="books-grid">{result.books.map(item => <article key={item.id}>
        <p>{item.category}</p><h2><Link to={basePath(item.slug)}>{item.title}</Link></h2><p>{item.description}</p>
      </article>)}</div>
      {result.next && <button type="button" disabled={more} onClick={loadMore}>Load more books</button>}
    </>}
    {book && <>
      {!reading && <Link className="books-primary" to={basePath(book.slug) + '/read'}>Start reading</Link>}
      <BookContents book={book} reading={reading} unitId={unitId} topicId={topicId} questionId={questionId} />
    </>}
  </main>;
}
