import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useParams } from 'react-router-dom';
import { AuthContext } from '../src/contexts/AuthContext';
import { CartProvider } from '../src/contexts/CartContext';
import { ReaderContents } from '../src/booksenginex/PublicBooks';
import ReaderSettings from '../src/booksenginex/ReaderSettings';
import FileViewer from '../src/components/FileViewer';
import UserActivity from '../src/pages/admin/UserActivity';
import '../src/index.css';

const guest = { user: null, loading: false };
const admin = { loading: false, user: { uid: 'fixture-admin', getIdToken: async () => 'fixture-admin-token' } };
const book = {
  id: 'story', slug: 'story', title: 'Reading fixture book', category: 'Study', version: 1, reading_access: 'free',
  content: { settings: {}, units: [{ id: 'unit', title: 'Unit', topics: [
    { id: 'alpha', title: 'First topic', blocks: [{ id: 'p1', type: 'paragraph', text: 'First readable paragraph' }] },
    { id: 'beta', title: 'Second topic', blocks: [{ id: 'p2', type: 'paragraph', text: 'Second readable paragraph' }] },
  ] }] }
};

function Book() {
  const { topic } = useParams();
  return <><Link id="next-topic" to="/books/story/read/beta">Next topic fixture</Link>
    <ReaderSettings dedicated defaultsForBook={book.content.settings}>
      <ReaderContents reading dedicated book={book} topicId={topic} session={guest}/>
    </ReaderSettings></>;
}

createRoot(document.getElementById('root')).render(<StrictMode>
  <AuthContext.Provider value={guest}>
    <BrowserRouter><CartProvider>
      <Link id="leave" to="/fixture">Leave reader fixture</Link>
      <Routes>
        <Route path="/books/story/read/:topic" element={<Book />}/>
        <Route path="/viewer/:fileId" element={<FileViewer />}/>
        <Route path="/admin/user-activity" element={<AuthContext.Provider value={admin}><UserActivity/></AuthContext.Provider>}/>
        <Route path="*" element={<><Link id="book" to="/books/story/read/alpha">Book fixture</Link>
          <Link id="pdf" to="/viewer/plain">PDF fixture</Link><Link id="preview" to="/viewer/sample">Sample fixture</Link>
          <Link id="activity" to="/admin/user-activity">User Activity fixture</Link></>}/>
      </Routes>
    </CartProvider></BrowserRouter>
  </AuthContext.Provider>
</StrictMode>);
