import React, { useMemo, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import DOMPurify from 'dompurify';
import { Link } from 'react-router-dom';
import { useMediaSource } from './MediaLibrary';
import { linkTypes, listTypes, supportedBookUrl } from '../../booksenginex/content.mjs';
import { parseQuestionLink, questionReferenceLinks } from '../../booksenginex/reference-navigation.mjs';
import { canHighlight, matchingHighlights, passageText, splitPointTitle } from '../../booksenginex/highlights.mjs';
import { highlightMarkup } from './reader-highlights';
import { normalizeBookMarkup, numberedParagraphRun } from './reading-normalize';
import ReaderErrorBoundary from './ReaderErrorBoundary';
import BookSvgDiagram from './BookSvgDiagram';
import ResponsiveTableX from './ResponsiveTableX';
import { keepSafeTableFormatting, responsiveTableAttributes, wrapResponsiveTables } from './responsive-table';
import {
  hasMathDelimiters,
  looksLikeLatexFormula,
  renderKatexString,
  renderMathInHtml,
  tokenizeMathText,
} from './mathSvg';
import 'katex/dist/katex.min.css';

function sanitizeBookMarkup(text, rich, responsiveTables) {
  const containsTable = responsiveTables && !rich && /<table(?:\s|>)/i.test(text);
  const options = {
    ALLOWED_TAGS: rich
      ? ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark']
      : ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark',
        'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'hr',
        'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['data-type'], ADD_ATTR: ['data-type'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  };
  if (!containsTable) return DOMPurify.sanitize(text, options);

  const template = document.createElement('template');
  const fragment = DOMPurify.sanitize(text, {
    ...options,
    ADD_TAGS: ['caption', 'colgroup', 'col', 'tfoot', 'a', 'img'],
    ADD_ATTR: ['data-type', ...responsiveTableAttributes],
    RETURN_DOM_FRAGMENT: true,
  });
  keepSafeTableFormatting(fragment);
  wrapResponsiveTables(fragment);
  template.content.append(fragment);
  return template.innerHTML;
}

function FormattedMarkup({ clean, id, highlights }) {
  const html = useMemo(() => {
    const marked = id ? highlightMarkup(clean, id, highlights) : clean;
    return renderMathInHtml(normalizeBookMarkup(marked));
  }, [clean, id, highlights]);
  // Keep the DOM and its scroll position when only reader state changes.
  const markup = useMemo(() => ({ __html: html }), [html]);
  return <div dangerouslySetInnerHTML={markup} />;
}

function Markup({ block: { id, text }, rich, highlights, responsiveTables }) {
  const clean = useMemo(() => sanitizeBookMarkup(text, rich, responsiveTables), [text, rich, responsiveTables]);
  const fallback = useMemo(() => ({ __html: clean }), [clean]);
  return <ReaderErrorBoundary message="Showing the original formatting for this passage."
    fallback={<div dangerouslySetInnerHTML={fallback} />}>
    <FormattedMarkup clean={clean} id={id} highlights={highlights} />
  </ReaderErrorBoundary>;
}

function Equation({ text, display }) {
  const html = useMemo(() => renderKatexString(text, display), [text, display]);
  return html
    ? <span className={display ? 'books-equation books-equation-display' : 'books-equation'} dangerouslySetInnerHTML={{ __html: html }} />
    : <code>{text}</code>;
}

function MathText({ text }) {
  const tokens = useMemo(() => (hasMathDelimiters(text) ? tokenizeMathText(text) : null), [text]);
  if (!tokens) return text;
  return tokens.map((token, idx) => {
    if (token.kind !== 'math') return <React.Fragment key={idx}>{token.value}</React.Fragment>;
    return <Equation key={idx} text={token.value} display={token.display} />;
  });
}

function renderTableText(text) {
  return <MathText text={text} />;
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

function highlightedText(block, highlights, offset = 0, pointTitle = false, visibleLength) {
  if (!canHighlight(block)) return <MathText text={block.text} />;
  const source = passageText(block);
  const value = source.slice(offset, visibleLength == null ? undefined : offset + visibleLength);
  const matches = matchingHighlights(source, highlights).filter(range => range.end > offset)
    .filter(range => visibleLength == null || range.start < offset + visibleLength)
    .map(range => ({ ...range, start: Math.max(0, range.start - offset), end: Math.min(value.length, range.end - offset) }));
  const point = pointTitle ? splitPointTitle(value) : null;
  if (!matches.length && !point) return <span data-passage={block.id} data-passage-offset={offset}><MathText text={value} /></span>;
  const boundaries = new Set([0, value.length]);
  if (point) for (const index of [point.titleStart, point.titleEnd, point.separatorEnd]) boundaries.add(index);
  for (const range of matches) { boundaries.add(range.start); boundaries.add(range.end); }
  const points = [...boundaries].sort((a,b) => a-b);
  const parts = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i], end = points[i + 1];
    if (start === end) continue;
    const highlighted = matches.find(range => start >= range.start && start < range.end);
    const isTitle = point && start >= point.titleStart && end <= point.titleEnd;
    let part = value.slice(start, end);
    if (highlighted) part = <mark data-highlight-color={highlighted.color || 'yellow'}>{part}</mark>;
    if (isTitle) part = <strong>{part}</strong>;
    parts.push(<React.Fragment key={start}>{part}</React.Fragment>);
  }
  return <span data-passage={block.id} data-passage-offset={offset}>{parts}</span>;
}

export function BookBlockSequence({ blocks = [], blockProps, ...props }) {
  const rendered = [];
  for (let index = 0; index < blocks.length;) {
    const run = numberedParagraphRun(blocks, index);
    if (run) {
      rendered.push(<ol key={'numbered-' + run.items[0].block.id} className="books-rendered-numbered-list"
        data-marker-style={run.style} type={run.type} start={run.value}>
        {run.items.map(({ block, marker }) => {
          const extra = blockProps?.(block) ?? {};
          return <li key={block.id} id={block.id}>
            {highlightedText(block, extra.highlights ?? props.highlights, marker.prefix.length, true)}
          </li>;
        })}
      </ol>);
      index += run.items.length;
      continue;
    }
    const block = blocks[index++];
    rendered.push(<BookBlock key={block.id} {...props} {...blockProps?.(block)} block={block} />);
  }
  return rendered;
}

export default function BookBlock({ block, slug, user, version, offlineAssets, highlights, studyMode = false, difficult,
  toggleQuestionBookmark, questionBookmarked = false, questionComplete, toggleQuestion, inlineAnswers = false, number, getHighlights,
  responsiveTables = false, questionLinkFor }) {
  const { id, type, text, answer, answerBlocks, promptBlocks, questionMeta, options, correct, items, rows, url } = block;
  if (type === 'rich-text' || type === 'html') return <div id={id}><Markup block={block} rich={type === 'rich-text'}
    highlights={highlights} responsiveTables={responsiveTables} /></div>;
  const passage = highlightedText(block, highlights);
  if (type === 'managed-image') return <ManagedImage block={block} slug={slug} user={user} version={version} offlineAssets={offlineAssets} />;
  if (type === 'separator') return <hr id={id} />;
  if (type === 'heading') return <h3 id={id}>{passage}</h3>;
  if (type === 'subheading') return <h4 id={id}>{passage}</h4>;
  if (type === 'code') return <pre id={id}><code>{text}</code></pre>;
  if (type === 'formula') {
    return looksLikeLatexFormula(text)
      ? <div id={id} className="books-formula"><Equation text={text} display={true} /></div>
      : <pre id={id}><code>{text}</code></pre>;
  }
  if (type === 'quote') return <blockquote id={id}>{passage}</blockquote>;
  if (type === 'inline-equation' || type === 'equation') return <div id={id}><Equation text={text} display={type === 'equation'} /></div>;
  if (type === 'svg') return <figure id={id} className="books-svg-figure"><BookSvgDiagram svg={text} alt="Book diagram" /></figure>;
  if (linkTypes.includes(type)) {
    if (!supportedBookUrl(url, type === 'internal-link')) return <p id={id}>{text}</p>;
    if (type === 'image' && !offlineAssets) return <figure id={id}>
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={'Open full-size image: ' + text}>
        <img src={url} alt={text} loading="lazy" referrerPolicy="no-referrer" />
      </a>
    </figure>;
    const questionLink = type === 'internal-link' && parseQuestionLink(url);
    const destination = questionLink && questionLink.slug === slug && questionLinkFor?.(questionLink);
    if (destination) return <p id={id} className="books-question-reference"><Link to={destination}>{passage}</Link></p>;
    return <p id={id}><a href={url} rel="noreferrer">{text}</a></p>;
  }
  if (type === 'table') return React.createElement(ResponsiveTableX, {
    id, label: text, rows, responsive: responsiveTables, renderText: renderTableText,
  });
  if (listTypes.includes(type)) {
    const List = type === 'ordered-list' ? 'ol' : 'ul';
    let offset = text.length;
    return <div id={id} className="books-list-block">{text && <p>{highlightedText(block, highlights, 0, false, text.length)}</p>}<List>
      {items.map((item, i) => {
        const start = offset; offset += item.length;
        return <li key={i}>{type === 'checklist' ? <label><input type="checkbox" /> {highlightedText(block, highlights, start, true, item.length)}</label> :
          highlightedText(block, highlights, start, true, item.length)}</li>;
      })}
    </List></div>;
  }
  const referenceLinks = questionReferenceLinks(block, slug);
  const directReference = referenceLinks?.length === 1 && questionLinkFor?.(parseQuestionLink(referenceLinks[0].url));
  if (type === 'question' || type === 'mcq') return <section id={id} className={referenceLinks ? 'books-question books-question-reference' : 'books-question'}>
    <h3>{directReference && <Link to={directReference}>{number && !/\b(?:Q(?:uestion)?\s*\d+|SQ\s*\d+)\s*[.:-]/i.test(text) && <span className="books-question-number">Q{questionMeta?.number || number}. </span>}{highlightedText(block, highlights)}</Link>}{!directReference && <>{number && !/^\s*(?:Q(?:uestion)?\s*\d+|SQ\s*\d+)\s*[.:-]/i.test(text) && <span className="books-question-number">Q{questionMeta?.number || number}. </span>}{highlightedText(block, highlights)}</>}</h3>
    {questionMeta?.marks != null && <small>{questionMeta.marks} marks</small>}
    <BookBlockSequence blocks={promptBlocks} slug={slug} user={user} version={version} offlineAssets={offlineAssets} responsiveTables={responsiveTables} questionLinkFor={questionLinkFor}
      blockProps={part => ({ highlights: getHighlights?.(part.id) })} />
    {options && (studyMode ? <StudyChoices id={id} options={options.map((opt, i) => <MathText key={i} text={opt} />)} correct={correct} /> :
      <ol type="A">{options.map((option, i) => <li key={i}><MathText text={option} /></li>)}</ol>)}
    {referenceLinks ? (!directReference && <BookBlockSequence blocks={referenceLinks} slug={slug} user={user} version={version} offlineAssets={offlineAssets} questionLinkFor={questionLinkFor} />) :
    <details key={studyMode ? 'study' : 'read'} className="books-answer" open={inlineAnswers && !studyMode || undefined}>
      <summary>{studyMode ? 'Reveal answer when ready' : 'Answer'}</summary>
      <div className="books-answer-content">
      {options && <p>Correct answer: <MathText text={options[correct]} /></p>}
      {answer && <p><MathText text={answer} /></p>}
      <BookBlockSequence blocks={answerBlocks} slug={slug} user={user} version={version} offlineAssets={offlineAssets} responsiveTables={responsiveTables} questionLinkFor={questionLinkFor}
        blockProps={part => ({ highlights: getHighlights?.(part.id) })} />
      </div>
    </details>}
    <div className="books-question-actions">
    {toggleQuestion && <button type="button" aria-pressed={questionComplete} onClick={toggleQuestion}>
      {questionComplete ? 'Mark question incomplete' : 'Mark question complete'}
    </button>}
    {toggleQuestionBookmark && <button type="button" className="books-question-bookmark" aria-pressed={questionBookmarked}
        aria-label={questionBookmarked ? 'Remove question bookmark' : 'Bookmark question'} title={questionBookmarked ? 'Bookmarked question' : 'Bookmark question'}
        onClick={toggleQuestionBookmark}>{questionBookmarked ? <BookmarkCheck size={16} aria-hidden="true" /> : <Bookmark size={16} aria-hidden="true" />}
        <span>{questionBookmarked ? 'Bookmarked' : 'Bookmark question'}</span>
    </button>}
    </div>
  </section>;
  return <p id={id} className={'books-block-' + type}>{passage}</p>;
}
