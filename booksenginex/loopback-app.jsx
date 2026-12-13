import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { GoogleAuthProvider, getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut } from 'firebase/auth';
import { auth } from '../src/config/firebase.js';
import { AuthContext } from '../src/contexts/AuthContext.jsx';
import BookAdmin from '../src/booksenginex/BookAdmin.jsx';
import PublicBooks from '../src/booksenginex/PublicBooks.jsx';

function LoopbackBooks() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const stop = onAuthStateChanged(auth, account => {
      setUser(account);
      setLoading(false);
      // Presence beacon for the local acceptance console: a boolean only, never
      // an account identifier or token.
      fetch('/_acceptance/session', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedIn: Boolean(account) }) }).catch(() => {});
    });
    getRedirectResult(auth).catch(problem => setError(problem.code || 'Google sign-in failed'));
    return stop;
  }, []);
  async function login() {
    setError('');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try { await signInWithPopup(auth, provider); }
    catch (problem) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(problem.code)) {
        try { await signInWithRedirect(auth, provider); return; }
        catch (fallback) { setError(fallback.code || 'Google sign-in failed'); return; }
      }
      setError(problem.code || 'Google sign-in failed');
    }
  }
  return <AuthContext.Provider value={{ user, loading }}>
    <nav className="books-shell books-actions" aria-label="Local Books acceptance">
      <Link to="/login">Account</Link><Link to="/books">Books</Link><Link to="/admin/books">BookAdminX</Link>
      {user && <button type="button" onClick={() => signOut(auth)}>Sign out</button>}
    </nav>
    <Routes>
      <Route path="/login" element={<main className="books-shell">
        <h1>Local Books acceptance</h1>
        <p>Book content and study progress use this temporary local session.</p>
        {loading ? <p role="status">Checking sign-in…</p> : user ?
          <p>Signed in as {user.email || 'the approved account'} <button type="button" onClick={() => signOut(auth)}>Use another account</button></p> :
          <button type="button" onClick={login}>Sign in with Google</button>}
        {error && <p role="alert">{error}</p>}
      </main>} />
      <Route path="/books" element={<PublicBooks />} />
      <Route path="/books/:bookSlug" element={<PublicBooks />} />
      <Route path="/books/:bookSlug/read/:unitId?/:topicId?/:questionId?" element={<PublicBooks reading />} />
      <Route path="/admin/books" element={<BookAdmin />} />
      <Route path="/admin/books/create" element={<BookAdmin create />} />
      <Route path="/admin/books/:bookId/edit" element={<BookAdmin />} />
    </Routes>
  </AuthContext.Provider>;
}

createRoot(document.getElementById('root')).render(<BrowserRouter><LoopbackBooks /></BrowserRouter>);
