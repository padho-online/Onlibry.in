import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { useBookProgress } from '../src/booksenginex/progress';
import BookAdmin, { DraftEditor } from '../src/booksenginex/BookAdmin';
import ModuleSettings from '../src/booksenginex/ModuleSettings';
import { AuthContext } from '../src/contexts/AuthContext';
import PublicBooks from '../src/booksenginex/PublicBooks';
import '../src/index.css';

const initial = {
  id: 'fixture', title: 'Physics', slug: 'physics', description: '', category: '', status: 'draft', revision: 1,
  content: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'unit', title: 'Motion', topics: [
    { id: 'topic', title: 'Velocity', blocks: [] },
  ] }] },
};

const user = { uid: 'fixture', getIdToken: async () => 'fixture-token' };
const progressBook = structuredClone(initial);
progressBook.content.units[0].topics[0].blocks.push({ id: 'passage', type: 'paragraph', text: 'Save this passage.' });
function ProgressFixture() {
  const { progress, progressReady, toggle, saveNote, saveHighlights, progressError } = useBookProgress('user:fixture', progressBook, user, 'unit', 'topic');
  return <>
    <p>{progress.notes.topic || 'No note'}</p>
    {progressError && <p role="alert">{progressError}</p>}
    {progressReady && <button onClick={() => toggle('completed', 'topic')}>Toggle completion</button>}
    {progressReady && <button onClick={() => saveNote('topic', 'Offline-safe fixture note')}>Save fixture note</button>}
    {progressReady && <button onClick={() => saveHighlights('passage', [{ start: 0, end: 9, quote: 'Save this' }])}>Save fixture highlight</button>}
  </>;
}

createRoot(document.getElementById('root')).render(<AuthContext.Provider value={{ user, loading: false }}>
  <BrowserRouter><Routes>
    <Route path="/books-progress-fixture.html" element={<ProgressFixture />} />
    <Route path="/books-settings-fixture.html" element={<div className="books-shell"><ModuleSettings user={user} /></div>} />
    <Route path="/books-admin-fixture.html" element={<div className="books-shell"><DraftEditor initial={initial} user={user} /></div>} />
    <Route path="/admin/books" element={<BookAdmin />} />
    <Route path="/admin/books/create" element={<BookAdmin create />} />
    <Route path="/admin/books/:bookId/edit" element={<BookAdmin />} />
    <Route path="/books" element={<PublicBooks />} />
  </Routes></BrowserRouter>
</AuthContext.Provider>);
