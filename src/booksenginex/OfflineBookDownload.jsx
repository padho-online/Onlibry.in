import React, { useState } from 'react';
import { auth } from '../config/firebase';
import { requestBooks } from './client';
import { installOfflineReader, offlineBookPath, storeOfflineCopy } from './offline-storage';

export default function OfflineBookDownload({ book, user }) {
  const [state, setState] = useState('');
  const [error, setError] = useState('');
  async function save() {
    setState('saving');
    setError('');
    const uid = user?.uid ?? null;
    try {
      await installOfflineReader();
      const pack = await requestBooks('offline-package', { user, params: { slug: book.slug, version: book.version } });
      if ((auth.currentUser?.uid ?? null) !== uid) throw new Error('Sign in again to save this book');
      await storeOfflineCopy(pack, uid);
      setState('saved');
    } catch (problem) {
      setError(problem.message);
      setState('');
    }
  }
  return <div className="books-actions">
    {state === 'saved' ? <a href={offlineBookPath(book.slug)}>Open offline copy</a> :
      <button type="button" onClick={save} disabled={state === 'saving'}>
        {state === 'saving' ? 'Saving offline copy…' : 'Save for offline reading'}
      </button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
