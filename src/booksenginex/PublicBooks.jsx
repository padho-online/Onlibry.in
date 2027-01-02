import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Ellipsis, LibraryBig, Search } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import BookBlock from './BookBlock';
import BookCard from './BookCard';
import BookPdfDownload from './BookPdfDownload';
import OfflineBookDownload from './OfflineBookDownload';
import ReadingTopic, { TopicStudyTools } from './ReadingTopic';
import ReaderErrorBoundary from './ReaderErrorBoundary';
import ReaderSettings, { useReaderPreferences } from './ReaderSettings';
import ReaderToolbar from './ReaderToolbar';
import { useBookProgress } from './progress';
import { useAuth } from '../contexts/AuthContext';
import GuestSampleLogin from '../components/GuestSampleLogin';
import { requestBooks } from './client';
import { createSubscriptionOrder, verifySubscriptionPayment } from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import { useAdsConfig } from '../adsmanagerx/context/AdsContext';
import DisplayAd from '../adsmanagerx/components/DisplayAd';
import SurfaceAd from '../adsmanagerx/components/SurfaceAd';
import { createReaderIndex, searchBookIndex } from '../../booksenginex/reader-index.mjs';
import { catalogFacets, catalogSearchFields } from '../../booksenginex/discovery.mjs';
import { offlineBookPath } from './offline-storage';
import { highlightColors, isQuestionBookmarked, matchingHighlights, maxHighlights, passageBlocks, passageText } from '../../booksenginex/highlights.mjs';
import { readerSelection } from './reader-highlights';
import { useReadingSession } from '../services/readingSession';
import '../pages/Library.css';
import './books.css';

const basePath = slug => '/books/' + slug;
function SearchHighlight({ text, query }) {
  const normalize = value => value.normalize('NFKC').toLowerCase();
  const tokens = new Set(normalize(query).match(/[\p{L}\p{N}\p{M}]+/gu) ?? []);
  return String(text ?? '').split(/([\p{L}\p{N}\p{M}]+)/gu).map((part, i) => tokens.has(normalize(part)) ? <mark key={i}>{part}</mark> : part);
}

const catalogFilterKeys = ['q', 'searchBy', 'access', 'sort', ...Object.keys(catalogFacets)];
const topicPath = (slug, unit, topic) => basePath(slug) + '/read/' + unit.id + '/' + topic.id;
const contentCounts = content => {
  const units = content?.units ?? [];
  const topics = units.flatMap(unit => unit.topics ?? []);
  return { units: units.length, topics: topics.length,
    questions: topics.reduce((total, topic) => total + (topic.questions?.length ??
      topic.blocks?.filter(block => ['question', 'mcq'].includes(block.type)).length ?? 0), 0) };
};
const priceLabel = paise => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(paise / 100);

function BookCover({ book, asset }) {
  const [failedAsset, setFailedAsset] = useState(null);
  const source = asset && '/api/books?' + new URLSearchParams({
    action: 'cover-public', slug: book.slug, version: book.version, asset,
  });
  return source && failedAsset !== source
    ? <img className="books-cover" src={source} alt="" loading="lazy" onError={() => setFailedAsset(source)} />
    : <div className="books-cover books-cover-fallback" aria-hidden="true">
      <BookOpen size={18} /><strong>{book.title}</strong><small>{book.subject || book.category || 'Onlibry Books'}</small>
    </div>;
}

function LibraryShelf({ title, children, link }) {
  const row = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const track = row.current;
    function measure() {
      const left = track.scrollLeft > 1;
      const right = track.scrollLeft + track.clientWidth < track.scrollWidth - 1;
      setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    track.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      track.removeEventListener('scroll', measure);
    };
  }, [children.length]);
  const shift = direction => row.current.scrollBy({ left: direction * row.current.clientWidth, behavior: 'smooth' });
  return <section className="books-shelf" aria-label={title}>
    <header><h2 className="library-section-heading">{title}</h2><div className="books-actions">
      {link && <Link aria-label={'See all ' + title} to={link}>See all</Link>}
      {(edges.left || edges.right) && <>
        <button type="button" disabled={!edges.left} aria-label={'Previous ' + title} onClick={() => shift(-1)}><ChevronLeft size={15} /></button>
        <button type="button" disabled={!edges.right} aria-label={'Next ' + title} onClick={() => shift(1)}><ChevronRight size={15} /></button>
      </>}
    </div></header>
    <ul className="library-rail books-shelf-row" ref={row} aria-label={title}>{children}</ul>
  </section>;
}

function BookShelf({ title, items, link }) {
  if (!items.length) return null;
  return <LibraryShelf title={title} link={link}>
    {items.map(item => <li key={item.id}><BookCard book={item} /></li>)}
  </LibraryShelf>;
}

const collectionGroupOrder = ['semester', 'academicYear', 'course', 'examination', 'subject', 'university', 'year', 'category'];

function groupCollectionBooks(books, activeField) {
  for (const field of collectionGroupOrder) {
    if (field === activeField) continue;
    const groups = new Map();
    const unclassified = [];
    for (const book of books) {
      const title = String(book[field] ?? '').trim();
      if (!title) {
        unclassified.push(book);
        continue;
      }
      const key = title.toLowerCase();
      if (!groups.has(key)) groups.set(key, { key, title, items: [] });
      groups.get(key).items.push(book);
    }
    const rows = [...groups.values()];
    // A field unique to every book would produce one shelf per book.
    if (rows.length < 2 || !rows.some(row => row.items.length > 1)) continue;
    rows.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
    if (unclassified.length) rows.push({ key: '', title: 'Other books', items: unclassified });
    return rows;
  }
  return [];
}

const collectionsPath = '/books?tab=collections';
const collectionName = slug => slug.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
const collectionSections = {
  semester: 'Semesters', course: 'Courses', examination: 'Exams', subject: 'Subjects',
  university: 'Universities', year: 'Publication years', linked: 'Linked collections',
};
const collectionPath = filters => collectionsPath + '&' + new URLSearchParams(filters);

function BookCollections({ result, section, query, error }) {
  const term = query.trim().toLowerCase();
  const shelves = Object.entries(collectionSections).flatMap(([field, title]) => {
    if (section && field !== section) return [];
    const groups = field === 'linked' ? result?.collections : result?.groups?.filter(group => group.field === field);
    const cards = (groups ?? []).flatMap(group => {
      const name = group.value ?? collectionName(group.slug);
      const type = catalogFacets[field]?.[0];
      if (term && ![name, type, title].some(text => text?.toLowerCase().includes(term))) return [];
      const filters = group.slug ? { collection: group.slug } : { [field]: group.value };
      return [<li key={name}><Link className="books-collection-card" to={collectionPath(filters)}>
        <span><LibraryBig aria-hidden="true" size={29} /></span>
        <strong>{name}</strong><small>{type && type + ' · '}{group.books} {group.books === 1 ? 'book' : 'books'}</small>
      </Link></li>];
    });
    return cards.length ? [{ field, title, cards }] : [];
  });
  return <>
    <form role="search" action="/books" method="get" className="library-search books-collection-search" key={section + query}>
      <input type="hidden" name="tab" value="collections" />
      {section && <input type="hidden" name="section" value={section} />}
      <input type="search" name="collectionSearch" maxLength={120} placeholder="Search collections"
        aria-label="Search collections" defaultValue={query} />
      <button className="books-primary">Search</button>
    </form>
    {section && <Link className="books-back-link books-collection-back" to={collectionsPath}>Browse all collections</Link>}
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">Loading collections…</p>}
    {result && !shelves.length && <p>{term ? 'No matching collections.' : 'No book collections yet.'}</p>}
    {shelves.map(({ field, title, cards }) => section || term ? <section key={field}>
      <h2 className="library-section-heading">{title}</h2>
      <ul className="books-collection-grid">{cards}</ul>
    </section> : <LibraryShelf title={title} key={field} link={collectionPath({ section: field })}>{cards}</LibraryShelf>)}
  </>;
}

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

function DetailsContents({ book, user, loading }) {
  const owner = loading ? null : user ? 'user:' + user.uid : 'guest';
  const { progress, progressReady, toggle, progressError, retrySync } = useBookProgress(owner, book, user, null, null);
  const [shareStatus, setShareStatus] = useState('');
  const units = book.content.units;
  const resumeUnit = units.find(unit => unit.id === progress.last?.unitId);
  const resumeTopic = resumeUnit?.topics.find(topic => topic.id === progress.last?.topicId);
  return <>
    <div className="books-actions">
      {progressReady && <button type="button" aria-pressed={progress.saved} onClick={() => toggle('saved')}>
        {progress.saved ? 'Remove saved book' : 'Save book'}
      </button>}
      {resumeTopic && <Link to={topicPath(book.slug, resumeUnit, resumeTopic)}>Continue reading</Link>}
      <button type="button" onClick={async () => {
        const url = new URL(basePath(book.slug), location.origin).href;
        try {
          if (navigator.share) await navigator.share({ title: book.title, url });
          else { await navigator.clipboard.writeText(url); setShareStatus('Book link copied.'); }
        } catch (problem) { if (problem.name !== 'AbortError') setShareStatus('Unable to share the book link.'); }
      }}>Share</button>
      {shareStatus && <span role="status">{shareStatus}</span>}
      {progressError && <span role="status">{progressError}</span>}
      {retrySync && <button type="button" onClick={retrySync}>Retry sync</button>}
    </div>
    <h2>Table of contents</h2>
    {units.map((unit, index) => <details key={unit.id} open={index === 0 || undefined}>
      <summary>{unit.number ? unit.number + ' · ' : ''}{unit.title}</summary>
      <ul>{unit.topics.map(topic => <li key={topic.id}><Link to={topicPath(book.slug, unit, topic)}>{topic.title}</Link></li>)}</ul>
    </details>)}
  </>;
}

export function ReaderContents({ book, reading, unitId, topicId, questionId, hash, preview = false, previewUser, onReload, session, offlineAssets, dedicated = false, extras, readerAd }) {
  const { units } = book.content;
  const { key: navigationKey } = useLocation();
  const { user, loading } = session;
  const [search, setSearch] = useState('');
  const preferences = useReaderPreferences();
  const [specialMode, setSpecialMode] = useState(null);
  const readingMode = specialMode || preferences?.flow || 'continuous';
  const setReadingMode = value => {
    if (value === 'study' || value === 'revision') setSpecialMode(value);
    else { setSpecialMode(null); preferences?.updateFlow?.(value); }
  };
  const [revisionFilter, setRevisionFilter] = useState('questionBookmarks');
  const [questionFilter, setQuestionFilter] = useState('');
  const [questionUnitFilter, setQuestionUnitFilter] = useState('all');
  const [highlightColor, setHighlightColor] = useState('yellow');
  const [noteEditor, setNoteEditor] = useState(false);
  const [navOpen, setNavOpen] = useState(() => !reading || typeof window === 'undefined' || window.innerWidth > 980);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [topicResult, setTopicResult] = useState(null);
  const [searchResult, setSearchResult] = useState(null);
  const [selection, setSelection] = useState(null);
  const [continuation, setContinuation] = useState(null);
  const [activeTopic, setActiveTopic] = useState(null);
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const lastScroll = useRef(0);
  const readingMarks = useRef(new Map());
  const prependPosition = useRef(null);
  const [earlier, setEarlier] = useState(null);
  const pendingTopic = useRef(null);
  const loadingTopicId = useRef(null);
  const loadedTopicIds = useRef(new Set());
  const article = useRef(null);
  const searchField = useRef(null);
  const frame = useRef(null);
  const canvas = useRef(null);
  const [zoom, setZoom] = useState(100);
  const [fit, setFit] = useState(false);
  useEffect(() => {
    if (!dedicated) return;
    const mobile = window.matchMedia('(max-width: 800px)');
    const close = () => { if (mobile.matches) { setNavOpen(false); setToolsOpen(false); } };
    mobile.addEventListener('change', close);
    return () => mobile.removeEventListener('change', close);
  }, [dedicated]);
  function setScale(scale, width = false) {
    const scroll = canvas.current;
    const ratio = scroll ? scroll.scrollTop / Math.max(scroll.scrollHeight - scroll.clientHeight, 1) : 0;
    setZoom(scale);
    setFit(width);
    requestAnimationFrame(() => {
      if (scroll) scroll.scrollTop = ratio * (scroll.scrollHeight - scroll.clientHeight);
    });
  }
  useEffect(() => {
    if (dedicated && canvas.current) canvas.current.scrollTop = 0;
  }, [topicId, unitId, dedicated]);
  function dismissMobilePanels() {
    if (window.matchMedia('(max-width: 800px)').matches) {
      setNavOpen(false);
      setToolsOpen(false);
    }
  }
  const term = search.trim();
  const offlineIndex = useMemo(() => offlineAssets ? createReaderIndex(book.content).search : null, [offlineAssets, book]);
  const locationFor = (group, item, question) => offlineAssets
    ? offlineBookPath(book.slug, group.id, item.id, question)
    : topicPath(book.slug, group, item) + (question ? '/' + question : '');
  const unit = (topicId && units.find(item => item.topics.some(candidate => candidate.id === topicId))) ||
    (unitId ? units.find(item => item.id === unitId) : units[0]);
  const topic = topicId ? unit?.topics.find(item => item.id === topicId) : unit?.topics[0];
  const topicKey = reading && !preview && topic && !topic.blocks ? String(book.version) + ':' + topic.id : null;
  const currentTopic = topicKey ? topicResult?.key === topicKey ? topicResult.topic : null : topic;
  const [hasOpenedTopic, setHasOpenedTopic] = useState(false);
  useEffect(() => {
    if (currentTopic) setHasOpenedTopic(true);
  }, [currentTopic]);
  useReadingSession({ type: 'book', id: reading && !preview && !loading && (currentTopic || hasOpenedTopic) ? book.slug : null,
    name: book.title, category: book.category, mode: offlineAssets ? 'offline' : 'full', owner: user?.uid });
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
  const study = useBookProgress(owner, book, user,
    reading && currentTopic ? unit?.id : null, reading ? currentTopic?.id : null, Boolean(offlineAssets));
  const { progress, toggle, saveHighlights, saveAnchoredNote, progressReady, progressError, retrySync } = study;
  const anchor = topic ? String(book.version) + ':' + topic.id : '';
  const appended = readingMode === 'continuous' && continuation?.anchor === anchor ? continuation.items : [];
  useEffect(() => {
    setContinuation(null);
    setEarlier(null);
    prependPosition.current = null;
    loadedTopicIds.current.clear();
    loadingTopicId.current = null;
    lastScroll.current = 0;
    readingMarks.current.clear();
    setToolbarHidden(false);
    setActiveTopic(null);
    setNoteEditor(false);
    setSelection(null);
    return () => {
      pendingTopic.current?.abort();
      pendingTopic.current = null;
      loadingTopicId.current = null;
    };
  }, [anchor, readingMode, user]);
  const question = questionId && currentTopic?.blocks.find(block => block.id === questionId && ['question', 'mcq'].includes(block.type));
  useEffect(() => {
    if (!reading || preview || !progressReady) return;
    function onSelect() {
      if (noteEditor && document.activeElement?.id === 'books-selection-note') return;
      const value = readerSelection(article.current);
      if (!value && noteEditor) return;
      if (value) {
        const range = window.getSelection()?.getRangeAt(0);
        const rect = range?.getBoundingClientRect();
        value.position = rect ? { top: Math.min(window.innerHeight - 52, Math.max(8, rect.top - 52)),
          left: Math.min(window.innerWidth - 300, Math.max(8, rect.left)) } : null;
      }
      setSelection(value);
      if (value) setNoteEditor(false);
    }
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, [reading, preview, progressReady, noteEditor]);
  useEffect(() => {
    const anchor = /^#([a-zA-Z0-9_-]{1,80})(?:~(\d+))?$/.exec(hash ?? '');
    const blockId = anchor?.[1] || question?.id;
    if (!currentTopic || !blockId) return;
    const target = document.getElementById(blockId);
    const answer = target?.closest('details');
    if (answer) answer.open = true;
    // Center the question heading, not the middle of a potentially very long
    // answer. The existing reader route loads the correct topic in both flows.
    if (target && question && !anchor) {
      const heading = target.querySelector(':scope > h3') || target;
      if (readingMode !== 'study' && readingMode !== 'revision') {
        const details = target.querySelector('details.books-answer');
        if (details) details.open = true;
      }
      heading.scrollIntoView({ block: 'center' });
      // Temporary navigation cue, independent of saved study highlights.
      target.setAttribute('data-reader-question-target', 'true');
      const timer = window.setTimeout(() => target.removeAttribute('data-reader-question-target'), 2500);
      return () => {
        window.clearTimeout(timer);
        target.removeAttribute('data-reader-question-target');
      };
    }
    target?.scrollIntoView({ block: 'center' });
    if (!anchor?.[2]) return;
    const passages = [...document.querySelectorAll(`[data-passage="${CSS.escape(blockId)}"]`)];
    let remaining = Number(anchor[2]);
    const passage = passages.find(item => {
      const start = Number(item.dataset.passageOffset || 0);
      const removed = [...item.querySelectorAll('[data-source-marker]')].reduce((sum, marker) => sum + Number(marker.dataset.sourceMarker || 0), 0);
      return remaining >= start && remaining <= start + item.textContent.length + removed;
    }) ?? passages[0];
    if (passage) {
      remaining -= Number(passage.dataset.passageOffset || 0);
      const walker = document.createTreeWalker(passage, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeType === Node.ELEMENT_NODE && node.hasAttribute('data-source-marker')) {
          remaining -= Number(node.dataset.sourceMarker || 0);
          continue;
        }
        if (node.nodeType !== Node.TEXT_NODE) continue;
        if (remaining <= node.textContent.length) {
          const range = document.createRange();
          range.setStart(node, remaining); range.collapse(true);
          const top = range.getBoundingClientRect().top;
          canvas.current?.scrollBy({ top: top - canvas.current.getBoundingClientRect().top - 100 });
          break;
        }
        remaining -= node.textContent.length;
      }
    }
  }, [question, hash, currentTopic, navigationKey, readingMode]);
  useEffect(() => {
    if (!dedicated || readingMode !== 'continuous' || !currentTopic || continuation?.loading || continuation?.error) return;
    const el = canvas.current;
    if (!el) return;
    const id = requestAnimationFrame(() => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 350) continueHere(true);
    });
    return () => cancelAnimationFrame(id);
  }, [dedicated, readingMode, currentTopic, continuation, earlier, anchor]);
  const topics = units.flatMap(group => group.topics.map(item => ({ group, item })));
  const results = offlineIndex && term.length >= 2 ? { matches: searchBookIndex(offlineIndex, term) } :
    searchResult?.term === term ? searchResult : null;
  const current = topics.findIndex(({ item }) => item === topic);
  const next = topics[current + 1];
  const previous = topics[current - 1];
  const more = topics[current + appended.length + 1];
  const prepended = readingMode === 'continuous' && earlier?.anchor === anchor ? earlier.items : [];
  const before = topics[current - prepended.length - 1];
  const topicOrder = new Map(topics.map(({ item }, index) => [item.id, index]));
  const visibleTopics = currentTopic ? [...new Map([...prepended, { group: unit, item: currentTopic }, ...appended]
    .map(entry => [entry.item.id, entry])).values()]
    .sort((left, right) => (topicOrder.get(left.item.id) ?? Number.MAX_SAFE_INTEGER) -
      (topicOrder.get(right.item.id) ?? Number.MAX_SAFE_INTEGER)) : [];
  const questions = topics.flatMap(({ group, item }) => (item.questions ??
    item.blocks?.filter(block => ['question', 'mcq'].includes(block.type)) ?? []).map(block => ({ group, item, block })));
  const bookmarkedQuestions = questions.filter(({ block }) => isQuestionBookmarked(progress, block.id));
  const visibleBookmarkedQuestions = bookmarkedQuestions.filter(({ group, block }) =>
    (questionUnitFilter === 'all' || group.id === questionUnitFilter) &&
    (!questionFilter.trim() || (block.text ?? '').toLocaleLowerCase().includes(questionFilter.trim().toLocaleLowerCase())));
  const blockLocation = id => topics.find(({ item }) => item.blocks?.some(block => passageBlocks(block).some(part => part.id === id)) ||
    item.highlightBlocks?.includes(id) || item.questions?.some(block => block.id === id) ||
    item.blocks?.some(block => block.id === id && ['question','mcq'].includes(block.type)));
  const savedHighlights = Object.entries(progress.highlights ?? {}).flatMap(([id, ranges]) => {
    const location = blockLocation(id);
    return location ? ranges.map(range => ({ id, ...location, range })) : [];
  });
  const savedAnchoredNotes = Object.entries(progress.anchoredNotes ?? {}).flatMap(([id, notes]) => {
    const location = blockLocation(id);
    return location ? notes.map(note => ({ id, ...location, note })) : [];
  });
  function exportStudyNotes() {
    const lines = [`# ${book.title} — Study notes`, ''];
    if (!savedHighlights.length && !savedAnchoredNotes.length && !Object.keys(progress.notes ?? {}).length) lines.push('No highlights or notes saved.');
    for (const { group, item, range } of savedHighlights) lines.push(`## Highlight (${range.color || 'yellow'})`, `${group.title} · ${item.title}`, `> ${range.quote}`, '');
    for (const { group, item, note } of savedAnchoredNotes) lines.push(`## Note`, `${group.title} · ${item.title}`, `> ${note.quote}`, '', note.note, '');
    for (const { group, item } of topics.filter(({ item }) => Object.hasOwn(progress.notes ?? {}, item.id)))
      lines.push(`## ${group.title} · ${item.title}`, progress.notes[item.id], '');
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `${book.slug}-study-notes.md`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const selectedQuestion = readingMode === 'study' && currentTopic ?
    question ?? currentTopic.blocks.find(block => ['question', 'mcq'].includes(block.type)) : null;
  const questionIndex = selectedQuestion ? questions.findIndex(({ block }) => block.id === selectedQuestion.id) : -1;
  const revisionGroups = {
    all: ['All questions', () => true],
    incomplete: ['Incomplete', ({ block }) => progress.questions?.[block.id] !== true],
    questionBookmarks: ['Bookmarked questions', ({ block }) => isQuestionBookmarked(progress, block.id)],
    bookmarks: ['Bookmarked topics', ({ item }) => progress.bookmarks?.[item.id] === true],
    recent: ['Recently read topic', ({ item }) => progress.last?.topicId === item.id],
    chapter: ['This chapter', ({ group }) => group.id === unit?.id],
    topic: ['This topic', ({ item }) => item.id === topic?.id],
  };
  const selectedTopic = selection && visibleTopics.find(({ item }) => item.id === selection.topic)?.item;
  const selectedBlock = selectedTopic?.blocks.flatMap(passageBlocks).find(block => block.id === selection.id);
  const passageHighlights = selectedBlock ? matchingHighlights(passageText(selectedBlock), progress.highlights?.[selectedBlock.id]) : [];
  const allowHighlight = selectedBlock && passageHighlights.length < maxHighlights && passageHighlights.every(range =>
    range.end <= selection.start || range.start >= selection.end);
  const lastUnit = units.find(group => group.id === progress.last?.unitId);
  const lastTopic = lastUnit?.topics.find(item => item.id === progress.last.topicId);

  async function continueHere(passive = false) {
    if (!more || pendingTopic.current || loadingTopicId.current === more.item.id || loadedTopicIds.current.has(more.item.id) || visibleTopics.some(({ item }) => item.id === more.item.id)) return;
    const controller = new AbortController();
    pendingTopic.current = controller;
    loadingTopicId.current = more.item.id;
    setContinuation({ anchor, items: appended, loading: true });
    try {
      const item = more.item.blocks ? more.item : (await requestBooks('topic', { user, signal: controller.signal,
        params: { slug: book.slug, version: book.version, unit: more.group.id, topic: more.item.id } })).topic;
      if (!controller.signal.aborted && anchor === (topic ? String(book.version) + ':' + topic.id : '')) {
        loadedTopicIds.current.add(item.id);
        setContinuation(current => {
          const existing = current?.anchor === anchor ? current.items : appended;
          return { anchor, items: existing.some(entry => entry.item.id === item.id) ? existing : [...existing, { group: more.group, item }], passive };
        });
        if (!passive) study.visit(more.group.id, item.id);
      }
    } catch (error) {
      if (!controller.signal.aborted) setContinuation({ anchor, items: appended, error: error.message });
    } finally {
      if (pendingTopic.current === controller) { pendingTopic.current = null; loadingTopicId.current = null; }
    }
  }
  async function loadEarlier() {
    if (!before || pendingTopic.current || earlier?.loading || loadingTopicId.current === before.item.id || loadedTopicIds.current.has(before.item.id) || visibleTopics.some(({ item }) => item.id === before.item.id)) return;
    const controller = new AbortController();
    pendingTopic.current = controller;
    loadingTopicId.current = before.item.id;
    setEarlier({ anchor, items: prepended, loading: true });
    try {
      const item = before.item.blocks ? before.item : (await requestBooks('topic', { user, signal: controller.signal,
        params: { slug: book.slug, version: book.version, unit: before.group.id, topic: before.item.id } })).topic;
      if (!controller.signal.aborted) {
        const node = visibleTopics[0] && article.current?.querySelector('[data-reader-topic="' + visibleTopics[0].item.id + '"]');
        prependPosition.current = node ? { id: visibleTopics[0].item.id, top: node.getBoundingClientRect().top } : null;
        loadedTopicIds.current.add(item.id);
        setEarlier(current => {
          const existing = current?.anchor === anchor ? current.items : prepended;
          return { anchor, items: existing.some(entry => entry.item.id === item.id) ? existing : [{ group: before.group, item }, ...existing] };
        });
      }
    } catch (error) {
      if (!controller.signal.aborted) setEarlier({ anchor, items: prepended, error: error.message });
    } finally { if (pendingTopic.current === controller) { pendingTopic.current = null; loadingTopicId.current = null; } }
  }
  React.useLayoutEffect(() => {
    const position = prependPosition.current;
    prependPosition.current = null;
    if (!position || !canvas.current) return;
    const node = article.current?.querySelector('[data-reader-topic="' + position.id + '"]');
    const shift = node ? node.getBoundingClientRect().top - position.top : 0;
    if (Math.abs(shift) > 0.5) canvas.current.scrollTop += shift;
    lastScroll.current = canvas.current.scrollTop;
  }, [earlier]);
  useEffect(() => {
    if (!dedicated || readingMode !== 'continuous' || !currentTopic || !before || earlier?.error || earlier?.loading || pendingTopic.current) return;
    if (canvas.current?.scrollTop < 180) loadEarlier();
  }, [anchor, currentTopic, readingMode, dedicated, earlier, continuation]);
  function measureReading(top,bottom) {
    if (!reading || preview || !progressReady || ['study','revision'].includes(readingMode)) return;
    for (const node of article.current?.querySelectorAll('[data-reader-topic]') ?? []) {
      const rect=node.getBoundingClientRect();
      if (rect.height<=0 || rect.top>=bottom || rect.bottom<=top) continue;
      const id=node.dataset.readerTopic;
      const percent=Math.min(100,Math.floor((bottom-rect.top)/rect.height*20)*5);
      if (percent>Math.max(readingMarks.current.get(id)??0,progress.reading?.[id]??0)) {
        readingMarks.current.set(id,percent);
        study.readTopic(id,percent);
      }
    }
  }
  useEffect(() => {
    if (!reading || !progressReady || !currentTopic) return;
    const measure=()=>{
      const bounds=dedicated?canvas.current?.getBoundingClientRect():null;
      measureReading(bounds?.top??0,bounds?.bottom??window.innerHeight);
    };
    const handle=requestAnimationFrame(measure);
    window.addEventListener('resize',measure);
    if (!dedicated) window.addEventListener('scroll',measure,{passive:true});
    return () => {
      cancelAnimationFrame(handle);
      window.removeEventListener('resize',measure);
      window.removeEventListener('scroll',measure);
    };
  }, [reading, progressReady, currentTopic, dedicated, readingMode, book.id, owner, zoom]);

  function observeReading(event) {
    if (!dedicated) return;
    const scroll = event.currentTarget;
    const delta = scroll.scrollTop - lastScroll.current;
    if (window.innerWidth <= 800 && !navOpen && !toolsOpen && !frame.current?.querySelector('.books-reader-bottom details[open]')) {
      if (scroll.scrollTop < 12 || delta < -3) setToolbarHidden(false);
      else if (delta > 3 && scroll.scrollTop > 24) setToolbarHidden(true);
    }
    lastScroll.current = scroll.scrollTop;
    const bounds=scroll.getBoundingClientRect();
    measureReading(bounds.top,bounds.bottom);
    if (readingMode !== 'continuous') return;
    if (scroll.scrollTop < 180 && delta < 0 && !earlier?.error) loadEarlier();
    const top = scroll.getBoundingClientRect().top + scroll.clientHeight * 0.28;
    const active = [...(article.current?.querySelectorAll('[data-reader-topic]') ?? [])].findLast(node =>
      node.getBoundingClientRect().top <= top)?.dataset.readerTopic;
    if (active && active !== activeTopic) {
      const location = visibleTopics.find(({ item }) => item.id === active);
      setActiveTopic(active);
      if (progressReady && location) study.visit(location.group.id, active);
    }
    if (!continuation?.error && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 180) continueHere(true);
  }
  if ((unitId && !unit) || (topicId && !topic) || (questionId && currentTopic && !question)) {
    return <p role="alert">This reading location could not be found.</p>;
  }
  const activeIndex = activeTopic ? topics.findIndex(({ item }) => item.id === activeTopic) : current;
  const readingPoints = topics.reduce((sum, { item }) => sum + (progress.completed[item.id] ? 100 : progress.reading?.[item.id] ?? 0), 0);
  const progressPercent = topics.length ? Math.round(readingPoints / topics.length) : 0;
  const readerNav = 'books-reader' + (navOpen ? '' : ' books-nav-collapsed') + (reading && toolsOpen ? ' books-reader-with-tools' : '');
  return <div ref={frame} className={dedicated ? 'books-document-frame' : undefined} data-toolbar-hidden={toolbarHidden && !navOpen && !toolsOpen || undefined}>
    {dedicated && <>
      <ReaderToolbar book={book} frame={frame} title={topics[activeIndex]?.item.title || topic?.title} current={activeIndex + 1} total={topics.length}
        navOpen={navOpen} toggleNav={() => { setNavOpen(!navOpen); if (!navOpen && window.innerWidth <= 800) setToolsOpen(false); }}
        toolsOpen={toolsOpen} toggleTools={() => { setToolsOpen(!toolsOpen); if (!toolsOpen && window.innerWidth <= 800) setNavOpen(false); }}
        previous={topics[activeIndex - 1] && locationFor(topics[activeIndex - 1].group, topics[activeIndex - 1].item)} next={topics[activeIndex + 1] && locationFor(topics[activeIndex + 1].group, topics[activeIndex + 1].item)}
        zoom={zoom} fit={fit} setScale={setScale} readingMode={readingMode}
        setReadingMode={value => { setReadingMode(value); if (value === 'revision') setNavOpen(true); }}
        revision={progressReady} extras={extras}
        onSearch={() => { setNavOpen(true); if (window.innerWidth <= 800) setToolsOpen(false); requestAnimationFrame(() => searchField.current?.focus()); }}
        onBookmark={currentTopic && progressReady ? () => toggle('bookmarks', currentTopic.id) : undefined}
        bookmarked={progress.bookmarks?.[currentTopic?.id] === true} />
      {progressReady && topics.length > 0 && <div className="books-canvas-progress" role="progressbar" aria-valuemin={0}
        aria-valuemax={100} aria-valuenow={progressPercent} aria-label="Book progress"><span style={{ width: progressPercent + '%' }} /></div>}
    </>}
    <div className={readerNav}>
    {dedicated && (navOpen || toolsOpen) && <button className="books-reader-scrim" aria-label="Close reader panel" onClick={dismissMobilePanels} />}
    {navOpen && <nav aria-label="Book contents">
      <h2>{book.content.settings?.contentsLabel || 'Contents'}</h2>
      <div className="books-actions">
        <button type="button" onClick={() => setNavOpen(false)}>Hide contents</button>
      </div>
      {!preview && <>
        {progressReady && !dedicated && <div className="books-actions">
          {!reading && lastTopic && <Link to={locationFor(lastUnit, lastTopic)}>Resume reading</Link>}
          <button type="button" aria-pressed={progress.saved} onClick={() => toggle('saved')}>{progress.saved ? 'Remove saved book' : user ? 'Save book' : 'Save book on this device'}</button>
        </div>}
        {progressError && <p role="status">{progressError}</p>}
        {retrySync && <button type="button" onClick={retrySync}>Retry sync</button>}
        {progressReady && !dedicated && <details>
          <summary>Study overview</summary>
          <ul>
            <li>{topics.filter(({ item }) => progress.completed[item.id]).length} of {topics.length} topics completed</li>
            <li>{topics.filter(({ item }) => progress.bookmarks?.[item.id]).length} bookmarked topics</li>
            <li>{Object.keys(progress.notes ?? {}).length} personal notes</li>
            <li>{Object.values(progress.highlights ?? {}).reduce((sum, ranges) => sum + ranges.length, 0)} saved highlights</li>
          </ul>
        </details>}
      </>}
      {reading && !preview && !dedicated && <div className="books-actions">
        <label>Reading mode <select value={readingMode} onChange={event => setReadingMode(event.target.value)}>
          <option value="read">Read</option><option value="study">Self study</option>
          <option value="continuous">Continuous reading</option>
          {progressReady && <option value="revision">Revise bookmarked questions</option>}
        </select></label>
      </div>}
      {readingMode === 'revision' && progressReady && <section aria-label="Revision centre" className="books-form">
        <label>Revision centre<select value={revisionFilter} onChange={event => setRevisionFilter(event.target.value)}>
          {Object.entries(revisionGroups).map(([id, [label, filter]]) =>
            <option value={id} key={id}>{label} ({questions.filter(filter).length})</option>)}
        </select></label>
        <ul>{questions.filter(revisionGroups[revisionFilter][1]).map(({ group, item, block }) =>
          <li key={block.id}><Link onClick={dedicated ? dismissMobilePanels : undefined}
            to={locationFor(group, item, block.id)}>{block.text}</Link></li>)}</ul>
      </section>}
      {!preview && <div className="books-search">
        <label>Search this book<input ref={searchField} type="search" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} /></label>
        {term.length >= 2 && (results?.error ? <p role="alert">{results.error}</p> :
          <ul aria-label="Book search results">{results?.matches?.length ? results.matches.map(match => {
            const target = locationFor({ id: match.unitId }, { id: match.topicId }, match.question ? match.blockId : undefined);
            return <li key={match.blockId}><Link onClick={() => { setSearch(''); if (readingMode === 'revision') setReadingMode('read'); if (dedicated) dismissMobilePanels(); }}
              to={target + (match.question ? '' : '#' + match.blockId)}><SearchHighlight text={match.label} query={term} />{match.snippet && <small className="books-search-snippet"><SearchHighlight text={match.snippet} query={term} /></small>}</Link></li>;
          }) : <li>{results ? 'No matches' : 'Searching…'}</li>}</ul>)}
      </div>}
      {units.map(group => <section key={group.id}>
        <strong>{group.title}</strong>
        {!preview && progressReady && <p>{group.topics.filter(item => progress.completed[item.id] === true).length} / {group.topics.length} completed</p>}
        <ul>{group.topics.map(item => <li key={item.id}>
          {preview ? <a href={'#' + item.id}>{item.title}</a> :
            <Link onClick={dedicated ? dismissMobilePanels : undefined} aria-current={reading && item.id === (activeTopic || topic?.id) ? 'location' : undefined} to={locationFor(group, item)}>{item.title}</Link>}
          {!preview && progressReady && (progress.completed[item.id] === true ? ' / Completed' :
            progress.viewed[item.id] === true ? ' / Viewed' : '')}
          {!preview && progress.bookmarks?.[item.id] === true && ' / Bookmarked'}
          {dedicated && item.questions?.length > 0 && item.id === topic?.id && <details>
            <summary>Questions</summary><ol>{item.questions.map((question, index) => <li key={question.id}>
              <Link to={locationFor(group, item, question.id)} onClick={dismissMobilePanels}>{index + 1}. {question.text}</Link>
            </li>)}</ol>
          </details>}
        </li>)}</ul>
      </section>)}
    </nav>}
    {reading && <div className={dedicated ? 'books-canvas-scroll' : 'books-reading-column'} ref={canvas}
      onScroll={dedicated ? observeReading : undefined} data-fit={fit || undefined}>
      {dedicated && readerAd && <div className="books-reader-ad">{readerAd}</div>}
      <article className="books-reading" key={topic?.id} ref={article}
        style={dedicated ? { '--book-zoom': zoom / 100 } : undefined}>
      {!dedicated && !navOpen && <div className="books-actions"><button type="button" onClick={() => setNavOpen(true)}>Show contents</button></div>}
      {!preview && !dedicated && <div className="books-reader-controls">
        <button type="button" aria-pressed={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
          {toolsOpen ? 'Hide study tools' : 'Study tools'}</button>
        {previous && <Link className="books-pager-link" to={locationFor(previous.group, previous.item)}>← Previous</Link>}
        {next && <Link className="books-pager-link" to={locationFor(next.group, next.item)}>Next →</Link>}
      </div>}
      {!preview && !dedicated && progressReady && <div className="books-progress books-progress-inline" role="progressbar"
        aria-valuemin={0} aria-valuemax={100} aria-label="Book progress"
        aria-valuenow={progressPercent}>
        <span style={{ width: progressPercent + '%' }} />
      </div>}
      {preview ? topics.map(({ item }) => <section id={item.id} key={item.id}>
        <h2>{item.title}</h2>{item.blocks.map(block => <BookBlock key={block.id} block={block} user={previewUser} responsiveTables />)}
      </section>) : currentTopic ? <>
        {progressReady && selection && selectedBlock && <div className="books-selection-tools" role="toolbar" aria-label="Selection tools"
          style={selection.position ? { top: selection.position.top, left: selection.position.left } : undefined}
          onPointerDown={event => { if (!event.target.closest('form')) event.preventDefault(); }}>
          <select aria-label="Highlight colour" value={highlightColor} onChange={event => setHighlightColor(event.target.value)}>
            {highlightColors.map(color => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}
          </select>
          <button type="button" disabled={!allowHighlight} onClick={() => {
            const { start, end, quote } = selection;
            saveHighlights(selectedBlock.id, [...passageHighlights, { start, end, quote, color: highlightColor }].sort((a,b) => a.start - b.start));
            window.getSelection()?.removeAllRanges(); setSelection(null);
          }}>Highlight</button>
          <button type="button" onClick={() => setNoteEditor(current => !current)}>Add note</button>
          {noteEditor && <form onSubmit={event => {
            event.preventDefault();
            const note = new FormData(event.currentTarget).get('note');
            saveAnchoredNote(selectedBlock.id, selection, String(note ?? ''));
            setNoteEditor(false); window.getSelection()?.removeAllRanges(); setSelection(null);
          }}><label className="books-sr-only" htmlFor="books-selection-note">Personal note</label>
            <textarea id="books-selection-note" name="note" maxLength={4000} required placeholder="Write a note…" />
            <button type="submit">Save note</button>
          </form>}
        </div>}
        {dedicated && readingMode === 'study' && <nav className="books-practice-navigation" aria-label="Question practice">
          {questionIndex >= 0 ? <><span>Question {questionIndex + 1} of {questions.length}</span>
            {[['Previous question', questions[questionIndex - 1]], ['Next question', questions[questionIndex + 1]]].map(([label, target]) =>
              target && <Link key={label} to={locationFor(target.group, target.item, target.block.id)}>{label}</Link>)}</> :
            questions.length > 0 && <Link to={locationFor(questions[0].group, questions[0].item, questions[0].block.id)}>Open first practice question</Link>}
        </nav>}
        {readingMode === 'continuous' && before && <div className="books-earlier"><button type="button" disabled={earlier?.loading} onClick={loadEarlier}>{earlier?.loading ? 'Loading previous topic…' : 'Load previous topic'}</button>{earlier?.error && <p role="alert">{earlier.error}</p>}</div>}
        {visibleTopics.map(({ group, item }) => <ReaderErrorBoundary key={item.id}
          message={'Could not display ' + item.title + '.'}>
          <ReadingTopic book={book} group={group} topic={item}
            study={study} user={user} offlineAssets={offlineAssets} mode={readingMode} dedicated={dedicated}
            selectedQuestion={dedicated ? selectedQuestion?.id : undefined} revisionQuestion={dedicated ? question?.id : undefined}
            forceAnswerQuestion={dedicated ? question?.id : undefined}
            questionLinkFor={({ unitId, topicId, questionId }) => locationFor({ id: unitId }, { id: topicId }, questionId)} />
        </ReaderErrorBoundary>)}
        <div className="books-actions">
          {readingMode === 'continuous' ? <>
            {more && <button type="button" onClick={() => continueHere()} disabled={continuation?.anchor === anchor && continuation.loading}>
              {continuation?.anchor === anchor && continuation.loading ? 'Loading topic…' : 'Continue with ' + more.item.title}
            </button>}
            {continuation?.anchor === anchor && continuation.error && <p role="alert">{continuation.error}</p>}
          </> : <>
            {previous && <Link to={locationFor(previous.group, previous.item)}>Previous topic</Link>}
            {next && <Link to={locationFor(next.group, next.item)}>Next topic</Link>}
          </>}
        </div>
      </> : topicError ? <p role="alert">{topicError} <button type="button" onClick={onReload}>Reload book</button></p> :
        <p role="status">{topic ? 'Loading topic…' : 'This book has no topics yet.'}</p>}
    </article></div>}
    {reading && !preview && toolsOpen && <aside className="books-study-panel" aria-label="Study tools">
      <div className="books-actions"><strong>Study tools</strong>
        {dedicated && <button type="button" onClick={() => setToolsOpen(false)}>Close study tools</button>}
      </div>
      {progressReady && <>
        <h2>Progress</h2>
        <p>{topics.filter(({ item }) => progress.completed[item.id]).length} of {topics.length} topics completed</p>
        <div className="books-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100}
          aria-label="Book progress" aria-valuenow={progressPercent}>
          <span style={{ width: progressPercent + '%' }} />
        </div>
        <button type="button" onClick={exportStudyNotes}>Export highlights and notes</button>
        <section aria-label="Bookmarks">
          <h2>Bookmarks</h2>
          <ul>{!topics.filter(({ item }) => progress.bookmarks?.[item.id]).length && <li>No bookmarked reading positions.</li>}
            {topics.filter(({ item }) => progress.bookmarks?.[item.id]).map(({ group, item }) =>
              <li key={item.id}><Link to={locationFor(group, item)}>{group.title} · {item.title}</Link></li>)}</ul>
        </section>
        <section aria-label="Bookmarked Questions" className="books-question-bookmarks">
          <h2>Bookmarked Questions <span>({bookmarkedQuestions.length})</span></h2>
          <label>Search questions<input type="search" value={questionFilter} onChange={event => setQuestionFilter(event.target.value)} /></label>
          <label>Unit or chapter<select value={questionUnitFilter} onChange={event => setQuestionUnitFilter(event.target.value)}>
            <option value="all">All units</option>{units.map(group => <option key={group.id} value={group.id}>{group.title}</option>)}
          </select></label>
          {!bookmarkedQuestions.length ? <p>No bookmarked questions yet. Bookmark a question while reading to find it here.</p> :
            !visibleBookmarkedQuestions.length ? <p>No bookmarked questions match these filters.</p> :
              <ul>{visibleBookmarkedQuestions.map(({ group, item, block }) => {
                const siblings = item.questions ?? item.blocks?.filter(part => ['question','mcq'].includes(part.type)) ?? [];
                const number = siblings.findIndex(part => part.id === block.id) + 1;
                return <li key={block.id}>
                  <Link onClick={dedicated ? dismissMobilePanels : undefined} to={locationFor(group, item, block.id)}>
                    {item.title} · Q{block.questionMeta?.number || number}: {block.text}
                  </Link>
                  <small>{book.title} · {group.title} · {item.title}</small>
                  <button type="button" aria-label="Remove question bookmark" onClick={() => study.setQuestionBookmark(block.id, false)}>Remove bookmark</button>
                </li>;
              })}</ul>}
        </section>
        <section aria-label="Highlights"><h2>Highlights <span>({savedHighlights.length})</span></h2>
          {!savedHighlights.length ? <p>No saved highlights.</p> : <ul>{savedHighlights.map(({ id, group, item, range }) => {
            const isQuestion = questions.some(question => question.block.id === id);
            const destination = locationFor(group, item, isQuestion ? id : undefined) + `#${id}~${range.start}`;
            return <li key={id + ':' + range.start}>
              <Link onClick={dedicated ? dismissMobilePanels : undefined} to={destination}>{range.quote}</Link>
              <small>{book.title} · {group.title} · {item.title}</small>
              <label>Colour<select aria-label="Highlight colour" value={range.color || 'yellow'} onChange={event =>
                study.saveHighlights(id, progress.highlights[id].map(mark => mark.start === range.start ? { ...mark, color: event.target.value } : mark))}>
                {highlightColors.map(color => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}
              </select></label>
              <button type="button" onClick={() => study.saveHighlights(id, progress.highlights[id].filter(mark => mark.start !== range.start))}>Delete highlight</button>
            </li>;
          })}</ul>}
        </section>
        <section aria-label="Notes"><h2>Notes <span>({savedAnchoredNotes.length + Object.keys(progress.notes ?? {}).length})</span></h2>
          {!savedAnchoredNotes.length && !Object.keys(progress.notes ?? {}).length ? <p>No personal notes.</p> : <ul>
            {topics.filter(({ item }) => Object.hasOwn(progress.notes ?? {}, item.id)).map(({ group, item }) => <li key={'topic-note-' + item.id}>
              <Link onClick={dedicated ? dismissMobilePanels : undefined} to={locationFor(group, item)}>{group.title} · {item.title}</Link>
              <form onSubmit={event => { event.preventDefault(); study.saveNote(item.id, new FormData(event.currentTarget).get('note')); }}>
                <textarea aria-label={'Note for ' + item.title} name="note" maxLength={4000} defaultValue={progress.notes[item.id]} />
                <button type="submit">Save note</button><button type="button" onClick={() => study.saveNote(item.id, '')}>Delete note</button>
              </form>
            </li>)}
            {savedAnchoredNotes.map(({ id, group, item, note }) => {
              const isQuestion = questions.some(question => question.block.id === id);
              const destination = locationFor(group, item, isQuestion ? id : undefined) + `#${id}~${note.start}`;
              const anchor = { start: note.start, end: note.end, quote: note.quote };
              return <li key={`${id}:${note.start}:${note.end}`}>
                <Link onClick={dedicated ? dismissMobilePanels : undefined} to={destination}>{note.quote}</Link>
                <small>{book.title} · {group.title} · {item.title}</small>
                <form onSubmit={event => { event.preventDefault(); study.saveAnchoredNote(id, anchor, String(new FormData(event.currentTarget).get('note') ?? '')); }}>
                  <textarea aria-label={'Edit note on ' + note.quote} name="note" maxLength={4000} defaultValue={note.note} />
                  <button type="submit">Save note</button><button type="button" onClick={() => study.saveAnchoredNote(id, anchor, '')}>Delete note</button>
                </form>
              </li>;
            })}
          </ul>}
        </section>
      </>}
      <h2>This topic</h2>
      {dedicated && currentTopic && <TopicStudyTools book={book} group={unit} topic={currentTopic} user={user} study={study} />}
      <ul>
        <li>{currentTopic?.title}</li>
        {previous && <li><Link to={locationFor(previous.group, previous.item)}>← {previous.item.title}</Link></li>}
        {next && <li><Link to={locationFor(next.group, next.item)}>{next.item.title} →</Link></li>}
      </ul>
    </aside>}
    </div>
  </div>;
}

export default function PublicBooks({ reading = false }) {
  const { bookSlug, unitId, topicId, questionId } = useParams();
  const { hash, search } = useLocation();
  const { user, loading } = useAuth();
  const adsConfig = useAdsConfig();
  const params = new URLSearchParams(search);
  const libraryView = !bookSlug && ['saved', 'continue', 'completed'].includes(params.get('view')) ? params.get('view') : null;
  const savedView = Boolean(libraryView);
  const collection = params.get('collection');
  const hasFilters = catalogFilterKeys.some(key => params.has(key));
  const tab = params.get('tab') === 'collections' ? 'collections' : params.get('tab') === 'all' || hasFilters ? 'all' : 'for-you';
  const discoveryView = !bookSlug && !savedView && tab === 'for-you';
  const collectionView = !bookSlug && !savedView && tab === 'collections';
  const collectionField = collectionView && !collection
    ? Object.keys(collectionSections).find(field => field !== 'linked' && params.get(field))
    : null;
  const collectionTitle = collectionView && (collection ? collectionName(collection) : collectionField && params.get(collectionField));
  const requestedSection = params.get('section');
  const collectionSection = Object.hasOwn(collectionSections, requestedSection) ? requestedSection : '';
  const libraryTitle = 'My Books';
  const catalogFilters = useMemo(() => {
    const locationParams = new URLSearchParams(search);
    return { sort: discoveryView ? 'recent' : 'title', ...Object.fromEntries(catalogFilterKeys.flatMap(key => {
      const value = locationParams.get(key);
      return value ? [[key, value]] : [];
    })) };
  }, [search, discoveryView]);
  const filterKey = JSON.stringify([libraryView, tab, collection, collectionField, catalogFilters]);
  const filtered = Object.entries(catalogFilters).some(([key, value]) => !['sort', 'searchBy'].includes(key) && (key !== 'access' || value !== 'all'));
  const scope = savedView || bookSlug ? user?.uid : null;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [guestLimit, setGuestLimit] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [payment, setPayment] = useState(null);
  const [continueReading, setContinueReading] = useState(null);
  useEffect(() => {
    if (!discoveryView || !user) return;
    const controller = new AbortController();
    requestBooks('my-books', { params: { view: 'continue' }, user, signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setContinueReading({ user, books: data.books }); }).catch(() => {});
    return () => controller.abort();
  }, [discoveryView, user]);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    setGuestLimit(null);
    if ((savedView && !user) || (bookSlug && loading)) return () => controller.abort();
    const action = bookSlug ? 'manifest' : savedView ? 'my-books' : collectionView && !collectionField
      ? collection ? 'collection-books' : 'collections'
      : 'catalog';
    requestBooks(action, {
      params: bookSlug ? { slug: bookSlug, ...(!reading ? { details: '1' } : {}) } : savedView ? { view: libraryView } :
        action === 'collection-books' ? { collection } : action === 'collections' ? {} :
        collectionField ? { ...catalogFilters, limit: 200 } : catalogFilters,
      signal: controller.signal,
      user: savedView || bookSlug ? user : undefined,
    }).then(data => {
      if (!controller.signal.aborted) setResult({ ...data, savedView, scope, filterKey });
    }).catch(error => {
      if (!controller.signal.aborted) {
        if (error.code === 'GUEST_SAMPLE_USED') setGuestLimit(bookSlug);
        else setError(error.message);
      }
    });
    return () => controller.abort();
  }, [bookSlug, reading, savedView, libraryView, scope, user, loading, refresh, catalogFilters, filterKey, collectionView, collection, collectionField]);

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
        params: savedView ? { ...result.next, view: libraryView } :
          { ...(collectionField ? { ...catalogFilters, limit: 200 } : catalogFilters), after: result.next },
        user: savedView ? user : undefined,
      });
      setResult(current => current?.books && current.scope === scope && current.savedView === savedView && current.filterKey === filterKey
        ? { ...page, savedView, scope, filterKey, books: [...current.books, ...page.books] } : current);
    } catch (error) { setError(error.message); }
    finally { setMore(false); }
  }

  const book = result?.book && result.book.slug === bookSlug && result.scope === scope ? result.book : null;
  const metadata = book?.metadata;
  const byline = metadata && [metadata.author, metadata.publisher, metadata.edition, metadata.language, metadata.year].filter(Boolean).join(' · ');
  const classification = book && [book.category, metadata?.subcategory, metadata?.subject, metadata?.course, metadata?.university,
    metadata?.examination, metadata?.academicYear, metadata?.semester, metadata?.difficulty].filter(Boolean).join(' · ');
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
  const counts = book?.counts ?? (book?.content ? contentCounts(book.content) : null);
  if (!loading && !user && guestLimit === bookSlug && bookSlug) return <GuestSampleLogin kind="book" />;
  const collectionRows = collectionTitle && result?.books ? groupCollectionBooks(result.books, collectionField) : [];
  const listing = <>
    {savedView && !loading && !user && <p><Link to="/login">Sign in</Link> to open your book library.</p>}
    {error && <p role="alert">{error}</p>}
    {!result && !error && (!savedView || user || loading) && <p role="status">Loading books…</p>}
    {result?.books && result.savedView === savedView && result.scope === scope && result.filterKey === filterKey && (!savedView || user) && !bookSlug && <>
      {!result.books.length && <div className="books-panel"><p>{libraryView === 'continue' ? 'No books in progress.' :
        libraryView === 'completed' ? 'No completed books yet.' : savedView ? 'You have no saved books.' :
        filtered ? 'No books match these filters.' : collectionTitle ? 'No books in this collection.' : 'No books have been published yet.'}</p></div>}
      {collectionRows.length
        ? collectionRows.map(({ key, title, items }) => <BookShelf key={key} title={title} items={items} />)
        : <div className={'books-grid onlibry-book-card-grid' + (collectionTitle ? ' books-collection-book-grid' : '')}>
          {result.books.map(item => <BookCard key={item.id} book={item} />)}
        </div>}
      {result.next && <div className="books-actions"><button type="button" disabled={more} onClick={loadMore}>Load more books</button></div>}
    </>}
  </>;
  return <main className={'books-shell books-public library-surface' + (reading ? ' books-reading-page' : !bookSlug ? ' books-library-page' : '')}>
    <title>{book ? book.title + ' | Onlibry Books' : savedView ? libraryTitle + ' | Onlibry' :
      collectionTitle ? collectionTitle + ' | Onlibry Books' : 'Onlibry Books'}</title>
    <meta name="description" content={book?.description || 'Explore textbooks, study notes and practice questions.'} />
    <link rel="canonical" href={'https://onlibry.in' + (book ? basePath(book.slug) : '/books')} />
    {(reading || savedView || (!bookSlug && (filtered || collectionTitle)) || (book?.reading_access === 'restricted' && !book.sample_text)) &&
      <meta name="robots" content="noindex, follow" />}
    {book && !reading && (book.reading_access === 'free' || book.sample_text) && <script type="application/ld+json">
      {JSON.stringify({ '@context':'https://schema.org', '@type':'Book', name:book.title, description:book.description,
        url:'https://onlibry.in' + basePath(book.slug) }).replace(/</g, '\\u003c')}
    </script>}
    {bookSlug && (!reading || !book?.content) && <p className="books-actions">
      <Link className="books-back-link" to={reading ? basePath(bookSlug) : '/books'}>{reading ? '← Book details' : '← Onlibry Books'}</Link>
    </p>}
    {!bookSlug && <>
      <nav className="library-tabs books-library-tabs" aria-label={savedView ? 'My Books' : 'Books library'}>
        {savedView ? <>
          <Link to="/books">Library</Link>
          <Link to="/books?view=saved" aria-current={libraryView === 'saved' ? 'page' : undefined}>Saved</Link>
          <Link to="/books?view=continue" aria-current={libraryView === 'continue' ? 'page' : undefined}>Continue reading</Link>
          <Link to="/books?view=completed" aria-current={libraryView === 'completed' ? 'page' : undefined}>Completed</Link>
        </> : [
          ['for-you', 'For You', '/books'], ['collections', 'Collections', '/books?tab=collections'], ['all', 'All Books', '/books?tab=all'],
        ].map(([key, label, path]) => <Link to={path} key={key} aria-current={tab === key ? 'page' : undefined}>{label}</Link>)}
        <details className="books-menu books-library-menu" onClick={event => { if (event.target.closest('a')) event.currentTarget.open = false; }}>
          <summary aria-label="More library options"><Ellipsis size={20} /></summary>
          <div>{savedView ? <Link to="/my-subscriptions">Purchases and plans</Link> : <Link to="/books?view=saved">My Books</Link>}<a href={offlineBookPath()}>Offline</a></div>
        </details>
      </nav>
    </>}
    {!bookSlug && !savedView && <SurfaceAd placement="books_catalog" />}
    {book && !reading && <>
      <div className="books-detail">
        <div className="books-detail-cover"><BookCover book={book} asset={metadata?.coverAssetId} /></div>
        <div className="books-detail-main">
          <h1>{book.title}</h1>
          {metadata?.subtitle && <p className="books-byline">{metadata.subtitle}</p>}
          {byline && <p className="books-byline">{byline}</p>}
          {classification && <p className="books-classification">{classification}</p>}
          <p>{book.description}</p>
          <div className="books-detail-stats">
            {counts && <>
              <span><strong>{counts.units}</strong>Chapters</span>
              <span><strong>{counts.topics}</strong>Topics</span>
              <span><strong>{counts.questions}</strong>Questions</span>
            </>}
            <span><strong>{book.reading_access === 'free' ? 'Free' : book.pricePaise ? priceLabel(book.pricePaise) : 'Subscription'}</strong>Access</span>
          </div>
          <p>{book.reading_access === 'free' ? 'Free reading' : 'Restricted reading'}
            {book.published_at && <> · Published <time dateTime={book.published_at.slice(0, 10)}>{book.published_at.slice(0, 10)}</time></>}
          </p>
        </div>
        <aside className="books-detail-side" aria-label="Reading access">
          <span className="books-badge" data-tone={book.reading_access === 'free' ? 'free' : 'restricted'}>
            {book.reading_access === 'free' ? 'Free reading' : 'Premium access'}
          </span>
          {book.content
            ? <Link className="books-primary" to={basePath(book.slug) + '/read'}>Start reading</Link>
            : <>
              <p>Reading access is required.</p>
              {user ? <Link to="/subscriptionx">See plans and packages</Link> : <Link to="/login">Sign in to check access</Link>}
              {paymentState?.message && <p role="status">{paymentState.message}</p>}
              {user && result.capabilities?.checkoutAvailable && book.pricePaise > 0 &&
                <button type="button" disabled={paymentState?.busy} onClick={() => checkout(book)}>
                  {paymentState?.busy ? 'Opening checkout…' : 'Buy book for ' + priceLabel(book.pricePaise)}
                </button>}
            </>}
          {user && result.capabilities?.pdf?.allowed &&
            <BookPdfDownload key={book.id + ':' + book.version + ':' + scope} book={book} user={user} />}
          {result.capabilities?.offline?.allowed &&
            <OfflineBookDownload key={book.id + ':' + book.version + ':' + scope} book={book} user={user} />}
          {book.content && <BookReferences settings={book.content.settings} />}
        </aside>
      </div>
      {book.content && <section className="books-section books-detail-contents" aria-label="Inside this book">
        <DetailsContents key={book.id + ':' + book.version + ':' + scope} book={book} user={user} loading={loading} />
      </section>}
      {book.content && book.content.settings?.allowAds !== false && <DisplayAd placement="books_details" config={adsConfig}
        access={{ loading: loading || !result.capabilities?.adsResolved, isSubscribed: result.capabilities?.ads?.allowed,
          isPaid: book.reading_access === 'restricted' }} />}
      {book.sample_text && <section className="books-section books-sample">
        <h2>Sample</h2><p style={{ whiteSpace: 'pre-wrap' }}>{book.sample_text}</p>
      </section>}
    </>}
    {book && reading && <>
      {book.content ? <ReaderSettings dedicated defaultsForBook={book.content.settings}>
        <BookContents key={book.id + ':' + book.version + ':' + scope} book={book} reading dedicated
          unitId={unitId} topicId={topicId} questionId={questionId} hash={hash} onReload={reload}
          readerAd={book.content.settings?.allowAds !== false && <DisplayAd placement="books_reader" config={adsConfig}
            access={{ loading: loading || !result.capabilities?.adsResolved, isSubscribed: result.capabilities?.ads?.allowed,
              isPaid: book.reading_access === 'restricted' }} />}
          extras={<>
            <a href={offlineBookPath()}>Offline books</a>
            {user && result.capabilities?.pdf?.allowed && <BookPdfDownload book={book} user={user} />}
            {result.capabilities?.offline?.allowed && <OfflineBookDownload book={book} user={user} />}
          </>} />
      </ReaderSettings> : <div className="books-actions">
        <p>Reading access is required.</p>
        {user ? <Link to="/subscriptionx">See plans and packages</Link> : <Link to="/login">Sign in to check access</Link>}
        {user && result.capabilities?.checkoutAvailable && book.pricePaise > 0 &&
          <button type="button" disabled={paymentState?.busy} onClick={() => checkout(book)}>
            {paymentState?.busy ? 'Opening checkout…' : 'Buy book for ' + priceLabel(book.pricePaise)}
          </button>}
      </div>}
    </>}
    {!bookSlug && <section className="books-library-body">
      {!savedView && !collectionView && <form action="/books" className="books-library-search" method="get" key={filterKey}>
        <input type="hidden" name="tab" value="all" />
        <input name="q" type="search" maxLength={80} placeholder="Search books" aria-label="Search books" defaultValue={catalogFilters.q} />
        <select name="searchBy" aria-label="Search field" defaultValue={catalogFilters.searchBy ?? 'title'}>
          {Object.entries(catalogSearchFields).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <button type="submit" className="books-primary"><Search size={16} aria-hidden="true" /> Search</button>
      </form>}
      {savedView ? listing : discoveryView ? <>
        <BookShelf title="Continue reading" items={continueReading?.user === user ? continueReading?.books ?? [] : []} link="/books?view=continue" />
        {error && <p role="alert">{error}</p>}
        {!result && !error && <p role="status">Loading books…</p>}
        {result?.filterKey === filterKey && (() => {
          const inProgress = new Set(continueReading?.user === user ? continueReading?.books?.map(book => book.id) : []);
          const books = result.books.filter(book => !inProgress.has(book.id));
          const recent = books.filter(book => book.version <= 1 || !book.version).slice(0, 8);
          const updates = books.filter(book => book.version > 1).slice(0, 8);
          const featured = new Set([...recent, ...updates].map(book => book.id));
          const groups = new Map();
          for (const item of books.filter(book => !featured.has(book.id))) {
            const category = item.category || (item.reading_access === 'free' ? 'Free books' : 'Premium books');
            groups.set(category, [...(groups.get(category) ?? []), item]);
          }
          return <>
            <BookShelf title="Recently added" items={recent} link="/books?tab=all&sort=recent" />
            <BookShelf title="Recently updated" items={updates} link="/books?tab=all&sort=recent" />
            {[...groups].map(([category, items]) => <BookShelf key={category} title={category} items={items}
              link={'/books?tab=all&' + new URLSearchParams(items[0].category ? { category } : { access: items[0].reading_access })} />)}
            {!result.books.length && <p>No books have been published yet.</p>}
          </>;
        })()}
      </> : collectionView ? <>
        {collectionTitle ? <>
          <nav className="books-collection-breadcrumb" aria-label="Breadcrumb">
            <Link to="/books">Library</Link><ChevronRight size={14} aria-hidden="true" />
            <Link to={collectionsPath}>Collections</Link><ChevronRight size={14} aria-hidden="true" />
            <span aria-current="page">{collectionTitle}</span>
          </nav>
          <header className="library-header collection-hero books-collection-hero">
            <div className="collection-cover" data-kind="books"><LibraryBig size={36} aria-hidden="true" /></div>
            <div>
              {collectionField && <p>{catalogFacets[collectionField][0]}</p>}
              <h1>{collectionTitle}</h1>
            </div>
          </header>
          {collectionField && <form action="/books" className="library-search books-collection-search" role="search" method="get" key={filterKey}>
            <input type="hidden" name="tab" value="collections" />
            <input type="hidden" name={collectionField} value={collectionTitle} />
            <input name="q" type="search" maxLength={80} placeholder="Search this collection"
              aria-label="Search this collection" defaultValue={catalogFilters.q} />
            <button className="books-primary">Search</button>
          </form>}
          {listing}
        </> : <BookCollections result={result?.filterKey === filterKey ? result : null} section={collectionSection}
          query={params.get('collectionSearch') ?? ''} error={error} />}
      </> : <>
        <details className="books-library-filters" open={filtered || undefined}>
          <summary>Filters and sorting</summary>
          <form action="/books" method="get" className="books-form" key={filterKey}>
            <input type="hidden" name="tab" value="all" />
            <input type="hidden" name="q" value={catalogFilters.q ?? ''} />
            <input type="hidden" name="searchBy" value={catalogFilters.searchBy ?? 'title'} />
            <div className="books-field-grid">
              <label>Category <input name="category" maxLength={120} defaultValue={catalogFilters.category} /></label>
              <label>Reading access <select name="access" defaultValue={catalogFilters.access ?? 'all'}>
                <option value="all">All books</option><option value="free">Free</option><option value="restricted">Premium</option>
              </select></label>
              <label>Sort by <select name="sort" defaultValue={catalogFilters.sort}>
                <option value="title">Title A–Z</option><option value="recent">Newest publication</option>
              </select></label>
            </div>
            <details open={Object.keys(catalogFacets).some(field => field !== 'category' && catalogFilters[field]) || undefined}>
              <summary>More filters</summary>
              <div className="books-field-grid">
                {Object.entries(catalogFacets).filter(([field]) => field !== 'category').map(([field, [label, max]]) =>
                  <label key={field}>{label}<input name={field} maxLength={max}
                    inputMode={field === 'year' ? 'numeric' : undefined} defaultValue={catalogFilters[field]} /></label>)}
              </div>
            </details>
            <div className="books-actions"><button className="books-primary" type="submit">Apply filters</button>
              <Link to="/books?tab=all">Clear filters</Link></div>
          </form>
        </details>
        {listing}
      </>}
    </section>}
  </main>;
}
