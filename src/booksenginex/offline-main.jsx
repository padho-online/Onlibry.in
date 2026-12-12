import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, useLocation } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { requestBooks } from './client';
import ReaderSettings from './ReaderSettings';
import { ReaderContents } from './PublicBooks';
import { currentOfflineLease, discardOtherAccounts, loadOfflineCopy, offlineBookPath, offlineCopies, removeOfflineCopy,
  updateOfflineLease } from './offline-storage';
import './books.css';

function OfflineReader() {
  const [session, setSession] = useState({ loading: true, user: null });
  const [records, setRecords] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const slug = params.get('book');
  const uid = session.user?.uid ?? null;

  useEffect(() => onAuthStateChanged(auth, user => {
    setSession({ loading: false, user });
    discardOtherAccounts(user?.uid ?? null).catch(() => {});
  }), []);

  useEffect(() => {
    if (session.loading) return;
    let lastCheck = Date.now();
    const recheck = () => { lastCheck = Date.now(); setReload(value => value + 1); };
    const focus = () => { if (Date.now() - lastCheck >= 30000) recheck(); };
    window.addEventListener('online', recheck);
    window.addEventListener('focus', focus);
    return () => { window.removeEventListener('online', recheck); window.removeEventListener('focus', focus); };
  }, [session.loading, uid]);

  useEffect(() => {
    if (session.loading) return;
    const controller = new AbortController();
    let sources;
    let timer;
    setResult(null);
    setError('');
    async function open() {
      const list = await offlineCopies(uid);
      if (controller.signal.aborted) return;
      setRecords(list);
      if (!slug) return;
      let lease = list.find(item => item.slug === slug && item.uid === uid) || list.find(item => item.slug === slug && item.uid === null);
      if (!lease) throw new Error('This book has no offline copy for this account');
      if (navigator.onLine) {
        try {
          const fresh = await requestBooks('offline-status', { params: { slug, version: lease.version }, signal: controller.signal,
            user: lease.uid === null ? undefined : session.user });
          if (controller.signal.aborted) return;
          lease = await updateOfflineLease(lease, fresh.lease);
        } catch (problem) {
          if (controller.signal.aborted) return;
          if ([401,403,404].includes(problem.status)) {
            await removeOfflineCopy(lease.id);
            throw new Error('This offline copy was withdrawn or replaced. Open Onlibry Books to check access.');
          }
          if (problem.status) throw problem;
        }
      }
      if (!currentOfflineLease(lease)) throw new Error('Reconnect to renew this offline copy');
      if (!navigator.onLine) await updateOfflineLease(lease);
      const bundle = await loadOfflineCopy(lease);
      if (controller.signal.aborted) return;
      sources = new Map(bundle.assets.map(asset => {
        const bytes = Uint8Array.from(atob(asset.bytes), char => char.charCodeAt(0));
        return [asset.id, URL.createObjectURL(new Blob([bytes], { type: asset.mime }))];
      }));
      setResult({ slug, uid, book: bundle.book, sources });
      timer = setTimeout(() => {
        setResult(null);
        setError('Reconnect to renew this offline copy');
      }, Math.max(0, lease.expiresAt - Date.now()));
    }
    open().catch(problem => { if (!controller.signal.aborted) setError(problem.message); });
    return () => {
      controller.abort();
      clearTimeout(timer);
      for (const url of sources?.values() ?? []) URL.revokeObjectURL(url);
    };
  }, [session.loading, session.user, uid, slug, reload]);

  const reader = result?.slug === slug && result.uid === uid ? result : null;
  return <main className="books-shell">
    <nav className="books-actions" aria-label="Library">
      <a href="/books">Onlibry Books</a>{slug && <Link to={offlineBookPath()}>Offline books</Link>}
    </nav>
    <header className="books-hero"><h1>{reader?.book.title ?? 'Offline books'}</h1></header>
    {error && <p role="alert">{error}</p>}
    {!error && (session.loading || (slug && !reader)) && <p role="status">Opening offline books…</p>}
    {!slug && !session.loading && !error && (records.length ? <ul>
      {records.map(lease => <li key={lease.id}><Link to={offlineBookPath(lease.slug)}>{lease.title}</Link>
        {lease.expiresAt <= Date.now() && <span> / Needs renewal </span>}
        <button type="button" onClick={async () => {
          try { await removeOfflineCopy(lease.id); setReload(value => value + 1); }
          catch (problem) { setError(problem.message); }
        }}>Remove copy</button>
      </li>)}
    </ul> : <p>No offline copies on this device.</p>)}
    {reader && <ReaderSettings defaultsForBook={reader.book.content.settings}>
      <ReaderContents key={reader.book.id} reading book={reader.book} unitId={params.get('unit')} topicId={params.get('topic')}
        questionId={params.get('question')} hash={location.hash} session={session} offlineAssets={reader.sources} />
    </ReaderSettings>}
  </main>;
}

createRoot(document.getElementById('root')).render(<BrowserRouter><OfflineReader /></BrowserRouter>);
