import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { isOpenPreviewPage, previewOpenPageCount, previewPageIndex } from '../../lib/file-preview-pattern.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

function OpenPreviewPage({ doc, number, previewNumber, width, zoom, rotation, retryKey, onRendered }) {
  const host = useRef(null);
  const canvas = useRef(null);
  const [near, setNear] = useState(false);
  const [size, setSize] = useState({ width: 595, height: 842 });
  const [error, setError] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '500px 0px' });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let stopped = false, task, page;
    const target = canvas.current;
    setError(false);
    (async () => {
      page = await doc.getPage(previewNumber);
      if (stopped) return;
      const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
      setSize(previous => previous.width === base.width && previous.height === base.height
        ? previous : { width: base.width, height: base.height });
      const cssWidth = width * zoom;
      const factor = Math.min(window.devicePixelRatio || 1, 2,
        Math.sqrt(4000000 / (cssWidth * cssWidth * base.height / base.width)));
      const viewport = page.getViewport({ scale: cssWidth / base.width * factor, rotation: (page.rotate + rotation) % 360 });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      task = page.render({ canvasContext: target.getContext('2d', { alpha: false }), viewport });
      await task.promise;
      if (!stopped) onRendered?.();
    })().catch(failure => {
      if (!stopped && failure?.name !== 'RenderingCancelledException') setError(true);
    });
    return () => {
      stopped = true;
      task?.cancel();
      if (target) { target.width = 0; target.height = 0; }
    };
  }, [doc, previewNumber, near, width, zoom, rotation, retryKey, onRendered]);

  return <section ref={host} data-page={number} className="relative mx-auto mb-5 shrink-0" style={{ width: width * zoom, maxWidth: 'none' }}>
    <div className="mb-2 text-center text-xs text-slate-600">Page {number}</div>
    <div className="relative bg-white text-slate-900 border border-slate-200 shadow-sm" style={{ aspectRatio: size.width / size.height }}>
      <canvas ref={canvas} className="absolute inset-0 block w-full h-full" aria-label={`PDF page ${number}`} />
      {error && <div className="absolute inset-0 z-20 grid place-items-center bg-white p-4 text-sm text-slate-700">Page could not render. Use Retry pages.</div>}
    </div>
  </section>;
}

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

export default function PatternPdfPreview({ pdfUrl, fileId, fileName, totalPages, renderLockedPage, onClose, onRendered }) {
  const root = useRef(null);
  const scroll = useRef(null);
  const [doc, setDoc] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [loadTry, setLoadTry] = useState(0);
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

  useEffect(() => {
    let active = true;
    setDoc(null);
    setLoadError(false);
    if (!pdfUrl) { setLoadError(true); return; }
    const task = pdfjs.getDocument({
      url: pdfUrl,
      isEvalSupported: false,
      disableRange: true,
      disableStream: true,
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/cmaps/',
      cMapPacked: true
    });
    task.promise.then(loaded => {
      if (!active) return;
      if (Number.isSafeInteger(totalPages) && totalPages > 0 && loaded.numPages !== previewOpenPageCount(totalPages)) {
        loaded.destroy().catch(() => {});
        setLoadError(true);
        return;
      }
      setDoc(loaded);
    }).catch(() => { if (active) setLoadError(true); });
    return () => {
      active = false;
      task.destroy().catch(() => {});
    };
  }, [pdfUrl, totalPages, loadTry]);

  function go(number) {
    const next = Math.min(totalPages, Math.max(1, Math.trunc(Number(number)) || 1));
    scroll.current.querySelector(`[data-page="${next}"]`)?.scrollIntoView({block:'start'});
    setPage(next);
    setJump(String(next));
  }

  function retryPages() {
    setRetry(value => value + 1);
    if (!doc) setLoadTry(value => value + 1);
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
        <button type="button" className={btn} onClick={retryPages}>Retry pages</button>
      </div>
      <button type="button" className={btn} aria-label="Close viewer" onClick={onClose}>✕</button>
    </div>
    <div ref={scroll} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto p-3">
      {!doc ? (loadError
        ? <div className="p-8 text-center text-sm text-slate-700">Preview could not load. <button type="button" className={btn} onClick={() => setLoadTry(value => value + 1)}>Retry</button></div>
        : <div className="p-8 text-center text-sm text-slate-600">Loading preview…</div>)
        : Array.from({length:totalPages}, (_,index) => {
          const number = index + 1;
          return isOpenPreviewPage(number)
            ? <OpenPreviewPage key={number} doc={doc} number={number} previewNumber={previewPageIndex(number)}
                width={pageWidth} zoom={zoom} rotation={rotation} retryKey={retry} onRendered={onRendered} />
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
