import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import BookBlock from './BookBlock';
import BookPdfDownload from './BookPdfDownload';
import OfflineBookDownload from './OfflineBookDownload';
import BookIssueReport from './BookIssueReport';
import ReaderSettings from './ReaderSettings';
import { useBookProgress } from './progress';
import { useAuth } from '../contexts/AuthContext';
import { requestBooks } from './client';
import { createSubscriptionOrder, verifySubscriptionPayment } from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import { useAdsConfig } from '../adsmanagerx/context/AdsContext';
import DisplayAd from '../adsmanagerx/components/DisplayAd';
import SurfaceAd from '../adsmanagerx/components/SurfaceAd';
import { createReaderIndex, searchBookIndex } from '../../booksenginex/reader-index.mjs';
import { offlineBookPath } from './offline-storage';
import { matchingHighlights, maxHighlights } from '../../booksenginex/highlights.mjs';
import { readerSelection } from './reader-highlights';
import { useMeaningfulActivity } from '../algorithmx/activity';
import './books.css';

const basePath = slug => '/books/' + slug;
const topicPath = (slug, unit, topic) => basePath(slug) + '/read/' + unit.id + '/' + topic.id;

function BookReferences({ settings }) {
  const exams = settings?.relatedExams ?? [];
  const collections = settings?.relatedCollections ?? [];
  if (!exams.length && !collections.length) return null;
  return <section aria-label="Related resources">
    <h2>Related resources</h2>
    <ul>
      {exams.map(exam => <li key={exam.kind + ':' + exam.slug}>
        <Link to={(exam.kind === 'mock' ? '/mock-test/' : '/quiz/') + encodeURIComponent(exam.slug)}>{exam.title}</Link>
      </li>)}
      {collections.map(slug => <li key={slug}><Link to={'/files/collections/' + slug}>{slug.replaceAll('-', ' ')}</Link></li>)}
    </ul>
  </section>;
}

export function BookContents(props) {
  const session = useAuth();
  return <ReaderContents {...props} session={session} />;
}

export function ReaderContents({ book, reading, unitId, topicId, questionId, hash, preview = false, previewUser, onReload, session, offlineAssets }) {
  const { units } = book.content;
  const { user, loading } = session;
  const [search, setSearch] = useState('');
  const [readingMode, setReadingMode] = useState('read');
  const [topicResult, setTopicResult] = useState(null);
  const [searchResult, setSearchResult] = useState(null);
  const [selection, setSelection] = useState(null);
  const article = useRef(null);
  const term = search.trim();
  const offlineIndex = useMemo(() => offlineAssets ? createReaderIndex(book.content).search : null, [offlineAssets, book]);
  const locationFor = (group, item, question) => offlineAssets
    ? offlineBookPath(book.slug, group.id, item.id, question)
    : topicPath(book.slug, group, item) + (question ? '/' + question : '');
  const unit = unitId ? units.find(item => item.id === unitId) : units[0];
  const topic = topicId ? unit?.topics.find(item => item.id === topicId) : unit?.topics[0];
  const topicKey = reading && !preview && topic && !topic.blocks ? String(book.version) + ':' + topic.id : null;
  const currentTopic = topicKey ? topicResult?.key === topicKey ? topicResult.topic : null : topic;
  const topicError = topicKey && topicResult?.key === topicKey && topicResult.error;
  useEffect(() => {
    if (!topicKey) return;
    const controller = new AbortController();
    requestBooks('topic', { user, signal: controller.signal,
      params: { slug: book.slug, version: book.version, unit: unit.id, topic: topic.id } })
      .then(data => { if (!controller.signal.aborted) setTopicResult({ key: topicKey, topic: data.topic }); })
      .catch(error => { if (!controller.signal.aborted) setTopicResult({ key: topicKey, error: error.message }); });
    return () => controller.abort();
  }, [topicKey, book.slug, book.version, user, unit?.id, topic?.id]);
  useEffect(() => {
    if (preview || offlineAssets || term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      requestBooks('search', { user, signal: controller.signal, params: { slug: book.slug, version: book.version, q: term } })
        .then(data => { if (!controller.signal.aborted) setSearchResult({ term, matches: data.results }); })
        .catch(error => { if (!controller.signal.aborted) setSearchResult({ term, error: error.message }); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [preview, offlineAssets, term, user, book.slug, book.version]);
  const owner = preview || loading ? null : user ? 'user:' + user.uid : 'guest';
  const { progress, toggle, saveNote, saveHighlights, progressReady, progressError, retrySync } = useBookProgress(owner, book, user,
    reading && currentTopic ? unit?.id : null, reading ? currentTopic?.id : null, Boolean(offlineAssets));
  const question = questionId && currentTopic?.blocks.find(block => block.id === questionId && ['question', 'mcq'].includes(block.type));
  useEffect(() => {
    if (!reading || preview || !progressReady) return;
    function onSelect() {
      const found = readerSelection(article.current);
      setSelection(found ? { ...found, topic: currentTopic?.id } : null);
    }
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, [reading, preview, progressReady, currentTopic?.id]);
  useEffect(() => {
    const blockId = question?.id || (/^#[a-zA-Z0-9_-]{1,80}$/.test(hash ?? '') ? hash.slice(1) : null);
    if (currentTopic && blockId) document.getElementById(blockId)?.scrollIntoView({ block: 'center' });
  }, [question, hash, currentTopic]);
  if ((unitId && !unit) || (topicId && !topic) || (questionId && currentTopic && !question)) {
    return <p role="alert">This reading location could not be found.</p>;
  }
  const topics = units.flatMap(group => group.topics.map(item => ({ group, item })));
  const results = offlineIndex && term.length >= 2 ? { matches: searchBookIndex(offlineIndex, term) } :
    searchResult?.term === term ? searchResult : null;
  const current = topics.findIndex(({ item }) => item === topic);
  const next = topics[current + 1];
  const previous = topics[current - 1];
  const visibleSelection = selection?.topic === currentTopic?.id && selection;
  const selectedBlock = visibleSelection && currentTopic?.blocks.find(block => block.id === visibleSelection.id);
  const passageHighlights = selectedBlock ? matchingHighlights(selectedBlock.text, progress.highlights?.[selectedBlock.id]) : [];
  const allowHighlight = selectedBlock && passageHighlights.length < maxHighlights && passageHighlights.every(range =>
    range.end <= visibleSelection.start || range.start >= visibleSelection.end);
  const lastUnit = units.find(group => group.id === progress.last?.unitId);
  const lastTopic = lastUnit?.topics.find(item => item.id === progress.last.topicId);
  return <div className="books-reader">
    <nav aria-label="Book contents">
      <h2>{book.content.settings?.contentsLabel || 'Contents'}</h2>
      {!preview && <>
        {progressReady && <div className="books-actions">
          {!reading && lastTopic && <Link to={locationFor(lastUnit, lastTopic)}>Resume reading</Link>}
          <button type="button" aria-pressed={progress.saved} onClick={() => toggle('saved')}>{progress.saved ? 'Remove saved book' : user ? 'Save book' : 'Save book on this device'}</button>
        </div>}
        {progressError && <p role="status">{progressError}</p>}
        {retrySync && <button type="button" onClick={retrySync}>Retry sync</button>}
        {progressReady && <details>
          <summary>Study overview</summary>
          <ul>
            <li>{topics.filter(({ item }) => progress.completed[item.id]).length} of {topics.length} topics completed</li>
            <li>{topics.filter(({ item }) => progress.bookmarks?.[item.id]).length} bookmarked topics</li>
            <li>{Object.keys(progress.notes ?? {}).length} personal notes</li>
            <li>{Object.values(progress.highlights ?? {}).reduce((sum, ranges) => sum + ranges.length, 0)} saved highlights</li>
          </ul>
        </details>}
      </>}
      {reading && !preview && <div className="books-actions">
        <label>Reading mode <select value={readingMode} onChange={event => setReadingMode(event.target.value)}>
          <option value="read">Read</option><option value="study">Self study</option>
          {progressReady && <option value="revision">Revise difficult questions</option>}
        </select></label>
      </div>}
      {readingMode === 'revision' && progressReady && <ul aria-label="Difficult questions">
        {topics.flatMap(({ group, item }) => (item.questions ?? item.blocks.filter(block => ['question', 'mcq'].includes(block.type)))
          .filter(block => progress.difficult?.[block.id] === true).map(block =>
          <li key={block.id}><Link to={locationFor(group, item, block.id)}>{block.text}</Link></li>))}
      </ul>}
      {!preview && <div className="books-search">
        <label>Search this book<input type="search" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} /></label>
        {term.length >= 2 && (results?.error ? <p role="alert">{results.error}</p> :
          <ul aria-label="Book search results">{results?.matches?.length ? results.matches.map(match => {
            const target = locationFor({ id: match.unitId }, { id: match.topicId }, match.question ? match.blockId : undefined);
            return <li key={match.blockId}><Link onClick={() => { setSearch(''); if (readingMode === 'revision') setReadingMode('read'); }}
              to={target + (match.question ? '' : '#' + match.blockId)}>{match.label}</Link></li>;
          }) : <li>{results ? 'No matches' : 'Searching…'}</li>}</ul>)}
      </div>}
      {units.map(group => <section key={group.id}>
        <strong>{group.title}</strong>
        {!preview && progressReady && <p>{group.topics.filter(item => progress.completed[item.id] === true).length} / {group.topics.length} completed</p>}
        <ul>{group.topics.map(item => <li key={item.id}>
          {preview ? <a href={'#' + item.id}>{item.title}</a> :
            <Link aria-current={reading && item === topic ? 'location' : undefined} to={locationFor(group, item)}>{item.title}</Link>}
          {!preview && progressReady && (progress.completed[item.id] === true ? ' / Completed' :
            progress.viewed[item.id] === true ? ' / Viewed' : '')}
          {!preview && progress.bookmarks?.[item.id] === true && ' / Bookmarked'}
        </li>)}</ul>
      </section>)}
    </nav>
    {reading && <article className="books-reading" key={topic?.id} ref={article}>
      {preview ? topics.map(({ item }) => <section id={item.id} key={item.id}>
        <h2>{item.title}</h2>{item.blocks.map(block => <BookBlock key={block.id} block={block} user={previewUser} />)}
      </section>) : currentTopic ? <>
        <p>{unit.title}</p><h2>{topic.title}</h2>
        {progressReady && <>
          {allowHighlight && <button className="books-highlight-control" type="button" onMouseDown={event => event.preventDefault()} onClick={() => {
            const { start, end, quote } = visibleSelection;
            saveHighlights(selectedBlock.id, [...passageHighlights, { start, end, quote }].sort((a,b) => a.start - b.start));
            window.getSelection()?.removeAllRanges();
          }}>Highlight selection</button>}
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
          {currentTopic.blocks.some(block => matchingHighlights(block.text ?? '', progress.highlights?.[block.id]).length > 0) &&
            <details><summary>Highlights in this topic</summary><ul>
              {currentTopic.blocks.flatMap(block => {
                const ranges = matchingHighlights(block.text ?? '', progress.highlights?.[block.id]);
                return ranges.map(range => <li key={block.id + ':' + range.start}>
                  <a href={'#' + block.id}>{range.quote}</a> <button type="button" onClick={() =>
                    saveHighlights(block.id, ranges.filter(item => item !== range))}>Remove highlight</button>
                </li>);
              })}
            </ul></details>}
        </>}
        {currentTopic.blocks.filter(block => readingMode !== 'revision' || progress.difficult?.[block.id] === true)
          .map(block => <BookBlock key={block.id} block={block} slug={book.slug} version={book.version} offlineAssets={offlineAssets}
            user={book.reading_access === 'restricted' ? user : null} studyMode={readingMode !== 'read'}
            highlights={progressReady ? progress.highlights?.[block.id] ?? [] : null}
            questionComplete={progress.questions?.[block.id] === true} toggleQuestion={progressReady ? () => toggle('questions', block.id) : null}
            difficult={progress.difficult?.[block.id] === true} toggleDifficult={progressReady ? () => toggle('difficult', block.id) : null} />)}
        {readingMode === 'revision' && !currentTopic.blocks.some(block => progress.difficult?.[block.id] === true) && <p>No difficult questions marked in this topic.</p>}
        {user && !offlineAssets && <BookIssueReport key={topic.id} user={user} book={book} unit={unit} topic={topic} />}
        <div className="books-actions">
          {previous && <Link to={locationFor(previous.group, previous.item)}>Previous topic</Link>}
          {next && <Link to={locationFor(next.group, next.item)}>Next topic</Link>}
        </div>
      </> : topicError ? <p role="alert">{topicError} <button type="button" onClick={onReload}>Reload book</button></p> :
        <p role="status">{topic ? 'Loading topic…' : 'This book has no topics yet.'}</p>}
    </article>}
  </div>;
}

export default function PublicBooks({ reading = false }) {
  const { bookSlug, unitId, topicId, questionId } = useParams();
  const { hash, search } = useLocation();
  const { user, loading } = useAuth();
  const adsConfig = useAdsConfig();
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
    requestBooks(bookSlug ? 'manifest' : savedView ? 'my-books' : 'catalog', {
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
  useMeaningfulActivity('book', reading && book?.content ? book.slug : null, 'book_read', 'books', book?.title);
  const paymentState = payment?.id === book?.id && payment?.uid === user?.uid ? payment : null;
  const readExpiry = result?.capabilities?.read?.expiresAt;
  useEffect(() => {
    if (!book?.content || book.reading_access !== 'restricted') return;
    const checkedAt = Date.now();
    const recheck = () => setRefresh(value => value + 1);
    const onFocus = () => { if (Date.now() - checkedAt >= 30000) recheck(); };
    let timer;
    function scheduleExpiry() {
      const remaining = readExpiry - Date.now();
      if (remaining <= 0) recheck();
      else timer = setTimeout(scheduleExpiry, Math.min(remaining, 2147483647));
    }
    if (readExpiry) scheduleExpiry();
    window.addEventListener('focus', onFocus);
    return () => { clearTimeout(timer); window.removeEventListener('focus', onFocus); };
  }, [book, readExpiry]);
  const reload = () => setRefresh(value => value + 1);
  return <main className="books-shell">
    <title>{book ? book.title + ' | Onlibry Books' : savedView ? 'My Books | Onlibry' : 'Onlibry Books'}</title>
    <meta name="description" content={book?.description || 'Explore textbooks, study notes and practice questions.'} />
    <link rel="canonical" href={'https://onlibry.in' + (book ? basePath(book.slug) : '/books')} />
    {(reading || savedView || (book?.reading_access === 'restricted' && !book.sample_text)) && <meta name="robots" content="noindex, follow" />}
    {book && !reading && (book.reading_access === 'free' || book.sample_text) && <script type="application/ld+json">
      {JSON.stringify({ '@context':'https://schema.org', '@type':'Book', name:book.title, description:book.description,
        url:'https://onlibry.in' + basePath(book.slug) }).replace(/</g, '\\u003c')}
    </script>}
    {bookSlug && <Link to={reading ? basePath(bookSlug) : '/books'}>{reading ? 'Book details' : 'Onlibry Books'}</Link>}
    <header className="books-hero"><BookOpen aria-hidden="true" />
      <h1>{book?.title || (savedView ? 'My Books' : 'Onlibry Books')}</h1>
      <p>{book ? book.description : 'Explore textbooks, study notes and practice questions.'}</p>
    </header>
    {!bookSlug && <nav className="books-actions" aria-label="Book library">
      <Link to="/books">Onlibry Books</Link>{user && <Link to="/books?view=saved">My Books</Link>}
      <a href={offlineBookPath()}>Offline books</a>
    </nav>}
    {!bookSlug && !savedView && <SurfaceAd placement="books_catalog" />}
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
      {!reading && book.sample_text && <section className="books-reading">
        <h2>Sample</h2><p style={{ whiteSpace: 'pre-wrap' }}>{book.sample_text}</p>
      </section>}
      {book.content && <DisplayAd placement={reading ? 'books_reader' : 'books_details'} config={adsConfig}
        access={{ loading: loading || !result.capabilities?.adsResolved, isSubscribed: result.capabilities?.ads?.allowed,
          isPaid: book.reading_access === 'restricted' }} />}
      {paymentState?.message && <p role="status">{paymentState.message}</p>}
      {user && result.capabilities?.pdf?.allowed &&
        <BookPdfDownload key={book.id + ':' + book.version + ':' + scope} book={book} user={user} />}
      {result.capabilities?.offline?.allowed &&
        <OfflineBookDownload key={book.id + ':' + book.version + ':' + scope} book={book} user={user} />}
      {book.content ? <>
        {!reading && <Link className="books-primary" to={basePath(book.slug) + '/read'}>Start reading</Link>}
        {!reading && <BookReferences settings={book.content.settings} />}
        {reading ? <ReaderSettings defaultsForBook={book.content.settings}><BookContents key={book.id + ':' + book.version + ':' + scope} book={book}
          reading unitId={unitId} topicId={topicId} questionId={questionId} hash={hash} onReload={reload} /></ReaderSettings> :
          <BookContents key={book.id + ':' + book.version + ':' + scope} book={book} reading={false} />}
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
