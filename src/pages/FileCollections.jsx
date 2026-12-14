import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Bookmark, BookOpen, ChevronLeft, ChevronRight, ClipboardList, FileText, GraduationCap, Layers, LibraryBig, Share2, Trash2 } from 'lucide-react';
import { getUserSavedFromD1, removeSavedFileFromD1, saveFileToD1 } from '../services/d1Service';
import { logSavedFile, logSearch, syncSingleSavedFileState } from '../services/loggerService';
import './Library.css';
import { collectionsRequest } from '../services/fileCollectionsService';
import { sendToLoggerX } from '../services/loggerService';
import { useMeaningfulActivity } from '../algorithmx/activity';
import { useAuth } from '../contexts/AuthContext';
import { createSubscriptionOrder, fetchCollectionQuote, getSavedCollections, setSavedCollection, verifySubscriptionPayment } from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import { guestState, updateGuestPreferences } from '../algorithmx/guest';
import { clearDiscovery, requestAlgorithm } from '../algorithmx/service';
import { booksEnabled, requestBooks } from '../booksenginex/client';
import BookCard from '../booksenginex/BookCard';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });
const input = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const guestSavedKey = 'onlibry:collections:saved';
function readGuestSaves() {
  try { return JSON.parse(localStorage.getItem(guestSavedKey) || '[]'); }
  catch { return []; }
}

function RelatedBooks({ slug }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    requestBooks('collection-books', { params: { collection: slug }, signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setItems(data.books); }).catch(() => {});
    return () => controller.abort();
  }, [slug]);
  if (!items.length) return null;
  return <section className="space-y-2" aria-label="Books linked to this collection">
    <h2 className="library-section-heading">Books linked to this collection</h2>
    <div className="onlibry-book-card-grid">{items.map(book => <BookCard key={book.id} book={book} />)}</div>
  </section>;
}

async function loadCollection(slug, params, signal) {
  const { states, ...query } = params;
  if (query.access !== 'locked' && query.access !== 'unlocked') return collectionsRequest(slug, query, signal);
  const first = await collectionsRequest(slug, { ...query, access: '', page: 1 }, signal);
  const matching = [];
  const limit = query.page * 24;
  let data = first;
  for (let page = 1; ; page++) {
    matching.push(...data.files.filter(file => query.access === 'locked' ? states[file.id] === 'locked' :
      file.access === 'free' || ['owned','covered'].includes(states[file.id])));
    if (!data.next || matching.length > limit) break;
    data = await collectionsRequest(slug, { ...query, access: '', page: page + 1 }, signal);
  }
  return { ...first, files: matching.slice(limit - 24, limit), page: query.page, next: matching.length > limit };
}

function useCollections(slug, query) {
  const [state, setState] = useState({});
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([slug, query, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const params = JSON.parse(query);
    if (params.skip) return;
    loadCollection(slug, params, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, error });
    });
    return () => controller.abort();
  }, [key, slug, query]);
  return { ...(state.key === key ? state : {}), reload: () => setRetry(count => count + 1) };
}

function Status({ error, reload }) {
  if (!error) return <p className="p-4 text-sm text-slate-600" role="status">Loading collections…</p>;
  return <div className="rounded-lg border border-slate-200 p-4">
    <p role="alert">{error.message}</p>
    {error.status !== 404 && <button className="mt-2 font-semibold text-emerald-700" onClick={reload}>Retry</button>}
  </div>;
}

export function CollectionCover({ collection }) {
  const [failed, setFailed] = useState('');
  const category = String(collection.category || collection.name || '').toLowerCase();
  const [kind, Icon] = /exam|pyq|question paper|mock|ssc|competitive/.test(category) ? ['exam', ClipboardList] :
    /notes|study material|syllabus/.test(category) ? ['notes', Layers] :
    /book|reference|textbook/.test(category) ? ['books', BookOpen] :
    /practice|worksheet|mcq/.test(category) ? ['practice', FileText] :
    /mba|university|semester|academic|degree|college/.test(category) ? ['academic', GraduationCap] : ['general', LibraryBig];
  return <div className="collection-cover" data-kind={kind}>
    <Icon size={36} aria-hidden="true" />
    {collection.thumbnail && failed !== collection.thumbnail && <img src={collection.thumbnail} loading="lazy" alt=""
      referrerPolicy="no-referrer" onError={() => setFailed(collection.thumbnail)} />}
  </div>;
}

export function CollectionCard({ collection, onRemove, removing }) {
  return <article className="collection-card">
    <Link to={'/files/collections/' + collection.slug}
      onClick={() => sendToLoggerX('recommendation_click', 'algorithmx', {
        resource_type: 'collection', resource_id: collection.id, recommendation_source: 'library'
      })}>
      <CollectionCover collection={collection} />
      {collection.category && <p className="truncate text-xs font-medium text-slate-600">{collection.category}</p>}
      <h3 className="line-clamp-2 font-semibold" title={collection.name}>{collection.name}</h3>
      {collection.total != null && <div className="mt-auto flex flex-wrap gap-x-2 text-xs text-slate-600">
        <span>{collection.total} files</span><span>{collection.free} free</span><span>{collection.paid} paid</span>
      </div>}
      <span className="flex items-center gap-1 text-sm font-semibold text-emerald-700">Explore <ArrowRight size={14} /></span>
    </Link>
    {onRemove && <button type="button" className="collection-card-action disabled:opacity-50" disabled={removing}
      aria-label={'Remove ' + collection.name + ' from saved collections'} onClick={() => onRemove(collection)}><Trash2 size={17} /></button>}
  </article>;
}

function CollectionCarousel({ heading, items, seeAll }) {
  const listRef = useRef(null);
  const [edges, setEdges] = useState({left:false,right:false});
  useEffect(() => {
    const track = listRef.current;
    if (!track) return;
    function measure() {
      setEdges({ left:track.scrollLeft>1, right:track.scrollLeft+track.clientWidth<track.scrollWidth-1 });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    track.addEventListener('scroll',measure,{passive:true});
    measure();
    return () => { observer.disconnect(); track.removeEventListener('scroll',measure); };
  }, [items.length]);
  const move = direction => listRef.current?.scrollBy({left:direction*listRef.current.clientWidth,behavior:'smooth'});
  return <section>
    <div className="mb-2 flex items-center justify-between gap-3">
      <h2 className="library-section-heading">{heading}</h2>
      <div className="flex items-center gap-2">
        {seeAll && <Link to={seeAll} aria-label={`See all ${heading}`} className="whitespace-nowrap text-sm font-semibold text-emerald-700">See all</Link>}
        {(edges.left || edges.right) && <div className="hidden gap-1 sm:flex">
          <button disabled={!edges.left} aria-label={`Previous ${heading}`} onClick={() => move(-1)} className="rounded border p-1 disabled:opacity-30"><ChevronLeft size={15} /></button>
          <button disabled={!edges.right} aria-label={`Next ${heading}`} onClick={() => move(1)} className="rounded border p-1 disabled:opacity-30"><ChevronRight size={15} /></button>
        </div>}
      </div>
    </div>
    <ul ref={listRef} aria-label={heading} className="library-rail">
      {items.map(collection => <li key={collection.id}><CollectionCard collection={collection} /></li>)}
    </ul>
  </section>;
}

function FilesList({ files, accessStates }) {
  const location = useLocation();
  const { user } = useAuth();
  const [state, setState] = useState(null);
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState('');
  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    let current = true;
    getUserSavedFromD1(uid).then(result => {
      if (!result.success) throw new Error(result.error || 'Could not load saved files.');
      if (current) setState({ uid, ids: new Set(result.saved.map(item => item.file_id)) });
    }).catch(reason => { if (current) setError(reason.message); });
    return () => { current = false; };
  }, [uid]);
  const saved = state?.uid === uid ? state?.ids : null;
  async function toggle(file) {
    setError('');
    setSaving(file.id);
    const isSaved = saved.has(file.id);
    try {
      const result = await (isSaved ? removeSavedFileFromD1 : saveFileToD1)(uid, file.id, file.name);
      if (!result.success) throw new Error(result.error || 'Could not update this saved file.');
      setState(previous => {
        if (previous?.uid !== uid) return previous;
        const ids = new Set(previous.ids);
        if (isSaved) ids.delete(file.id);
        else ids.add(file.id);
        return { uid, ids };
      });
      const resource = { fileId: file.id, fileName: file.name, category: file.category };
      logSavedFile(resource, isSaved ? 'unsaved' : 'saved');
      syncSingleSavedFileState({ ...resource, isSaved: !isSaved });
    } catch (reason) { setError(reason.message); }
    finally { setSaving(null); }
  }
  return <>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <ul className="collection-file-list">
      {files.map(file => {
        const state = accessStates?.[file.id];
        const free = file.access === 'free' || file.price === 0;
        const status = state === 'owned' ? 'Purchased' : state === 'covered' ? 'Subscription access' :
          free ? 'Free' : file.price == null ? 'Price unavailable' : 'Paid · ' + inr.format(file.price);
        const tags = [file.category, ...String(file.tags || '').split(',').map(tag => tag.trim())].filter(Boolean);
        const path = '/viewer/' + encodeURIComponent(file.id);
        const label = 'Save ' + file.name;
        return <li key={file.id}>
          <span className="collection-file-icon"><FileText aria-hidden="true" size={19} /></span>
          <div className="min-w-0">
            <Link to={path} className="line-clamp-2 break-words text-sm font-semibold" title={file.name}>{file.name}</Link>
            {tags.length > 0 && <p className="mt-1 truncate text-xs text-slate-600" title={tags.join(' · ')}>
              {[...new Set(tags)].join(' · ')}
            </p>}
          </div>
          <div className="file-actions flex flex-wrap items-center gap-2 text-xs">
            <span className="collection-status">{status}</span>
            {uid ? <button type="button" aria-label={saved?.has(file.id) ? 'Remove ' + file.name + ' from saved files' : label}
              aria-pressed={Boolean(saved?.has(file.id))} disabled={!saved || saving !== null}
              className="rounded border border-slate-200 p-2 text-emerald-700 disabled:opacity-40" onClick={() => toggle(file)}>
              <Bookmark size={15} fill={saved?.has(file.id) ? 'currentColor' : 'none'} />
            </button> : <Link to="/login" state={{ from: { pathname: location.pathname, search: location.search } }}
              aria-label={label} className="rounded border border-slate-200 p-2 text-emerald-700"><Bookmark size={15}/></Link>}
            <Link to={path} aria-label={(free || state === 'owned' || state === 'covered' ? 'Read ' : 'View ') + file.name}
              className="rounded border border-slate-200 px-2.5 py-2 font-semibold text-emerald-700">
              {free || state === 'owned' || state === 'covered' ? 'Read' : 'View'}
            </Link>
          </div>
        </li>;
      })}
    </ul>
  </>;
}

function Pages({ page, next, onPage }) {
  if (page === 1 && !next) return null;
  return <nav aria-label="Collection pagination" className="flex items-center gap-4 text-sm">
    <button type="button" disabled={page <= 1} className="font-semibold text-emerald-700 disabled:opacity-30" onClick={() => onPage(page-1)}>Previous</button>
    <span>Page {page}</span>
    <button type="button" disabled={!next} className="font-semibold text-emerald-700 disabled:opacity-30" onClick={() => onPage(page+1)}>Next</button>
  </nav>;
}

function CollectionCommerce({ slug, onAccess }) {
  const { user, loading } = useAuth();
  const [permanentAccess, setPermanentAccess] = useState(false);
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (loading) return;
    let active = true;
    setQuote(null);
    setQuoteError('');
    fetchCollectionQuote(slug,permanentAccess).then(data => {
      if (active) {
        setQuote(data);
        onAccess({slug,uid:user?.uid,files:data.ownershipVerificationPending ? null : Object.fromEntries(data.files.map(file => [file.id,file.state]))});
      }
    }).catch(error => {
      if (active) setQuoteError(error.message);
    });
    return () => { active = false; };
  }, [slug, user?.uid, permanentAccess, loading, refresh, onAccess]);

  async function checkout() {
    if (!quote || busy || !user || !quote.available || quote.ownershipVerificationPending || !quote.quoteKey) return;
    setBusy(true);
    setPaymentMessage('');
    try {
      if (!await loadRazorpayScript() || !window.Razorpay) throw Error('Could not load secure checkout');
      const order = await createSubscriptionOrder({
        itemType:'collection',itemId:slug,quoteKey:quote.quoteKey,permanentAccess
      });
      const checkout = new window.Razorpay({
        key:order.keyId,order_id:order.razorpayOrderId,amount:order.amountPaise,currency:order.currency,
        name:'Onlibry',description:order.itemName,
        modal:{ ondismiss: () => setBusy(false) },
        theme:{ color:'#047857' },
        handler:async payment => {
          try {
            await verifySubscriptionPayment({
              orderId:order.id,razorpayPaymentId:payment.razorpay_payment_id,
              razorpayOrderId:payment.razorpay_order_id,razorpaySignature:payment.razorpay_signature
            });
            setPaymentMessage('Payment verified. Your files are unlocked.');
          } catch {
            setPaymentMessage('Payment verification is pending. Check your orders in My Plans before retrying.');
          } finally {
            setBusy(false);
            setRefresh(value => value + 1);
          }
        }
      });
      checkout.on('payment.failed', () => { setBusy(false); setPaymentMessage('The payment could not be completed.'); });
      checkout.open();
    } catch (error) {
      setBusy(false);
      setPaymentMessage(error.message);
      setRefresh(value => value + 1);
    }
  }

  if (quoteError) return <p role="alert" className="text-sm text-slate-700">{quoteError} <button className="underline" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>;
  if (!quote) return <p role="status" className="text-sm text-slate-600">Checking collection access…</p>;
  if (quote.ownershipVerificationPending) return <section className="collection-commerce">
    <div className="space-y-2">
      <h2 className="library-section-heading">Purchase verification pending</h2>
      <p role="status" className="text-sm text-slate-600">Your previous purchases are being verified. You can continue browsing this collection. Checkout is temporarily disabled to prevent duplicate purchases.</p>
      <button type="button" className="text-sm font-semibold text-emerald-700 underline" onClick={() => setRefresh(value => value + 1)}>Retry verification</button>
    </div>
  </section>;
  const total = inr.format(quote.amountPaise / 100);
  const covered = quote.files.filter(file => file.state === 'covered').length;
  const owned = quote.files.filter(file => file.state === 'owned').length;
  const unavailable = quote.files.filter(file => !file.sellable).length;
  const locked = quote.files.length - owned - covered;
  if (!locked) return <p role="status" className="rounded-xl border border-slate-200 p-4 font-semibold text-emerald-700">All priced files are unlocked.</p>;
  return <section className="collection-commerce">
    {!!quote.plans.length && <div className="space-y-2">
      <h2 className="library-section-heading">Suggested Plans</h2>
      <ul className="divide-y divide-slate-200">{quote.plans.map(plan => <li key={plan.id} className="py-2 text-sm">
        <p className="font-semibold">{plan.name} · {inr.format(plan.price)}</p>
        <p className="text-xs text-slate-600">{plan.validity} · {plan.covered} of {plan.paid} paid files ({Math.round(plan.covered * 100 / plan.paid)}%)</p>
        {plan.newlyUnlocked != null && <p className="text-xs text-slate-600">{plan.newlyUnlocked} newly unlocked</p>}
      </li>)}</ul>
      <Link to="/subscriptionx" className="text-sm font-semibold text-emerald-700">View plans</Link>
    </div>}
    <div className="space-y-2">
      <h2 className="library-section-heading">Buy All Paid Files</h2>
      <p className="text-sm text-slate-700">{quote.items.length} eligible files · {total} · Permanent reading access</p>
      {(owned > 0 || covered > 0 || unavailable > 0) && <p className="text-xs text-slate-600">
        {owned} owned · {covered} covered by active access · {unavailable} unavailable for individual sale
      </p>}
      {covered > 0 && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={permanentAccess} disabled={busy} onChange={event => setPermanentAccess(event.target.checked)} />
        Include files already covered by my active access
      </label>}
      {!!quote.items.length && <details className="text-sm"><summary>View included files</summary>
        <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5">
          {quote.items.map(item => <li key={item.id}>{item.name} · {inr.format(item.amountPaise / 100)}</li>)}
        </ul>
      </details>}
      {quote.available && quote.items.length > 0 && (user ?
        <button onClick={checkout} disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Opening checkout…' : 'Buy All Paid Files'}
        </button> :
        <Link to="/login" state={{ from:'/files/collections/' + slug }} className="text-sm font-semibold text-emerald-700">Sign in to purchase</Link>)}
      {!quote.available && <p className="text-sm text-slate-600">
        {quote.unavailableReason === 'individual_sales_disabled'
          ? 'Individual file sales are currently disabled.'
          : 'Collection checkout is temporarily paused.'}
      </p>}
      {paymentMessage && <p role="status" className="text-sm">{paymentMessage} <Link className="underline" to="/my-subscriptions">My Plans</Link></p>}
    </div>
  </section>;
}

export function CollectionsShelf({ algorithm, personalized = false, section = '', savedOnly = false, refresh = 0 }) {
  const { user, loading } = useAuth();
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [saved, setSaved] = useState(null);
  const [savedError, setSavedError] = useState(null);
  const [retry, setRetry] = useState(0);
  const [removing, setRemoving] = useState(null);
  const [removeError, setRemoveError] = useState('');
  const ranked = section === 'Recommended for you' ? algorithm?.collections : section === 'Trending collections' ? algorithm?.collectionTrending : null;
  const rankingSection = ['Recommended for you','Trending collections'].includes(section);
  const category = section && !rankingSection && section !== 'Featured collections' && section !== 'Collections' ? section : '';
  const { data, error, reload } = useCollections('', JSON.stringify({
    q: search, page, category: search ? '' : category, ids: !search && ranked?.length ? ranked.join(',') : '',
    skip:savedOnly
  }));
  useEffect(() => {
    if (!savedOnly || loading || !user) return;
    let active = true;
    setSaved(null);
    setSavedError(null);
    const load = user ? getSavedCollections({offset:(page-1)*24}) : Promise.resolve({
      collections:readGuestSaves().slice((page-1)*24,page*24),next:readGuestSaves().length>page*24
    });
    load.then(async result => {
      const ids = result.collections.map(row => row.id);
      const catalog = ids.length ? await collectionsRequest('',{ids:ids.join(',')}) : {collections:[]};
      if (active) setSaved({collections:catalog.collections,page,next:result.next});
    }).catch(reason => { if (active) setSavedError(reason); });
    return () => { active = false; };
  }, [savedOnly,user,loading,page,retry,refresh]);
  async function remove(collection) {
    setRemoving(collection.id);
    setRemoveError('');
    try {
      await setSavedCollection(collection.id, collection.slug, false);
      clearDiscovery();
      if (page > 1 && saved.collections.length === 1) setPage(page - 1);
      else setRetry(value => value + 1);
    } catch (reason) { setRemoveError(reason.message); }
    finally { setRemoving(null); }
  }
  const source = savedOnly ? saved : data;
  const groups = new Map();
  const lookup = new Map((source?.collections || []).map(collection => [collection.id,collection]));
  const hidden = new Set(user ? algorithm?.hiddenCollections || [] : guestState().hidden.map(key => key.startsWith('collection:') ? key.slice(11) : key));
  const used = new Set();
  if (personalized && !search) {
    for (const [title, ids] of [['Recommended for you',algorithm?.collections],['Trending collections',algorithm?.collectionTrending]]) {
      const items = (ids || []).filter(id => lookup.has(id) && !hidden.has(id) && !used.has(id)).map(id => lookup.get(id));
      if (items.length) groups.set(title,items);
      items.forEach(item => used.add(item.id));
    }
  }
  for (const collection of source?.collections || []) {
    if (personalized && !search && (hidden.has(collection.id) || used.has(collection.id))) continue;
    const title = savedOnly ? 'Saved collections' : search ? 'Matching collections' : collection.featured ? 'Featured collections' : collection.category || 'Collections';
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title).push(collection);
  }
  const selected = !section || search ? null : rankingSection ? (ranked || []).filter(id => lookup.has(id) && !hidden.has(id)).map(id => lookup.get(id)) :
    (source?.collections || []).filter(item => section === 'Featured collections' ? item.featured : section === 'Collections' ? !item.category && !item.featured : !item.featured);
  const changeSearch = event => {
    event.preventDefault();
    const query = draft.trim();
    setSearch(query);
    if (query) logSearch(query, null, '/files');
    setPage(1);
  };
  return <section className="min-w-0 space-y-6">
    {removeError && <p role="alert" className="text-sm text-red-700">{removeError}</p>}
    {!savedOnly && <form role="search" className="library-search max-w-2xl" onSubmit={changeSearch}>
      <input type="search" value={draft} onChange={event => setDraft(event.target.value)}
        aria-label="Search library" placeholder="Search by title, category or tag" className={input} />
      <button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Search</button>
    </form>}
    {!source ? <Status error={savedOnly ? savedError : error} reload={savedOnly ? () => setRetry(value => value + 1) : reload} /> : <>
      {savedOnly || search || selected ? <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="library-section-heading">{savedOnly ? 'Saved collections' : search ? 'Matching collections' : section}</h2>
          {section && <Link to="/files?tab=collections" className="text-sm font-semibold text-emerald-700">Browse all collections</Link>}
        </div>
        {(selected || source.collections).length ? <ul className="library-grid">
          {(selected || source.collections).map(collection => <li key={collection.id}>
            <CollectionCard collection={collection} onRemove={savedOnly ? remove : undefined} removing={removing !== null} />
          </li>)}
        </ul> : <p className="text-sm text-slate-600">{savedOnly ? 'No saved collections yet.' : 'No matching collections.'}</p>}
      </> : [...groups].map(([title, collections]) => <CollectionCarousel key={title} heading={title} items={collections}
        seeAll={'/files?' + new URLSearchParams({ tab: 'collections', section: title })} />)}
      {!rankingSection && <Pages page={source.page} next={source.next} onPage={setPage} />}
      {search && <>
        {!!data.standalone?.length && <section className="space-y-2"><h2 className="font-bold">Individual files</h2><FilesList files={data.standalone} /></section>}
        <Link to={'/files/search/basic/' + encodeURIComponent(search)} className="inline-flex font-semibold text-emerald-700">
          View All Matching Files
        </Link>
      </>}
    </>}
  </section>;
}

function CollectionActions({ collection }) {
  const { id, slug, name } = collection;
  const { user, loading } = useAuth();
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (loading) return;
    let active = true;
    setSaved(null);
    const check = user ? getSavedCollections({id}) : Promise.resolve({saved:readGuestSaves().some(row => row.id===id)});
    check.then(result => { if (active) setSaved(result.saved); })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [id,user,loading]);
  async function toggleSave() {
    setBusy(true);
    setMessage('');
    try {
      const next = !saved;
      if (user) await setSavedCollection(id,slug,next);
      else {
        const remaining = readGuestSaves().filter(row => row.id !== id);
        localStorage.setItem(guestSavedKey,JSON.stringify(next ? [{id,slug},...remaining].slice(0,60) : remaining));
        sendToLoggerX(next?'collection_saved':'collection_unsaved','files',{resource_type:'collection',resource_id:id,resource_name:name});
      }
      setSaved(next);
      clearDiscovery();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  async function share() {
    try {
      const url = new URL('/files/collections/' + slug, window.location.origin).href;
      if (navigator.share) await navigator.share({ title: name, url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage('Collection link copied.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') setMessage(error.message);
    }
  }
  async function dismiss() {
    setBusy(true);
    setMessage('');
    try {
      if (user) await requestAlgorithm('algorithm_feedback',{method:'POST',requireAuth:true,body:{type:'collection',id}});
      else updateGuestPreferences({hide:'collection:'+id});
      clearDiscovery();
      setMessage('Removed from your recommendations.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
    <button disabled={busy || saved===null} className="rounded-lg border px-3 py-1.5 font-medium disabled:opacity-40" onClick={toggleSave}>
      {saved ? 'Remove from saved' : 'Save collection'}
    </button>
    <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5" onClick={share}><Share2 size={15}/> Share</button>
    <button disabled={busy || loading} className="rounded-lg border border-slate-200 px-3 py-1.5 text-slate-600 font-medium hover:bg-slate-100 disabled:opacity-40" onClick={dismiss}>Not interested</button>
    {message && <span role="status">{message}</span>}
  </div>;
}

export default function FileCollectionPage() {
  const { slug } = useParams();
  const location = useLocation();
  const { user, loading } = useAuth();
  const [fileAccess, setFileAccess] = useState(null);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const access = params.get('access') || 'all';
  const sort = params.get('sort') || 'manual';
  const page = Math.max(1, Math.min(1000, Number.parseInt(params.get('page'), 10) || 1));
  const accessStates = !loading && fileAccess?.slug === slug && fileAccess.uid === user?.uid ? fileAccess.files : null;
  const scoped = access === 'locked' || access === 'unlocked';
  const { data, error, reload } = useCollections(slug, JSON.stringify({
    q, access: scoped ? 'all' : access, sort, page: scoped ? 1 : page
  }));
  const collection = data?.collection;
  const filtered = useCollections(slug, JSON.stringify({
    q, access, sort, page, states: accessStates || {}, skip: !scoped || !collection || collection.paid > 0 && !accessStates
  }));
  const listing = scoped ? filtered.data : data;
  const collectionId = collection?.id;
  useMeaningfulActivity('collection', collectionId, 'collection_read');
  useEffect(() => {
    if (!collectionId) return;
    const marker = 'collection_seen_' + collectionId;
    let revisit = false;
    try {
      const lastVisit = Number(sessionStorage.getItem(marker) || 0);
      if (Date.now() - lastVisit < 60000) return;
      revisit = lastVisit > 0;
      sessionStorage.setItem(marker, String(Date.now()));
    } catch { /* activity remains optional */ }
    sendToLoggerX(revisit ? 'collection_revisit' : 'collection_open', 'files', {
      resource_type: 'collection', resource_id: collectionId, resource_name: collection.name, category: collection.category
    });
  }, [collectionId, collection?.name, collection?.category]);
  function filter(key, value) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (key !== 'page') next.delete('page');
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: key === 'q' });
  }
  const accessList = Object.values(accessStates || {});
  const counts = collection ? [
    ['Total files', collection.total],
    ['Free', collection.free],
    ['Paid', collection.paid],
    ['Purchased', accessStates ? accessList.filter(state => state === 'owned').length : collection.paid ? null : 0],
    ['Accessible', accessStates ? collection.free + accessList.filter(state => state === 'owned' || state === 'covered').length : collection.paid ? null : collection.free],
    ['Locked', accessStates ? accessList.filter(state => state === 'locked').length : collection.paid ? null : 0]
  ] : [];
  return <section className="library-surface space-y-5 px-1 md:px-3">
    {collection ? <>
      <title>{collection.seo_title || collection.name + ' | Onlibry Library'}</title>
      <meta name="description" content={collection.seo_description || (collection.description || collection.name).slice(0,160)} />
    </> : error?.status === 404 ? <meta name="robots" content="noindex" /> : null}
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm">
      <Link to="/files" className="font-semibold text-emerald-700">Library</Link><ChevronRight size={14} aria-hidden="true"/>
      <Link to="/files?tab=collections" className="font-semibold text-emerald-700">Collections</Link>
      {collection && <><ChevronRight size={14} aria-hidden="true"/><span aria-current="page">{collection.name}</span></>}
    </nav>
    {!data ? <Status error={error} reload={reload} /> : <>
      <header className="library-header collection-hero">
        <CollectionCover collection={collection}/>
        <div className="min-w-0 space-y-2">
          {collection.category && <p className="text-sm font-semibold text-emerald-700">{collection.category}</p>}
          <h1>{collection.name}</h1>
          {collection.description && <p className="max-w-3xl break-words text-sm text-slate-700">{collection.description}</p>}
          <dl className="collection-stats">{counts.map(([label, count]) => <div key={label}>
            <dt>{label}</dt><dd>{count ?? <span aria-label="Access unavailable">—</span>}</dd>
          </div>)}</dl>
          <CollectionActions key={collection.id} collection={collection}/>
        </div>
      </header>
      {collection.paid > 0 && <CollectionCommerce slug={slug} key={slug} onAccess={setFileAccess} />}
      {collection.total === collection.free && <p className="rounded-xl border border-slate-200 p-4 font-semibold text-emerald-700">All files are available to read.</p>}
      <section aria-labelledby="collection-files-heading" className="space-y-3">
      <h2 id="collection-files-heading" className="library-section-heading">Files in this collection</h2>
      <div className="flex flex-wrap gap-2">
        <form role="search" className="library-search w-full sm:w-auto sm:flex-1" onSubmit={event => {
          event.preventDefault();
          const query = new FormData(event.currentTarget).get('q')?.trim() || '';
          if (query) logSearch(query, null, location.pathname);
          filter('q', query);
        }}>
          <input aria-label="Search this collection" placeholder="Search this collection" className={input}
            type="search" name="q" key={q} defaultValue={q} />
          <button className="font-semibold text-emerald-700">Search</button>
        </form>
        <select aria-label="File access" className={input + " max-w-full"} value={access} onChange={event => filter('access',event.target.value)}>
          <option value="all">All files</option><option value="free">Free</option><option value="paid">Paid</option>
          <option value="unlocked" disabled={collection.paid > 0 && !accessStates}>Unlocked</option>
          <option value="locked" disabled={collection.paid > 0 && !accessStates}>Locked</option>
        </select>
        <select aria-label="Sort files" className={input} value={sort} onChange={event => filter('sort',event.target.value)}>
          <option value="manual">Collection order</option><option value="name">Name</option>
          <option value="newest">Recently added</option><option value="price">Lowest price</option>
        </select>
      </div>
      {!listing ? <Status error={filtered.error} reload={filtered.reload}/> : <>
        {listing.files.length ? <FilesList files={listing.files} accessStates={accessStates}/> :
          <p className="text-sm text-slate-600">No files match these filters.</p>}
        <Pages page={listing.page} next={listing.next} onPage={value => filter('page',value)} />
      </>}
      </section>
      {booksEnabled && <RelatedBooks key={slug} slug={slug} />}
      {!!data.related.length && <section className="space-y-2">
        <h2 className="font-bold">Related collections</h2>
        <ul className="flex flex-wrap gap-2">{data.related.map(item => <li key={item.slug}>
          <Link to={'/files/collections/' + item.slug} className="inline-block rounded-lg border px-3 py-2 text-sm text-emerald-700">{item.name}</Link>
        </li>)}</ul>
      </section>}
    </>}
  </section>;
}
