import React, { useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { useMediaSource } from './MediaLibrary';
import ExamDiagram from '../components/ExamDiagram';
import { linkTypes, listTypes, supportedBookUrl } from '../../booksenginex/content.mjs';
import { canHighlight, matchingHighlights } from '../../booksenginex/highlights.mjs';
import 'katex/dist/katex.min.css';

function Markup({ text, rich }) {
  const html = useMemo(() => DOMPurify.sanitize(text, {
    ALLOWED_TAGS: rich
      ? ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark']
      : ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark',
        'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'h4', 'h5', 'hr'],
    ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  }), [text, rich]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

function Equation({ text, display }) {
  const html = useMemo(() => {
    try { return katex.renderToString(text, { displayMode: display, trust: false, maxExpand: 100, maxSize: 20 }); }
    catch { return null; }
  }, [text, display]);
  return html ? <span className="books-equation" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>;
}

function StudyChoices({ id, options, correct }) {
  const [choice, setChoice] = useState(null);
  return <>
    <fieldset>
      <legend>Try an answer</legend>
      {options.map((option, index) => <label key={index} className="books-study-choice">
        <input type="radio" name={'choices-' + id} checked={choice === index} onChange={() => setChoice(index)} /> {option}
      </label>)}
    </fieldset>
    {choice !== null && <p role="status">{choice === correct ? 'Correct' : 'Incorrect. Try again or reveal the answer.'}</p>}
  </>;
}

function ManagedImage({ block, slug, user, version, offlineAssets }) {
  const remote = useMediaSource(offlineAssets ? null : block.assetId, slug, user, version);
  const source = offlineAssets ? offlineAssets.get(block.assetId) : remote;
  const zoom = useRef(null);
  return <figure id={block.id} className="books-managed-image" data-align={block.alignment || 'center'} data-size={block.size || 'full'}>
    {source ? <button type="button" className="books-image-button" aria-label={'Enlarge image: ' + block.text} onClick={() => zoom.current.showModal()}>
      <img src={source} alt={block.text} loading="lazy" />
    </button> : <p>{block.text}</p>}
    {source && <dialog ref={zoom} className="books-image-dialog" aria-label={block.text}>
      <form method="dialog"><button>Close image</button></form>
      <img src={source} alt={block.text} loading="lazy" />
    </dialog>}
    {block.caption && <figcaption>{block.caption}</figcaption>}
  </figure>;
}

function highlightedText(block, highlights) {
  if (!canHighlight(block) || !highlights) return block.text;
  let start = 0;
  const parts = matchingHighlights(block.text, highlights).flatMap(range => {
    const prefix = block.text.slice(start, range.start);
    start = range.end;
    return [prefix, <mark key={range.start}>{range.quote}</mark>];
  });
  return <span data-passage={block.id}>{parts}{block.text.slice(start)}</span>;
}

export default function BookBlock({ block, slug, user, version, offlineAssets, highlights, studyMode = false, difficult,
  toggleDifficult, questionComplete, toggleQuestion, inlineAnswers = false, number }) {
  const { id, type, text, answer, answerBlocks, promptBlocks, questionMeta, options, correct, items, rows, url } = block;
  const passage = highlightedText(block, highlights);
  if (type === 'managed-image') return <ManagedImage block={block} slug={slug} user={user} version={version} offlineAssets={offlineAssets} />;
  if (type === 'separator') return <hr id={id} />;
  if (type === 'heading') return <h3 id={id}>{passage}</h3>;
  if (type === 'subheading') return <h4 id={id}>{passage}</h4>;
  if (type === 'code' || type === 'formula') return <pre id={id}><code>{text}</code></pre>;
  if (type === 'quote') return <blockquote id={id}>{passage}</blockquote>;
  if (type === 'rich-text' || type === 'html') return <div id={id}><Markup text={text} rich={type === 'rich-text'} /></div>;
  if (type === 'inline-equation' || type === 'equation') return <div id={id}><Equation text={text} display={type === 'equation'} /></div>;
  if (type === 'svg') return <figure id={id}><ExamDiagram svg={text} alt="Book diagram" /></figure>;
  if (linkTypes.includes(type)) {
    if (!supportedBookUrl(url, type === 'internal-link')) return <p id={id}>{text}</p>;
    if (type === 'image' && !offlineAssets) return <figure id={id}>
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={'Open full-size image: ' + text}>
        <img src={url} alt={text} loading="lazy" referrerPolicy="no-referrer" />
      </a>
    </figure>;
    return <p id={id}><a href={url} rel="noreferrer">{text}</a></p>;
  }
  if (type === 'table') {
    if (!rows.length) return null;
    const [header, ...body] = rows;
    return <div id={id} className="books-table" tabIndex={0} role="region" aria-label={text || 'Book table'}>
      <table>{text && <caption>{text}</caption>}
        <thead><tr>{header.map((cell, i) => <th scope="col" key={i}>{cell}</th>)}</tr></thead>
        <tbody>{body.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>;
  }
  if (listTypes.includes(type)) {
    const List = type === 'ordered-list' ? 'ol' : 'ul';
    return <div id={id}>{text && <p>{text}</p>}<List>
      {items.map((item, i) => <li key={i}>{type === 'checklist' ? <label><input type="checkbox" /> {item}</label> : item}</li>)}
    </List></div>;
  }
  if (type === 'question' || type === 'mcq') return <section id={id} className="books-question">
    <h3>{number && !/^\s*(?:Q(?:uestion)?\s*\d+|SQ\s*\d+)\s*[.:-]/i.test(text) && <span className="books-question-number">Q{questionMeta?.number || number}. </span>}{text}</h3>
    {questionMeta?.marks != null && <small>{questionMeta.marks} marks</small>}
    {promptBlocks?.map(part => <BookBlock key={part.id} block={part} slug={slug} user={user} version={version} offlineAssets={offlineAssets} />)}
    {options && (studyMode ? <StudyChoices id={id} options={options} correct={correct} /> :
      <ol type="A">{options.map((option, i) => <li key={i}>{option}</li>)}</ol>)}
    <details key={studyMode ? 'study' : 'read'} open={inlineAnswers && !studyMode || undefined}>
      <summary>{studyMode ? 'Reveal answer when ready' : 'Answer'}</summary>
      {options && <p>Correct answer: {options[correct]}</p>}
      {answer && <p>{answer}</p>}
      {answerBlocks?.map(part => <BookBlock key={part.id} block={part} slug={slug} user={user} version={version} offlineAssets={offlineAssets} />)}
    </details>
    <div className="books-question-actions">
    {toggleQuestion && <button type="button" aria-pressed={questionComplete} onClick={toggleQuestion}>
      {questionComplete ? 'Mark question incomplete' : 'Mark question complete'}
    </button>}
    {toggleDifficult && <button type="button" aria-pressed={difficult} onClick={toggleDifficult}>
      {difficult ? 'Remove difficult mark' : 'Mark question difficult'}
    </button>}
    </div>
  </section>;
  return <p id={id} className={'books-block-' + type}>{passage}</p>;
}
