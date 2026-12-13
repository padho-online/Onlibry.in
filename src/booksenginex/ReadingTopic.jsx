import React from 'react';
import BookBlock from './BookBlock';
import BookIssueReport from './BookIssueReport';
import { matchingHighlights } from '../../booksenginex/highlights.mjs';

export default function ReadingTopic({ book, group, topic, mode, user, offlineAssets, study }) {
  const { progress, progressReady, toggle, saveNote, saveHighlights } = study;
  const picked = mode === 'revision' ? topic.blocks.filter(block => progress.difficult?.[block.id] === true) : topic.blocks;
  const highlights = progressReady ? topic.blocks.flatMap(block => {
    const ranges = matchingHighlights(block.text ?? '', progress.highlights?.[block.id]);
    return ranges.length ? [{ block, ranges }] : [];
  }) : [];
  return <section data-reader-topic={topic.id} className="books-topic-content">
    <p className="books-topic-unit">{group.title}</p><h2 tabIndex={-1}>{topic.title}</h2>
    {progressReady && <>
      <div className="books-actions">
        <button type="button" aria-pressed={progress.completed[topic.id] === true} onClick={() => toggle('completed', topic.id)}>
          {progress.completed[topic.id] === true ? 'Mark as incomplete' : 'Mark topic complete'}
        </button>
        <button type="button" aria-pressed={progress.bookmarks?.[topic.id] === true} onClick={() => toggle('bookmarks', topic.id)}>
          {progress.bookmarks?.[topic.id] === true ? 'Remove bookmark' : 'Bookmark topic'}
        </button>
      </div>
      <details><summary>Personal topic note</summary>
        <form onSubmit={event => {
          event.preventDefault();
          saveNote(topic.id, new FormData(event.currentTarget).get('note'));
        }} className="books-form">
          <label>{user ? 'Personal note' : 'Note on this device'}<textarea name="note" maxLength={4000}
            defaultValue={Object.hasOwn(progress.notes ?? {}, topic.id) ? progress.notes[topic.id] : ''} /></label>
          <button type="submit">Save note</button>
        </form>
      </details>
      {!!highlights.length && <details><summary>Highlights in this topic</summary><ul>
        {highlights.flatMap(({ block, ranges }) => ranges.map(range => <li key={block.id + ':' + range.start}>
          <a href={'#' + block.id}>{range.quote}</a> <button type="button" onClick={() =>
            saveHighlights(block.id, ranges.filter(item => item !== range))}>Remove highlight</button>
        </li>))}
      </ul></details>}
    </>}
    {picked.map(block => <BookBlock key={block.id} block={block} slug={book.slug} version={book.version} offlineAssets={offlineAssets}
      user={book.reading_access === 'restricted' ? user : null} studyMode={mode === 'study' || mode === 'revision'}
      highlights={progressReady ? progress.highlights?.[block.id] ?? [] : null}
      questionComplete={progress.questions?.[block.id] === true} toggleQuestion={progressReady ? () => toggle('questions', block.id) : null}
      difficult={progress.difficult?.[block.id] === true} toggleDifficult={progressReady ? () => toggle('difficult', block.id) : null} />)}
    {mode === 'revision' && !picked.length && <p>No difficult questions marked in this topic.</p>}
    {user && !offlineAssets && <BookIssueReport user={user} book={book} unit={group} topic={topic} />}
  </section>;
}
