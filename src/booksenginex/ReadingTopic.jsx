import React from 'react';
import { BookBlockSequence } from './BookBlock';
import BookIssueReport from './BookIssueReport';
import { isQuestionBookmarked } from '../../booksenginex/highlights.mjs';
import { useReaderPreferences } from './ReaderSettings';

export function TopicStudyTools({ book, group, topic, user, offlineAssets, study }) {
  const { progress, progressReady, toggle, saveNote } = study;
  return <>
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
    </>}
    {user && !offlineAssets && <BookIssueReport user={user} book={book} unit={group} topic={topic} />}
  </>;
}

export default function ReadingTopic({ book, group, topic, mode, user, offlineAssets, study, dedicated, selectedQuestion, revisionQuestion, forceAnswerQuestion, questionLinkFor }) {
  const preferences = useReaderPreferences();
  const { progress, progressReady, toggle } = study;
  const picked = mode === 'revision' ? topic.blocks.filter(block => revisionQuestion ? block.id === revisionQuestion :
    ['question','mcq'].includes(block.type) && isQuestionBookmarked(progress, block.id)) : mode === 'study' && dedicated ?
    topic.blocks.filter(block => block.id === selectedQuestion) : topic.blocks;
  let number = 0;
  const questionNumbers = new Map(topic.blocks.filter(block => ['question', 'mcq'].includes(block.type)).map(block => [block.id, ++number]));
  const first = group.topics[0]?.id === topic.id;
  return <section data-reader-topic={topic.id} className="books-topic-content">
    <p className="books-topic-unit">{group.number && <>{group.number} · </>}{group.title}</p><h2 tabIndex={-1}>{topic.title}</h2>
    {first && group.description && <p>{group.description}</p>}
    {first && group.introduction && <p>{group.introduction}</p>}
    {!dedicated && <TopicStudyTools book={book} group={group} topic={topic} user={user} offlineAssets={offlineAssets} study={study} />}
    <BookBlockSequence blocks={picked} slug={book.slug} version={book.version} offlineAssets={offlineAssets} responsiveTables
      user={user} questionLinkFor={questionLinkFor} studyMode={mode === 'study' || mode === 'revision'}
      blockProps={block => ({
        number: questionNumbers.get(block.id),
        inlineAnswers: dedicated && (preferences?.answers !== 'hide' || block.id === forceAnswerQuestion),
        highlights: progressReady ? progress.highlights?.[block.id] ?? null : null,
        getHighlights: id => progressReady ? progress.highlights?.[id] ?? null : null,
        questionComplete: progress.questions?.[block.id] === true,
        toggleQuestion: progressReady ? () => toggle('questions', block.id) : null,
        questionBookmarked: isQuestionBookmarked(progress, block.id),
        toggleQuestionBookmark: progressReady ? () => study.setQuestionBookmark(block.id, !isQuestionBookmarked(progress, block.id)) : null,
      })} />
    {mode === 'revision' && !picked.length && <p>No difficult questions marked in this topic.</p>}
    {mode === 'study' && !picked.length && <p>No practice questions in this topic.</p>}
  </section>;
}
