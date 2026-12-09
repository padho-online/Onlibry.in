import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, LibraryBig } from 'lucide-react';
import { collectionsRequest } from '../services/fileCollectionsService';
import { sendToLoggerX } from '../services/loggerService';
import { useMeaningfulActivity } from '../algorithmx/activity';
import { useAuth } from '../contexts/AuthContext';
import { createSubscriptionOrder, fetchCollectionQuote, getSavedCollections, setSavedCollection, verifySubscriptionPayment } from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import { guestState, updateGuestPreferences } from '../algorithmx/guest';
import { clearDiscovery, requestAlgorithm } from '../algorithmx/service';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });
const input = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
const guestSavedKey = 'onlibry:collections:saved';
function readGuestSaves() {
  try { return JSON.parse(localStorage.getItem(guestSavedKey) || '[]'); }
  catch { return []; }
}

function useCollections(slug, query) {
  const [state, setState] = useState({});
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([slug, query, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const params = JSON.parse(query);
    if (params.skip) return;
    collectionsRequest(slug, params, controller.signal).then(data => {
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

function CollectionCard({ collection }) {
  return <Link to={'/files/collections/' + collection.slug}
    onClick={() => sendToLoggerX('recommendation_click','algorithmx',{
      resource_type:'collection',resource_id:collection.id,recommendation_source:'library'
    })}
    className="flex h-full w-60 flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 hover:border-emerald-500">
    {collection.thumbnail ? <img src={collection.thumbnail} loading="lazy" alt="" referrerPolicy="no-referrer"
      className="h-18 w-full rounded-lg object-cover" /> : <LibraryBig size={22} className="text-emerald-700" />}
    {collection.category && <span className="truncate text-xs text-slate-500">{collection.category}</span>}
    <h3 className="line-clamp-2 font-semibold leading-tight text-slate-900">{collection.name}</h3>
    <div className="mt-auto flex flex-wrap gap-x-2 pt-1 text-xs text-slate-600">
      <span>{collection.total} files</span><span>{collection.free} free</span><span>{collection.paid} paid</span>
    </div>
    <span className="flex items-center gap-1 text-sm font-semibold text-emerald-700">Explore <ArrowRight size={14} /></span>
  </Link>;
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
      <h2 className="font-bold text-slate-900">{heading}</h2>
      <div className="flex items-center gap-2">
        {seeAll && <button onClick={seeAll} className="text-xs font-semibold text-emerald-700">See all</button>}
        {(edges.left || edges.right) && <div className="hidden gap-1 sm:flex">
          <button disabled={!edges.left} aria-label={`Previous ${heading}`} onClick={() => move(-1)} className="rounded border p-1 disabled:opacity-30"><ChevronLeft size={15} /></button>
          <button disabled={!edges.right} aria-label={`Next ${heading}`} onClick={() => move(1)} className="rounded border p-1 disabled:opacity-30"><ChevronRight size={15} /></button>
        </div>}
      </div>
    </div>
    <ul ref={listRef} aria-label={heading} className="flex snap-x gap-3 overflow-x-auto pb-2">
      {items.map(collection => <li className="shrink-0 snap-start" key={collection.id}><CollectionCard collection={collection} /></li>)}
    </ul>
  </section>;
}

function FilesList({ files, accessStates }) {
  return <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
    {files.map(file => <li key={file.id}>
      <Link to={'/viewer/' + encodeURIComponent(file.id)} className="flex items-start justify-between gap-3 px-3 py-3 hover:bg-emerald-50">
        <div className="min-w-0">
          <div className="break-words text-sm font-semibold text-slate-900">{file.name}</div>
          {file.tags && <div className="mt-1 truncate text-xs text-slate-500">{file.tags}</div>}
        </div>
        <span className="shrink-0 text-xs font-medium text-slate-700">
          {accessStates?.[file.id] === 'owned' ? 'Owned' : accessStates?.[file.id] === 'covered' ? 'Access included' :
            file.price === null ? 'Price unavailable' : file.price === 0 ? 'Free' : inr.format(file.price)}
        </span>
      </Link>
    </li>)}
  </ul>;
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
        onAccess({slug,uid:user?.uid,files:Object.fromEntries(data.files.map(file => [file.id,file.state]))});
      }
    }).catch(error => {
      if (active) setQuoteError(error.message);
    });
    return () => { active = false; };
  }, [slug, user?.uid, permanentAccess, loading, refresh, onAccess]);

  async function checkout() {
    if (!quote || busy || !user) return;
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
  const total = inr.format(quote.amountPaise / 100);
  const covered = quote.files.filter(file => file.state === 'covered').length;
  const owned = quote.files.filter(file => file.state === 'owned').length;
  const unavailable = quote.files.filter(file => !file.sellable).length;
  return <section className="grid gap-3 sm:grid-cols-2">
    <div className="space-y-2 rounded-xl border border-slate-200 p-3">
      <h2 className="font-bold">Buy paid files</h2>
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
      {!quote.available && <p className="text-sm text-slate-600">Collection checkout is currently unavailable.</p>}
      {paymentMessage && <p role="status" className="text-sm">{paymentMessage} <Link className="underline" to="/my-subscriptions">My Plans</Link></p>}
    </div>
    {!!quote.plans.length && <div className="space-y-2 rounded-xl border border-slate-200 p-3">
      <h2 className="font-bold">Suggested Subscription Plans</h2>
      <ul className="divide-y divide-slate-200">{quote.plans.map(plan => <li key={plan.id} className="py-2 text-sm">
        <p className="font-semibold">{plan.name} · {inr.format(plan.price)}</p>
        <p className="text-xs text-slate-600">{plan.covered} of {plan.paid} paid files · {plan.validity}</p>
      </li>)}</ul>
      <Link to="/subscriptionx" className="text-sm font-semibold text-emerald-700">Compare plans</Link>
    </div>}
  </section>;
}

export function CollectionsShelf({ algorithm, personalized = false, openCollections, savedOnly = false }) {
  const { user, loading } = useAuth();
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [saved, setSaved] = useState(null);
  const [savedError, setSavedError] = useState(null);
  const [retry, setRetry] = useState(0);
  const { data, error, reload } = useCollections('', JSON.stringify({ q: search, page, skip:savedOnly }));
  useEffect(() => {
    if (!savedOnly || loading) return;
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
  }, [savedOnly,user,loading,page,retry]);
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
  const changeSearch = event => {
    event.preventDefault();
    setSearch(draft.trim());
    setPage(1);
  };
  return <section className="min-w-0 space-y-4">
    {!savedOnly && <form role="search" className="flex items-center gap-2" onSubmit={changeSearch}>
      <input type="search" value={draft} onChange={event => setDraft(event.target.value)}
        aria-label="Search library" placeholder="Search collections and files" className={input + ' w-full max-w-lg min-w-0'} />
      <button className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">Search</button>
    </form>}
    {!source ? <Status error={savedOnly ? savedError : error} reload={savedOnly ? () => setRetry(value => value + 1) : reload} /> : <>
      {groups.size === 0 && <p className="text-sm text-slate-600">{savedOnly ? 'No saved collections.' : search ? 'No matching collections.' : 'No collections to explore.'}</p>}
      {[...groups].map(([title, collections]) => <CollectionCarousel key={title} heading={title} items={collections}
        seeAll={personalized && !search ? openCollections : undefined} />)}
      <Pages page={source.page} next={source.next} onPage={setPage} />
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
    <button disabled={busy || loading} className="text-slate-600 underline" onClick={dismiss}>Not interested</button>
    {message && <span role="status">{message}</span>}
  </div>;
}

export default function FileCollectionPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const [fileAccess, setFileAccess] = useState(null);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const access = params.get('access') || 'all';
  const sort = params.get('sort') || 'manual';
  const page = Number(params.get('page')) || 1;
  const { data, error, reload } = useCollections(slug, JSON.stringify({ q, access, sort, page }));
  const collection = data?.collection;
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
  return <main className="mx-auto max-w-5xl space-y-4 px-3 py-5 md:px-6">
    {collection ? <>
      <title>{collection.seo_title || collection.name + ' | Onlibry Library'}</title>
      <meta name="description" content={collection.seo_description || (collection.description || collection.name).slice(0,160)} />
    </> : error?.status === 404 ? <meta name="robots" content="noindex" /> : null}
    <Link to="/files" className="text-sm font-semibold text-emerald-700">Back to Files</Link>
    {!data ? <Status error={error} reload={reload} /> : <>
      <header>
        {collection.category && <p className="text-xs text-slate-600">{collection.category}</p>}
        <h1 className="text-2xl font-bold text-slate-900">{collection.name}</h1>
        {collection.description && <p className="my-2 text-sm text-slate-700">{collection.description}</p>}
        <p className="mt-1 text-sm text-slate-600">{collection.total} files · {collection.free} free · {collection.paid} paid</p>
        <CollectionActions collection={collection} />
      </header>
      {collection.paid > 0 && <CollectionCommerce slug={slug} key={slug} onAccess={setFileAccess} />}
      <div className="flex flex-wrap gap-2">
        <form role="search" className="flex gap-2" onSubmit={event => {
          event.preventDefault();
          filter('q', new FormData(event.currentTarget).get('q')?.trim() || '');
        }}>
          <input aria-label="Search this collection" placeholder="Search this collection" className={input}
            type="search" name="q" defaultValue={q} />
          <button className="font-semibold text-emerald-700">Search</button>
        </form>
        <select aria-label="File access" className={input} value={access} onChange={event => filter('access',event.target.value)}>
          <option value="all">All files</option><option value="free">Free</option><option value="paid">Paid</option>
        </select>
        <select aria-label="Sort files" className={input} value={sort} onChange={event => filter('sort',event.target.value)}>
          <option value="manual">Collection order</option><option value="name">Name</option>
          <option value="newest">Recently added</option><option value="price">Lowest price</option>
        </select>
      </div>
      {data.files.length ? <FilesList files={data.files}
        accessStates={fileAccess?.slug === slug && fileAccess.uid === user?.uid ? fileAccess.files : null} /> :
        <p className="text-sm text-slate-600">No files match these filters.</p>}
      <Pages page={data.page} next={data.next} onPage={value => filter('page',value)} />
      {!!data.related.length && <section className="space-y-2">
        <h2 className="font-bold">Related collections</h2>
        <ul className="flex flex-wrap gap-2">{data.related.map(item => <li key={item.slug}>
          <Link to={'/files/collections/' + item.slug} className="inline-block rounded-lg border px-3 py-2 text-sm text-emerald-700">{item.name}</Link>
        </li>)}</ul>
      </section>}
    </>}
  </main>;
}
