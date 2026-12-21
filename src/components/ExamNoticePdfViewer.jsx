import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileWarning,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  MoveHorizontal,
} from 'lucide-react';
import {
  classifyPdfError,
  downloadOriginalPdf,
  resolvePdfFetchUrl,
} from '../utils/examNoticePdf';
import './ExamNoticePdfViewer.css';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const CMAP_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/cmaps/';
const MAX_CANVAS_PIXELS = 4_000_000;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;
const DEFAULT_ASPECT = { width: 595, height: 842 };

function PdfPageItem({
  doc,
  pageNumber,
  scrollRoot,
  isDesktop,
  baseWidth,
  zoom,
  retryKey,
  defaultAspect,
}) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const [near, setNear] = useState(pageNumber <= 2);
  const [size, setSize] = useState(defaultAspect);
  const [errorKey, setErrorKey] = useState('');

  const renderSignature = `${pageNumber}|${baseWidth}|${zoom}|${retryKey}`;
  const pageError = errorKey === renderSignature;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setNear(entry.isIntersecting);
      },
      {
        root: isDesktop ? scrollRoot : null,
        rootMargin: isDesktop ? '100px 600px' : '600px 0px',
        threshold: 0.01,
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot, isDesktop]);

  const cssWidth = Math.max(160, Math.round(baseWidth * zoom));
  const cssHeight = Math.round(cssWidth * (size.height / size.width));
  const cssScale = cssWidth / size.width;

  useEffect(() => {
    const canvasEl = canvasRef.current;
    const textEl = textLayerRef.current;
    if (!near) {
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
      }
      if (textEl) {
        textEl.replaceChildren();
      }
      return undefined;
    }

    let cancelled = false;
    let renderTask = null;
    let textLayer = null;

    (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;
      setErrorKey('');

      const unscaled = page.getViewport({ scale: 1 });
      if (unscaled.width > 0 && unscaled.height > 0) {
        setSize((prev) =>
          Math.abs(prev.width - unscaled.width) < 0.5 && Math.abs(prev.height - unscaled.height) < 0.5
            ? prev
            : { width: unscaled.width, height: unscaled.height }
        );
      }

      const targetCssWidth = Math.max(160, Math.round(baseWidth * zoom));
      const targetCssScale = targetCssWidth / unscaled.width;
      const targetCssHeight = unscaled.height * targetCssScale;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelCapScale = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, targetCssWidth * targetCssHeight));
      const renderScale = Math.max(0.25, Math.min(dpr, pixelCapScale));

      const canvasViewport = page.getViewport({ scale: targetCssScale * renderScale });
      if (!canvasEl || cancelled) return;
      canvasEl.width = Math.max(1, Math.ceil(canvasViewport.width));
      canvasEl.height = Math.max(1, Math.ceil(canvasViewport.height));

      const ctx = canvasEl.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas 2D context unavailable');

      renderTask = page.render({
        canvasContext: ctx,
        viewport: canvasViewport,
      });
      await renderTask.promise;
      if (cancelled) return;

      if (textEl) {
        textEl.replaceChildren();
        const textViewport = page.getViewport({ scale: targetCssScale });
        textEl.style.setProperty('--scale-factor', String(targetCssScale));
        textEl.style.setProperty('--total-scale-factor', String(targetCssScale));
        textLayer = new pdfjs.TextLayer({
          textContentSource: page.streamTextContent(),
          container: textEl,
          viewport: textViewport,
        });
        await textLayer.render();
      }
    })().catch((err) => {
      if (!cancelled && err?.name !== 'RenderingCancelledException' && err?.name !== 'AbortException') {
        setErrorKey(renderSignature);
      }
    });

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation cleanup errors
      }
      try {
        textLayer?.cancel();
      } catch {
        // Ignore cancellation cleanup errors
      }
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
      }
      if (textEl) {
        textEl.replaceChildren();
      }
    };
  }, [doc, pageNumber, near, baseWidth, zoom, retryKey, renderSignature]);

  return (
    <section
      ref={hostRef}
      data-page={pageNumber}
      aria-label={`Page ${pageNumber}`}
      className="exam-notice-page"
      style={{ width: `${cssWidth}px` }}
    >
      <div className="mb-1.5 text-xs font-medium text-slate-500 select-none">
        Page {pageNumber}
      </div>
      <div
        className="exam-notice-page-surface"
        style={{
          width: `${cssWidth}px`,
          height: `${cssHeight}px`,
          '--scale-factor': String(cssScale),
        }}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 block w-full h-full"
          aria-label={`PDF page ${pageNumber} content`}
        />
        <div ref={textLayerRef} className="textLayer" />
        {!near && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-50 text-xs text-slate-400 select-none">
            Page {pageNumber}
          </div>
        )}
        {pageError && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/95 p-4 text-center text-xs text-slate-700">
            <FileWarning size={20} className="text-amber-600" />
            <span>Page {pageNumber} failed to render.</span>
          </div>
        )}
      </div>
    </section>
  );
}

export default function ExamNoticePdfViewer({ pdfUrl, originalUrl, title, sourceUrl }) {
  const rootRef = useRef(null);
  const scrollRef = useRef(null);
  const programmaticScrollUntilRef = useRef(0);
  const [scrollNode, setScrollNode] = useState(null);
  const setScrollContainerRef = useCallback((node) => {
    scrollRef.current = node;
    setScrollNode(node);
  }, []);

  const [retryCount, setRetryCount] = useState(0);
  const [pageRetryKey, setPageRetryKey] = useState(0);
  const fetchUrl = useMemo(() => resolvePdfFetchUrl(pdfUrl), [pdfUrl]);
  const loadKey = `${fetchUrl}|${retryCount}`;

  const [loadState, setLoadState] = useState({
    key: '',
    doc: null,
    numPages: 0,
    defaultAspect: { width: 595, height: 842 },
    error: '',
    progress: null,
  });

  const isCurrentKey = loadState.key === loadKey;
  const loading = Boolean(fetchUrl) && !isCurrentKey;
  const doc = isCurrentKey ? loadState.doc : null;
  const numPages = isCurrentKey ? loadState.numPages : 0;
  const defaultAspect = isCurrentKey ? loadState.defaultAspect : DEFAULT_ASPECT;
  const error = isCurrentKey ? loadState.error : '';
  const progress = loadState.key === `${loadKey}:progress` ? loadState.progress : null;

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [containerSize, setContainerSize] = useState({ width: 900, height: 640 });
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState('auto'); // 'auto' | 'width'
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const fullscreenSupported =
    typeof document !== 'undefined' && Boolean(document.documentElement?.requestFullscreen);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement;
      setIsFullscreen(Boolean(fsEl && (fsEl === rootRef.current || rootRef.current?.contains(fsEl))));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const el = scrollNode;
    if (!el) return undefined;
    const measure = () => {
      setContainerSize({
        width: el.clientWidth || 360,
        height: el.clientHeight || 600,
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollNode]);

  // Load PDF document once per URL / retry
  useEffect(() => {
    if (!fetchUrl) return undefined;

    let active = true;
    let loadedDoc = null;

    const loadingTask = pdfjs.getDocument({
      url: fetchUrl,
      isEvalSupported: false,
      cMapUrl: CMAP_URL,
      cMapPacked: true,
    });

    loadingTask.onProgress = ({ loaded, total }) => {
      if (active && total > 0) {
        const pct = Math.min(100, Math.round((loaded / total) * 100));
        setLoadState((prev) =>
          prev.key === loadKey
            ? prev
            : { ...prev, key: `${loadKey}:progress`, progress: pct }
        );
      }
    };

    loadingTask.promise
      .then(async (pdfDoc) => {
        if (!active) {
          pdfDoc.destroy().catch(() => {});
          return;
        }
        if (!pdfDoc.numPages || pdfDoc.numPages < 1) {
          pdfDoc.destroy().catch(() => {});
          setLoadState({
            key: loadKey,
            doc: null,
            numPages: 0,
            defaultAspect: { width: 595, height: 842 },
            error: 'The PDF document contains no pages.',
            progress: null,
          });
          return;
        }
        loadedDoc = pdfDoc;
        let aspect = { width: 595, height: 842 };
        try {
          const firstPage = await pdfDoc.getPage(1);
          if (active) {
            const vp = firstPage.getViewport({ scale: 1 });
            if (vp.width > 0 && vp.height > 0) {
              aspect = { width: vp.width, height: vp.height };
            }
          }
        } catch {
          // Keep default A4 aspect ratio if page 1 metadata probe fails
        }
        if (active) {
          setCurrentPage(1);
          setPageInput('1');
          setLoadState({
            key: loadKey,
            doc: pdfDoc,
            numPages: pdfDoc.numPages,
            defaultAspect: aspect,
            error: '',
            progress: null,
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadState({
          key: loadKey,
          doc: null,
          numPages: 0,
          defaultAspect: { width: 595, height: 842 },
          error: classifyPdfError(err),
          progress: null,
        });
      });

    return () => {
      active = false;
      loadingTask.destroy().catch(() => {});
      loadedDoc?.destroy?.().catch(() => {});
    };
  }, [fetchUrl, loadKey]);

  // Calculate base page width (at zoom = 1) depending on desktop vs mobile & fitMode
  const baseWidth = useMemo(() => {
    const aspect = defaultAspect.width / Math.max(1, defaultAspect.height);
    if (!isDesktop) {
      return Math.max(240, containerSize.width - 24);
    }
    if (fitMode === 'width') {
      return Math.max(320, containerSize.width - 64);
    }
    const availableHeight = Math.max(360, containerSize.height - 76);
    const heightFittedWidth = Math.round(availableHeight * aspect);
    const maxDesktopWidth = Math.max(420, containerSize.width - 64);
    return Math.min(heightFittedWidth, maxDesktopWidth);
  }, [isDesktop, fitMode, containerSize.width, containerSize.height, defaultAspect]);

  // Track current page on scroll
  const updateCurrentPageFromScroll = useCallback(() => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    const container = scrollRef.current;
    if (!container || !numPages) return;
    const pages = container.querySelectorAll('[data-page]');
    if (!pages.length) return;

    if (isDesktop) {
      const containerRect = container.getBoundingClientRect();
      const centerX = containerRect.left + containerRect.width / 2;
      let bestPage = 1;
      let bestDist = Infinity;
      for (const node of pages) {
        const rect = node.getBoundingClientRect();
        const pageCenter = rect.left + rect.width / 2;
        const dist = Math.abs(pageCenter - centerX);
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = Number(node.dataset.page) || 1;
        }
      }
      setCurrentPage((prev) => {
        if (prev !== bestPage) setPageInput(String(bestPage));
        return bestPage;
      });
    } else {
      const topThreshold = 140;
      let bestPage = 1;
      let bestDist = Infinity;
      for (const node of pages) {
        const rect = node.getBoundingClientRect();
        const dist = Math.abs(rect.top - topThreshold);
        if (rect.bottom >= 60 && dist < bestDist) {
          bestDist = dist;
          bestPage = Number(node.dataset.page) || 1;
        }
      }
      setCurrentPage((prev) => {
        if (prev !== bestPage) setPageInput(String(bestPage));
        return bestPage;
      });
    }
  }, [isDesktop, numPages]);

  useEffect(() => {
    if (isDesktop) return undefined;
    const onWindowScroll = () => updateCurrentPageFromScroll();
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    return () => window.removeEventListener('scroll', onWindowScroll);
  }, [isDesktop, updateCurrentPageFromScroll]);

  // Support Shift + mouse-wheel horizontal scrolling on desktop (non-passive so preventDefault works)
  useEffect(() => {
    const el = scrollNode;
    if (!el || !isDesktop) return undefined;
    const onWheel = (e) => {
      if (e.shiftKey && Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scrollNode, isDesktop]);

  const goToPage = useCallback(
    (target) => {
      if (!numPages) return;
      const clamped = Math.max(1, Math.min(numPages, Math.trunc(Number(target) || 1)));
      programmaticScrollUntilRef.current = Date.now() + 450;
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      const el = scrollRef.current?.querySelector(`[data-page="${clamped}"]`);
      if (el) {
        el.scrollIntoView({
          behavior: 'smooth',
          block: isDesktop ? 'nearest' : 'start',
          inline: isDesktop ? 'center' : 'nearest',
        });
      }
    },
    [numPages, isDesktop]
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (['INPUT', 'TEXTAREA'].includes(e.target?.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToPage(currentPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPage(currentPage - 1);
      }
    },
    [currentPage, goToPage]
  );

  const handleZoomIn = () => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
  const handleResetZoom = () => {
    setFitMode('auto');
    setZoom(1);
  };
  const handleFitWidth = () => {
    setFitMode((m) => (m === 'width' ? 'auto' : 'width'));
    setZoom(1);
  };

  const handleToggleFullscreen = () => {
    if (!fullscreenSupported) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      rootRef.current?.requestFullscreen?.().catch(() => {});
    }
  };

  const handleDownload = async () => {
    if (downloading || !pdfUrl) return;
    setDownloading(true);
    try {
      await downloadOriginalPdf(pdfUrl, title);
    } finally {
      setDownloading(false);
    }
  };

  if (!pdfUrl) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <FileWarning size={32} className="mx-auto mb-3 text-slate-400" />
        <p className="text-base font-medium text-slate-800">Notice document is not available.</p>
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-green-600 px-4 py-2 text-sm font-medium text-green-700 hover:bg-green-50 transition"
          >
            <ExternalLink size={15} />
            Visit Official Source
          </a>
        )}
      </div>
    );
  }

  const btnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 disabled:opacity-40 disabled:pointer-events-none transition min-h-[36px]';

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label="Exam notice PDF document viewer"
      className="exam-notice-viewer rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden focus:outline-none"
    >
      {/* Responsive Toolbar */}
      <div
        role="toolbar"
        aria-label="Document controls"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5"
      >
        {/* Page Navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className={btnCls}
            onClick={() => goToPage(currentPage - 1)}
            disabled={!doc || currentPage <= 1}
            aria-label="Previous page"
            title="Previous page"
          >
            <ChevronLeft size={16} />
            <span className="hidden sm:inline">Prev</span>
          </button>

          <form
            className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-700"
            onSubmit={(e) => {
              e.preventDefault();
              goToPage(pageInput);
            }}
          >
            <span className="hidden sm:inline text-slate-500">Page</span>
            <input
              type="number"
              min={1}
              max={numPages || 1}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setPageInput(String(currentPage))}
              disabled={!doc}
              aria-label="Current page number"
              className="w-12 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-center text-xs sm:text-sm font-medium text-slate-800 focus:border-green-600 focus:outline-none"
            />
            <span className="text-slate-500 whitespace-nowrap">/ {numPages || '—'}</span>
          </form>

          <button
            type="button"
            className={btnCls}
            onClick={() => goToPage(currentPage + 1)}
            disabled={!doc || currentPage >= numPages}
            aria-label="Next page"
            title="Next page"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className={btnCls}
            onClick={handleZoomOut}
            disabled={!doc || zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut size={16} />
          </button>
          <span
            className="min-w-[46px] text-center text-xs sm:text-sm font-medium text-slate-700 tabular-nums"
            aria-label="Zoom percentage"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className={btnCls}
            onClick={handleZoomIn}
            disabled={!doc || zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            title="Zoom in"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            className={`${btnCls} ${fitMode === 'width' ? 'border-green-600 bg-green-50 text-green-800' : ''}`}
            onClick={handleFitWidth}
            disabled={!doc}
            aria-label="Fit width"
            title="Fit width"
            aria-pressed={fitMode === 'width'}
          >
            <MoveHorizontal size={15} />
            <span className="hidden md:inline">Fit Width</span>
          </button>
          <button
            type="button"
            className={btnCls}
            onClick={handleResetZoom}
            disabled={!doc || (zoom === 1 && fitMode === 'auto')}
            aria-label="Reset zoom"
            title="Reset zoom"
          >
            <RotateCcw size={15} />
            <span className="hidden lg:inline">Reset</span>
          </button>
        </div>

        {/* Document Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs sm:text-sm font-medium text-white hover:bg-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 disabled:opacity-50 transition min-h-[36px]"
            aria-label="Download original PDF"
            title="Download original PDF"
          >
            <Download size={15} />
            <span>{downloading ? 'Downloading…' : 'Download PDF'}</span>
          </button>

          {fullscreenSupported && (
            <button
              type="button"
              className={btnCls}
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              <span className="hidden md:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Document Viewport */}
      {loading && (
        <div className="flex flex-col items-center justify-center gap-3 bg-slate-50 px-4 py-16 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-green-600 border-t-transparent" />
          <p className="text-sm font-medium text-slate-700">
            Loading official notice PDF… {progress !== null ? `${progress}%` : ''}
          </p>
          <div className="mt-2 flex gap-4 overflow-hidden opacity-60">
            <div className="h-44 w-32 rounded border border-slate-200 bg-white shadow-sm animate-pulse" />
            <div className="hidden md:block h-44 w-32 rounded border border-slate-200 bg-white shadow-sm animate-pulse" />
          </div>
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="flex flex-col items-center justify-center gap-3 bg-slate-50 px-4 py-14 text-center">
          <FileWarning size={32} className="text-amber-600" />
          <p className="max-w-lg text-sm font-medium text-slate-800">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setRetryCount((c) => c + 1);
                setPageRetryKey((k) => k + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 transition"
            >
              <RefreshCw size={15} />
              Retry
            </button>
            <a
              href={originalUrl || pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
            >
              <ExternalLink size={15} />
              Open Original Document
            </a>
            {sourceUrl && (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                <ExternalLink size={15} />
                Source
              </a>
            )}
          </div>
        </div>
      )}

      {!loading && !error && doc && (
        <div
          ref={setScrollContainerRef}
          onScroll={updateCurrentPageFromScroll}
          className="exam-notice-scroll"
          aria-label={isDesktop ? 'Horizontal PDF pages' : 'Vertical PDF pages'}
        >
          {Array.from({ length: numPages }, (_, index) => (
            <PdfPageItem
              key={index + 1}
              doc={doc}
              pageNumber={index + 1}
              scrollRoot={scrollNode}
              isDesktop={isDesktop}
              baseWidth={baseWidth}
              zoom={zoom}
              retryKey={pageRetryKey}
              defaultAspect={defaultAspect}
            />
          ))}
        </div>
      )}
    </div>
  );
}
