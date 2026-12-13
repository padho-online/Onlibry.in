import React, { useRef, useState } from 'react';
import { downloadSource } from './authoring';
import schema from '../../booksenginex/content.schema.json';
import sample from '../../docs/booksenginex/sample-content.json';
import { answerToSource, bookToSource, nodeToSource } from './authoring';
import { columns } from '../../booksenginex/import.mjs';

const sampleBook = { title: 'Algebra practice', slug: 'algebra-practice', content: sample };
const unit = sample.units[0];
const topic = unit.topics[0];
const question = topic.blocks.find(block => block.type === 'question') ??
  { id: 'practice-1', type: 'question', text: 'Solve 2x = 8.', answer: 'x = 4.' };
const mcq = { id: 'practice-2', type: 'mcq', text: 'What is 3²?', options: ['6', '9'], correct: 1 };
const richAnswer = [{ id: 'answer-1', type: 'equation', text: 'x=8/2=4' }];

export function SourceExamples({ format }) {
  const [example, setExample] = useState('book');
  const values = { chapter: ['chapter', unit], topic: ['topic', topic], question: ['question', question],
    mcq: ['question', mcq], questions: ['blocks', [question, mcq]] };
  const output = example === 'book' ? bookToSource(sampleBook, format) : example === 'spreadsheet' ? columns.join(',') :
    example === 'answer' ? answerToSource({ answer: 'Divide both sides by 2.', answerBlocks: richAnswer }, format) :
    nodeToSource(values[example][1], values[example][0], format);
  return <details className="books-source-examples">
    <summary>Examples &amp; schema</summary>
    <div className="books-actions">
      <select aria-label="Source example" value={example} onChange={event => setExample(event.target.value)}>
        {Object.entries({ book: 'Complete book', chapter: 'Chapter', topic: 'Topic', question: 'Question', mcq: 'Multiple choice',
          answer: 'Rich answer', questions: 'Question set', spreadsheet: 'Excel / CSV columns' }).map(([key, label]) =>
          <option key={key} value={key}>{label}</option>)}
      </select>
      <button type="button" onClick={() => downloadSource(JSON.stringify(schema, null, 2), 'book-content.schema', 'json')}>Download schema</button>
    </div>
    <textarea aria-label="Copyable source example" readOnly value={output} rows={6} />
  </details>;
}

export default function SourceWorkspace({ format, value, change, parse, serialize, apply, preview, name, onPaste, importing = false }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [candidate, setCandidate] = useState(null);
  const lines = useRef(null);
  const update = value => { setError(''); setMessage(''); setCandidate(null); change(value); };
  async function run(task) {
    setError('');
    setMessage('');
    try { await task(); } catch (problem) { setError(problem.message); }
  }
  return <div className="books-source-workspace books-form">
    <div className="books-actions">
      <button type="button" onClick={() => run(() => update(serialize(parse(value))))}>Format {format.toUpperCase()}</button>
      <button type="button" onClick={() => run(() => { parse(value); setMessage('Source is valid.'); })}>Validate</button>
      <button type="button" onClick={() => run(() => setCandidate(parse(value)))}>Preview content</button>
      <button type="button" onClick={() => run(async () => {
        await navigator.clipboard.writeText(value);
        setMessage('Copied to clipboard.');
      })}>Copy {format.toUpperCase()}</button>
      <button type="button" onClick={() => downloadSource(value, name, format)}>Download</button>
      <button type="button" className="books-primary" onClick={() => run(() => apply(parse(value)))}>
        {importing ? 'Import content' : 'Apply changes'}
      </button>
    </div>
    {format === 'html' && <p>Paste an Onlibry HTML export or ordinary HTML with headings, paragraphs and lists.</p>}
    <div className="books-source-input">
      <div ref={lines} aria-hidden="true">{Array.from({ length: value.split('\n').length }, (_, index) => <div key={index}>{index + 1}</div>)}</div>
      <textarea className="books-json" aria-label={format === 'json' ? 'Canonical content JSON' : 'Structured book HTML'}
        wrap="off" spellCheck={false} value={value} onScroll={event => { lines.current.scrollTop = event.currentTarget.scrollTop; }}
        onPaste={onPaste} onChange={event => update(event.target.value)} />
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {candidate && preview(candidate)}
    <SourceExamples format={format} />
  </div>;
}
