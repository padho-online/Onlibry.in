import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, ChevronLeft, ChevronRight, Ellipsis, List, Maximize, Minimize, Minus, NotebookPen, Plus, ScanLine,
  Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ReaderAppearance } from './ReaderSettings';

const stops = [75, 90, 100, 110, 125, 150, 175, 200];
function Tool({ icon: Icon, label, pressed, disabled, onClick }) {
  return <button className="books-reader-tool" type="button" aria-label={label} title={label} aria-pressed={pressed}
    disabled={disabled} onClick={onClick}><Icon size={17} aria-hidden="true" /></button>;
}

export default function ReaderToolbar({ book, frame, current, total, title, navOpen, toggleNav, toolsOpen, toggleTools,
  previous, next, zoom, fit, setScale, readingMode, setReadingMode, revision, extras, onSearch, onBookmark, bookmarked }) {
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenFallback, setFullscreenFallback] = useState(false);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, [frame]);
  async function toggleFullscreen() {
    if (fullscreen) { await document.exitFullscreen?.(); return; }
    if (fullscreenFallback) { setFullscreenFallback(false); return; }
    try {
      if (!frame.current?.requestFullscreen) throw Error();
      await frame.current.requestFullscreen();
    } catch { setFullscreenFallback(true); }
  }
  return <><button type="button" className="books-mobile-contents" aria-label={navOpen ? 'Hide contents' : 'Show contents'} aria-expanded={navOpen} onClick={toggleNav}><List size={17} aria-hidden="true" /></button><header className="books-canvas-toolbar" data-expanded={fullscreenFallback || undefined}>
    <div className="books-reader-identity">
      <Link className="books-reader-tool" to={'/books/' + book.slug} aria-label="Back to book" title="Back to book"><ArrowLeft size={17} /></Link>
      <div><strong title={book.title}>{book.title}</strong><small>{title || 'Contents'}</small></div>
    </div>
    </header>
    <div className="books-reader-tools books-reader-bottom" role="group" aria-label="Reader toolbar">
      <span className="books-desktop-contents"><Tool icon={List} label={navOpen ? 'Hide contents' : 'Show contents'} pressed={navOpen} onClick={toggleNav} /></span>
      <Tool icon={Search} label="Search this book" onClick={onSearch} />
      {previous && <Link to={previous} className="books-reader-tool" aria-label="Previous topic" title="Previous topic"><ChevronLeft size={17} /></Link>}
      {current > 0 && <span className="books-reader-position" title="Topic position">{current}/{total}</span>}
      {next && <Link to={next} className="books-reader-tool" aria-label="Next topic" title="Next topic"><ChevronRight size={17} /></Link>}
      <span className="books-reader-separator" />
      <Tool icon={Minus} label="Zoom out" disabled={zoom === stops[0]} onClick={() => setScale(stops[stops.indexOf(zoom) - 1])} />
      <button className="books-reader-tool books-zoom-value" aria-label={'Reset zoom (' + zoom + ' percent)'} title="Reset zoom"
        type="button" onClick={() => setScale(100)}>{zoom}%</button>
      <Tool icon={Plus} label="Zoom in" disabled={zoom === stops.at(-1)} onClick={() => setScale(stops[stops.indexOf(zoom) + 1])} />
      <Tool icon={ScanLine} label="Fit width" pressed={fit} onClick={() => setScale(100, !fit)} />
      <Tool icon={fullscreen || fullscreenFallback ? Minimize : Maximize} label={fullscreen || fullscreenFallback ? 'Exit fullscreen' : 'Fullscreen'}
        onClick={toggleFullscreen} />
      <ReaderAppearance />
      <Tool icon={NotebookPen} label="Study tools" pressed={toolsOpen} onClick={toggleTools} />
      <details className="books-menu books-reader-more">
        <summary aria-label="More reader options" title="More reader options"><Ellipsis size={17} aria-hidden="true" /></summary>
        <div className="books-form">
          <label>Reading mode<select value={readingMode} onChange={event => {
            setReadingMode(event.target.value);
            event.currentTarget.closest('details').open = false;
          }}>
            <option value="read">Read</option><option value="study">Self study</option>
            <option value="continuous">Continuous reading</option>
            {revision && <option value="revision">Revise difficult questions</option>}
          </select></label>
          {onBookmark && <button type="button" aria-pressed={bookmarked} onClick={onBookmark}>
            <Bookmark size={15} aria-hidden="true" />{bookmarked ? 'Remove topic bookmark' : 'Bookmark topic'}
          </button>}
          {extras}
        </div>
      </details>
    </div>
  </>;
}
