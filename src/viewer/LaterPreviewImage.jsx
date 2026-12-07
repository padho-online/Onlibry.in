import { useEffect, useRef, useState } from 'react';

export default function LaterPreviewImage({ number, loadImage, width, rotation, retryKey }) {
  const section = useRef(null);
  const [visible, setVisible] = useState(false);
  const [image, setImage] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {rootMargin:'200px'});
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setImage('');
    setError(false);
  }, [loadImage, number, retryKey]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    loadImage(number).then(url => {
      if (active) setImage(url);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [loadImage, number, retryKey, visible]);

  return <section ref={section} data-page={number} className="relative mx-auto mb-5 shrink-0" style={{width,maxWidth:'none'}}>
    <div className="mb-2 text-center text-xs text-slate-600">Page {number}</div>
    <div className="relative aspect-[1/1.414] overflow-hidden border border-slate-200 bg-white shadow-sm">
      {visible && (error
        ? <p className="p-4 text-sm text-slate-700">Preview page could not load. Use Retry pages.</p>
        : image
          ? <><img src={image} alt={'PDF page ' + number} draggable={false}
              className="block h-full w-full object-contain" style={{transform:'rotate(' + rotation + 'deg)'}} />
            <span className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 text-sm font-bold text-slate-500/40">Onlibry.in</span></>
          : <p role="status" className="p-4 text-sm text-slate-600">Loading preview page…</p>)}
    </div>
  </section>;
}
