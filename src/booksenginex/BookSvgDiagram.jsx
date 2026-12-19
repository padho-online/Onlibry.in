import React, { useLayoutEffect, useRef, useState } from 'react';
import { BookDialog } from './BookDialogs';
import { measureBookSvg } from './adaptive-svg';

export default function BookSvgDiagram({ svg, alt = 'Book diagram' }) {
  const reader = useRef(null);
  const [measurement, setMeasurement] = useState(null);
  const [zoom, setZoom] = useState(0);

  useLayoutEffect(() => {
    const container = reader.current;
    let frame;
    let stopped = false;
    let previousWidth;
    function measure() {
      if (stopped) return;
      const diagram = measureBookSvg(svg);
      setMeasurement({ svg, diagram });
    }
    function schedule() {
      if (stopped) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect;
      if (width !== previousWidth) {
        previousWidth = width;
        schedule();
      }
    });
    observer.observe(container);
    document.fonts?.ready.then(schedule);
    document.fonts?.addEventListener('loadingdone', schedule);
    schedule();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', schedule);
    };
  }, [svg]);

  const diagram = measurement?.svg === svg && measurement.diagram;
  const aspectRatio = diagram && diagram.viewBox[2] / diagram.viewBox[3];
  return <div className="books-svg-diagram" ref={reader}>
    {diagram ? <>
      <button className="books-svg-expand" type="button" aria-label={'Expand ' + alt.toLowerCase()} onClick={() => setZoom(1)}>
        <img src={diagram.src} alt={alt} className="books-svg-diagram-image" style={{ aspectRatio }} />
      </button>
      {zoom > 0 && <BookDialog title={alt} onClose={() => setZoom(0)}>
        <div className="books-actions" aria-label="Diagram zoom">
          <button type="button" disabled={zoom <= 1} onClick={() => setZoom(value => value - 0.5)}>Zoom out</button>
          <button type="button" onClick={() => setZoom(1)}>Fit diagram</button>
          <button type="button" disabled={zoom >= 4} onClick={() => setZoom(value => value + 0.5)}>Zoom in</button>
          <output aria-label="Diagram zoom level">{zoom * 100}%</output>
        </div>
        <div className="books-svg-zoom">
          <img src={diagram.src} alt={alt} style={{ width: `min(${zoom * 100}%, ${70 * aspectRatio * zoom}dvh)`, aspectRatio }} />
        </div>
      </BookDialog>}
    </> : measurement?.svg === svg && <p>Diagram unavailable.</p>}
  </div>;
}
