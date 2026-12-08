import { useEffect, useRef, useState } from 'react';
import { isOpenPreviewPage } from '../../lib/file-preview-pattern.js';
import {usePdfBranding} from './PdfPageFrame';
import LaterPreviewImage from './LaterPreviewImage';

function LockedPreviewPage({ number, width, children }) {
  const section = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {rootMargin:'200px'});
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  return <section ref={section} data-page={number} className="relative mx-auto mb-5 shrink-0" style={{width,maxWidth:'none'}}>
    <div className="mb-2 text-center text-xs text-slate-600">Page {number}</div>
    <div className="aspect-[1/1.414] overflow-auto border border-slate-200 bg-slate-50 p-3 sm:p-5">
      {near && children}
    </div>
  </section>;
}

export default function PatternPdfPreview({ fileId, fileName, totalPages, loadPreviewImage, renderLockedPage, onClose }) {
  const branding=usePdfBranding(undefined,fileId);
  const root = useRef(null);
  const scroll = useRef(null);
  const [width, setWidth] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [page, setPage] = useState(1);
  const [jump, setJump] = useState('1');
  const [retry, setRetry] = useState(0);
  const [menu, setMenu] = useState(false);
  const pageWidth = width * zoom;
  const btn = 'rounded border border-slate-200 bg-white px-2 py-1.5 text-sm';

  useEffect(() => {
    const el = scroll.current;
    const measure = () => setWidth(Math.max(120, Math.min(1000, el.clientWidth - 24)));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  function go(number) {
    const next = Math.min(totalPages, Math.max(1, Math.trunc(Number(number)) || 1));
    scroll.current.querySelector(`[data-page="${next}"]`)?.scrollIntoView({block:'start'});
    setPage(next);
    setJump(String(next));
  }

  function onScroll() {
    const el = scroll.current;
    const top = el.getBoundingClientRect().top + 20;
    const pages = el.querySelectorAll('[data-page]');
    let start = 0;
    let end = pages.length - 1;
    while (start < end) {
      const mid = (start + end) >> 1;
      if (pages[mid].getBoundingClientRect().bottom <= top) start = mid + 1;
      else end = mid;
    }
    const next = Number(pages[start]?.dataset.page);
    if (next && next !== page) {
      setPage(next);
      setJump(String(next));
    }
  }

  return <div ref={root} className="flex h-full min-h-0 flex-col bg-white text-slate-900" style={{colorScheme:'light'}}>
    <div className="relative z-10 flex min-w-0 shrink-0 items-center gap-2 border-b border-slate-200 px-2 py-1">
      <strong className="min-w-0 flex-1 truncate text-sm" title={fileName}>{fileName}</strong>
      <button type="button" className={btn + ' lg:hidden'} aria-label="Reader menu" aria-expanded={menu} onClick={() => setMenu(open => !open)}>☰</button>
      <div className={(menu ? 'absolute right-2 top-full z-10 flex max-w-[calc(100vw-16px)] flex-wrap rounded border bg-white p-2 shadow-lg' : 'hidden') +
        ' items-center gap-1 lg:static lg:flex lg:max-w-none lg:border-0 lg:p-0 lg:shadow-none'}>
        <button type="button" className={btn} aria-label="Previous page" onClick={() => go(page-1)}>‹</button>
        <form className="flex items-center gap-1" onSubmit={event => {event.preventDefault();go(jump);}}>
          <input aria-label="Page number" type="number" min="1" max={totalPages}
            className="w-14 rounded border px-1" value={jump} onChange={event => setJump(event.target.value)} />
          <span className="text-xs">/ {totalPages}</span>
        </form>
        <button type="button" className={btn} aria-label="Next page" onClick={() => go(page+1)}>›</button>
        <button type="button" className={btn} aria-label="Zoom out" onClick={() => setZoom(value => Math.max(.5,value-.25))}>−</button>
        <span className="text-xs">{Math.round(zoom*100)}%</span>
        <button type="button" className={btn} aria-label="Zoom in" onClick={() => setZoom(value => Math.min(3,value+.25))}>+</button>
        <button type="button" className={btn} onClick={() => setZoom(1)}>Fit width</button>
        <button type="button" className={btn} onClick={() => setRotation(value => (value+90)%360)}>Rotate</button>
        <button type="button" className={btn} onClick={() => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else root.current?.requestFullscreen?.().catch(() => {});
        }}>Fullscreen</button>
        <button type="button" className={btn} onClick={() => setRetry(value => value+1)}>Retry pages</button>
      </div>
      <button type="button" className={btn} aria-label="Close viewer" onClick={onClose}>✕</button>
    </div>
    <div ref={scroll} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto p-3">
      {Array.from({length:totalPages}, (_,index) => {
        const number = index + 1;
        return isOpenPreviewPage(number)
          ? <LaterPreviewImage key={number} number={number} loadImage={loadPreviewImage}
              width={pageWidth} rotation={rotation} retryKey={retry} branding={branding} title={fileName} total={totalPages} />
          : <LockedPreviewPage key={number} number={number} width={pageWidth}>
              {renderLockedPage(number)}
            </LockedPreviewPage>;
      })}
    </div>
    <div className="shrink-0 px-3 py-1 text-xs">Page {page} / {totalPages}
      <progress className="block w-full" value={page} max={totalPages} />
    </div>
  </div>;
}
