import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import BookBlock from './BookBlock';
import ReaderSettings from './ReaderSettings';
import { useBookProgress } from './progress';
import { useAuth } from '../contexts/AuthContext';
import { requestBooks } from './client';
import { createSubscriptionOrder, verifySubscriptionPayment } from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import './books.css';

const basePath = slug => '/books/' + slug;
const topicPath = (slug, unit, topic) => basePath(slug) + '/read/' + unit.id + '/' + topic.id;

export function BookContents({ book, reading, unitId, topicId, questionId, preview = false, previewUser }) {
  const { units } = book.content;
  const { user, loading } = useAuth();
  const [search, setSearch] = useState('');
  const [readingMode, setReadingMode] = useState('read');
  const term = search.trim().toLocaleLowerCase();
  const unit = unitId ? units.find(item => item.id === unitId) : units[0];
  const topic = topicId ? unit?.topics.find(item => item.id === topicId) : unit?.topics[0];
  const owner = preview || loading ? null : user ? 'user:' + user.uid : 'guest';
  const { progress, toggle, saveNote, progressReady, progressError, retrySync } = useBookProgress(owner, book, user,
    reading ? unit?.id : null, reading ? topic?.id : null);
  const question = questionId && topic?.blocks.find(block => block.id === questionId && ['question', 'mcq'].includes(block.type));
  useEffect(() => {
    if (question) document.getElementById(question.id)?.scrollIntoView({ block: 'center' });
  }, [question]);
  if ((unitId && !unit) || (topicId && !topic) || (questionId && !question)) return <p role="alert">This reading location could not be found.</p>;
  const topics = units.flatMap(group => group.topics.map(item => ({ group, item })));
  const matches = term && topics.flatMap(({ group, item }) => item.blocks
    .filter(block => [block.text, block.answer, ...(block.options ?? []), ...(block.items ?? []), ...(block.rows?.flat() ?? [])]
      .some(value => value?.toLocaleLowerCase().includes(term)))
    .map(block => ({ group, item, block }))).slice(0, 30);
  const current = topics.findIndex(({ item }) => item === topic);
  const next = topics[current + 1];
  const previous = topics[current - 1];
  const lastUnit = units.find(group => group.id === progress.last?.unitId);
  const lastTopic = lastUnit?.topics.find(item => item.id === progress.last.topicId);
  return <div className="books-reader">
    <nav aria-label="Book contents">
      <h2>{book.content.settings?.contentsLabel || 'Contents'}</h2>
      {!preview && <>
        {progressReady && <div className="books-actions">
          {!reading && lastTopic && <Link to={topicPath(book.slug, lastUnit, lastTopic)}>Resume reading</Link>}
          <button type="button" aria-pressed={progress.saved} onClick={() => toggle('saved')}>{progress.saved ? 'Remove saved book' : user ? 'Save book' : 'Save book on this device'}</button>
        </div>}
        {progressError && <p role="status">{progressError}</p>}
        {retrySync && <button type="button" onClick={retrySync}>Retry sync</button>}
      </>}
      {reading && !preview && <div className="books-actions">
        <label>Reading mode <select value={readingMode} onChange={event => setReadingMode(event.target.value)}>
          <option value="read">Read</option><option value="study">Self study</option>
          {progressReady && <option value="revision">Revise difficult questions</option>}
        </select></label>
      </div>}
      {readingMode === 'revision' && progressReady && <ul aria-label="Difficult questions">
        {topics.flatMap(({ group, item }) => item.blocks.filter(block => progress.difficult?.[block.id] === true).map(block =>
          <li key={block.id}><Link to={topicPath(book.slug, group, item) + '/' + block.id}>{block.text}</Link></li>))}
      </ul>}
      {!preview && <div className="books-search">
        <label>Search this book<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
        {term && <ul aria-label="Book search results">{matches.length ? matches.map(({ group, item, block }) => {
          const target = topicPath(book.slug, group, item);
          return <li key={block.id}><Link onClick={() => { setSearch(''); if (readingMode === 'revision') setReadingMode('read'); }} to={['question', 'mcq'].includes(block.type) ?
            target + '/' + block.id : target + '#' + block.id}>{(['html', 'rich-text', 'svg'].includes(block.type) ? item.title : block.text?.slice(0, 105)) || item.title}</Link></li>;
        }) : <li>No matches</li>}</ul>}
      </div>}
      {units.map(group => <section key={group.id}>
        <strong>{group.title}</strong>
        {!preview && progressReady && <p>{group.topics.filter(item => progress.completed[item.id] === true).length} / {group.topics.length} completed</p>}
        <ul>{group.topics.map(item => <li key={item.id}>
          {preview ? <a href={'#' + item.id}>{item.title}</a> :
            <Link aria-current={reading && item === topic ? 'location' : undefined} to={topicPath(book.slug, group, item)}>{item.title}</Link>}
          {!preview && progressReady && (progress.completed[item.id] === true ? ' / Completed' :
            progress.viewed[item.id] === true ? ' / Viewed' : '')}
          {!preview && progress.bookmarks?.[item.id] === true && ' / Bookmarked'}
        </li>)}</ul>
      </section>)}
    </nav>
    {reading && <article className="books-reading" key={topic?.id}>
      {preview ? topics.map(({ item }) => <section id={item.id} key={item.id}>
        <h2>{item.title}</h2>{item.blocks.map(block => <BookBlock key={block.id} block={block} user={previewUser} />)}
      </section>) : topic ? <>
        <p>{unit.title}</p><h2>{topic.title}</h2>
        {progressReady && <>
          <div className="books-actions">
            <button type="button" aria-pressed={progress.completed[topic.id] === true} onClick={() => toggle('completed', topic.id)}>
              {progress.completed[topic.id] === true ? 'Mark as incomplete' : 'Mark topic complete'}
            </button>
            <button type="button" aria-pressed={progress.bookmarks?.[topic.id] === true} onClick={() => toggle('bookmarks', topic.id)}>
              {progress.bookmarks?.[topic.id] === true ? 'Remove bookmark' : 'Bookmark topic'}
            </button>
          </div>
          <details><summary>Personal topic note</summary>
            <form onSubmit={event => {
              event.preventDefault();
              saveNote(topic.id, new FormData(event.currentTarget).get('note'));
            }} className="books-form">
              <label>{user ? 'Personal note' : 'Note on this device'}<textarea name="note" maxLength={4000} defaultValue={Object.hasOwn(progress.notes ?? {}, topic.id) ? progress.notes[topic.id] : ''} /></label>
              <button type="submit">Save note</button>
            </form>
          </details>
        </>}
        {topic.blocks.filter(block => readingMode !== 'revision' || progress.difficult?.[block.id] === true)
          .map(block => <BookBlock key={block.id} block={block} slug={book.slug}
            user={book.reading_access === 'restricted' ? user : null} studyMode={readingMode !== 'read'}
            questionComplete={progress.questions?.[block.id] === true} toggleQuestion={progressReady ? () => toggle('questions', block.id) : null}
            difficult={progress.difficult?.[block.id] === true} toggleDifficult={progressReady ? () => toggle('difficult', block.id) : null} />)}
        {readingMode === 'revision' && !topic.blocks.some(block => progress.difficult?.[block.id] === true) && <p>No difficult questions marked in this topic.</p>}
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
  const { hash, search } = useLocation();
  const { user, loading } = useAuth();
  const savedView = !bookSlug && new URLSearchParams(search).get('view') === 'saved';
  const scope = savedView || bookSlug ? user?.uid : null;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [payment, setPayment] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    if ((savedView && !user) || (bookSlug && loading)) return () => controller.abort();
    requestBooks(bookSlug ? 'book' : savedView ? 'my-books' : 'catalog', {
      params: bookSlug ? { slug: bookSlug } : {}, signal: controller.signal, user: savedView || bookSlug ? user : undefined,
    }).then(data => setResult({ ...data, savedView, scope })).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [bookSlug, savedView, scope, user, loading, refresh]);

  async function checkout(book) {
    const update = (busy, message = '') => setPayment({ id: book.id, uid: user.uid, busy, message });
    update(true);
    try {
      if (!await loadRazorpayScript() || !window.Razorpay) throw Error('Could not load secure checkout');
      const order = await createSubscriptionOrder({ itemType: 'individual', resourceType: 'book', itemId: book.id });
      const razorpay = new window.Razorpay({
        key: order.keyId, order_id: order.razorpayOrderId, amount: order.amountPaise, currency: order.currency,
        name: 'Onlibry', description: order.itemName, modal: { ondismiss: () => update(false) },
        handler: async response => {
          try {
            await verifySubscriptionPayment({ orderId: order.id, razorpayPaymentId: response.razorpay_payment_id,
              razorpayOrderId: response.razorpay_order_id, razorpaySignature: response.razorpay_signature });
            update(false, 'Payment verified.');
          } catch {
            update(false, 'Payment verification is pending. Check My Plans before retrying.');
          }
          setRefresh(value => value + 1);
        },
      });
      razorpay.on('payment.failed', () => update(false, 'The payment could not be completed.'));
      razorpay.open();
    } catch (error) { update(false, error.message); }
  }

  async function loadMore() {
    setMore(true);
    setError('');
    try {
      const page = await requestBooks(savedView ? 'my-books' : 'catalog', {
        params: savedView ? result.next : { after: result.next }, user: savedView ? user : undefined,
      });
      setResult(current => current?.books && current.scope === scope && current.savedView === savedView ? { ...page, savedView, scope, books: [...current.books, ...page.books] } : current);
    } catch (error) { setError(error.message); }
    finally { setMore(false); }
  }

  const book = result?.book && result.book.slug === bookSlug && result.scope === scope ? result.book : null;
  const paymentState = payment?.id === book?.id && payment?.uid === user?.uid ? payment : null;
  const readExpiry = result?.capabilities?.read?.expiresAt;
  useEffect(() => {
    if (!book?.content || book.reading_access !== 'restricted' || !readExpiry) return;
    const delay = Math.min(2147483647, Math.max(0, readExpiry - Date.now()));
    const timer = setTimeout(() => {
      if (Date.now() >= readExpiry) setRefresh(value => value + 1);
    }, delay);
    return () => clearTimeout(timer);
  }, [book, readExpiry]);
  useEffect(() => {
    if (reading && book && /^#[a-zA-Z0-9_-]{1,80}$/.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center' });
    }
  }, [reading, book, hash, topicId]);
  return <main className="books-shell">
    {bookSlug && <Link to={reading ? basePath(bookSlug) : '/books'}>{reading ? 'Book details' : 'Onlibry Books'}</Link>}
    <header className="books-hero"><BookOpen aria-hidden="true" />
      <h1>{book?.title || (savedView ? 'My Books' : 'Onlibry Books')}</h1>
      <p>{book ? book.description : 'Explore textbooks, study notes and practice questions.'}</p>
    </header>
    {!bookSlug && <nav className="books-actions" aria-label="Book library">
      <Link to="/books">Onlibry Books</Link>{user && <Link to="/books?view=saved">My Books</Link>}
    </nav>}
    {savedView && !loading && !user && <p><Link to="/login">Sign in</Link> to open My Books.</p>}
    {error && <p role="alert">{error}</p>}
    {!result && !error && (!savedView || user || loading) && <p role="status">Loading books...</p>}
    {result?.books && result.savedView === savedView && result.scope === scope && (!savedView || user) && !bookSlug && <>
      {!result.books.length && <p>{savedView ? 'You have no saved books.' : 'No books have been published yet.'}</p>}
      <div className="books-grid">{result.books.map(item => <article key={item.id}>
        <p>{item.category}</p><h2><Link to={basePath(item.slug)}>{item.title}</Link></h2><p>{item.description}</p>
      </article>)}</div>
      {result.next && <button type="button" disabled={more} onClick={loadMore}>Load more books</button>}
    </>}
    {book && <>
      {paymentState?.message && <p role="status">{paymentState.message}</p>}
      {book.content ? <>
        {!reading && <Link className="books-primary" to={basePath(book.slug) + '/read'}>Start reading</Link>}
        {reading ? <ReaderSettings defaultsForBook={book.content.settings}><BookContents key={book.id + ':' + scope} book={book}
          reading unitId={unitId} topicId={topicId} questionId={questionId} /></ReaderSettings> :
          <BookContents key={book.id + ':' + scope} book={book} reading={false} />}
      </> : <div className="books-actions">
        <p>Reading access is required.</p>
        {user ? <Link to="/subscriptionx">See plans and packages</Link> : <Link to="/login">Sign in to check access</Link>}
        {user && result.capabilities?.checkoutAvailable && book.pricePaise > 0 &&
          <button type="button" disabled={paymentState?.busy} onClick={() => checkout(book)}>
            {paymentState?.busy ? 'Opening checkout…' : 'Buy book for ' + new Intl.NumberFormat('en-IN', {
              style: 'currency', currency: 'INR', maximumFractionDigits: 2,
            }).format(book.pricePaise / 100)}
          </button>}
      </div>}
    </>}
  </main>;
}
