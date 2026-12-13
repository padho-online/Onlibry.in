import React from 'react';
import { createRoot } from 'react-dom/client';
import { useBookProgress } from '../src/booksenginex/progress';
import { DraftEditor } from '../src/booksenginex/BookAdmin';
import ModuleSettings from '../src/booksenginex/ModuleSettings';

const initial = {
  id: 'fixture', title: 'Physics', slug: 'physics', description: '', category: '', status: 'draft', revision: 1,
  content: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'unit', title: 'Motion', topics: [
    { id: 'topic', title: 'Velocity', blocks: [] },
  ] }] },
};

const user = { getIdToken: async () => 'fixture-token' };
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

const pathname = location.pathname;
createRoot(document.getElementById('root')).render(pathname === '/books-progress-fixture.html'
  ? <ProgressFixture /> : pathname === '/books-settings-fixture.html'
    ? <ModuleSettings user={user} /> : <DraftEditor initial={initial} user={user} />);
