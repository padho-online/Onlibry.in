import React from 'react';
import { createRoot } from 'react-dom/client';
import { useBookProgress } from '../src/booksenginex/progress';
import { DraftEditor } from '../src/booksenginex/BookAdmin';

const initial = {
  id: 'fixture', title: 'Physics', slug: 'physics', description: '', category: '', status: 'draft', revision: 1,
  content: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'unit', title: 'Motion', topics: [
    { id: 'topic', title: 'Velocity', blocks: [] },
  ] }] },
};

const user = { getIdToken: async () => 'fixture-token' };
function ProgressFixture() {
  const { progress, progressReady, toggle, saveNote, progressError } = useBookProgress('user:fixture', initial, user, 'unit', 'topic');
  return <>
    <p>{progress.notes.topic || 'No note'}</p>
    {progressError && <p role="alert">{progressError}</p>}
    {progressReady && <button onClick={() => toggle('completed', 'topic')}>Toggle completion</button>}
    {progressReady && <button onClick={() => saveNote('topic', 'Offline-safe fixture note')}>Save fixture note</button>}
  </>;
}

createRoot(document.getElementById('root')).render(location.pathname === '/books-progress-fixture.html'
  ? <ProgressFixture /> : <DraftEditor initial={initial} user={user} />);
