import React from 'react';
import { createRoot } from 'react-dom/client';
import { DraftEditor } from '../src/booksenginex/BookAdmin';

const initial = {
  id: 'fixture', title: 'Physics', slug: 'physics', description: '', category: '', status: 'draft', revision: 1,
  content: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'unit', title: 'Motion', topics: [
    { id: 'topic', title: 'Velocity', blocks: [] },
  ] }] },
};

createRoot(document.getElementById('root')).render(<DraftEditor initial={initial} user={{ getIdToken: async () => 'fixture-token' }} />);
