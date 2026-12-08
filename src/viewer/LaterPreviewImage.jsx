import { useEffect, useRef, useState } from 'react';

import PdfPageFrame from './PdfPageFrame';

export default function LaterPreviewImage({ number, loadImage, width, rotation, retryKey, branding, title, total }) {
  const section = useRef(null);
  const [visible, setVisible] = useState(false);
  const [image, setImage] = useState('');
  const [ratio,setRatio]=useState(1/1.414);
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

  const sideways=rotation%180!==0;
  return <section ref={section} data-page={number} className="relative mx-auto mb-5 shrink-0" style={{width,maxWidth:'none'}}>
    <div className="mb-2 text-center text-xs text-slate-600">Page {number}</div>
    <PdfPageFrame design={branding?.renderingMode==='overlay'&&!image?null:branding} {...{title,number,total,rotation}}
      pageRatio={sideways?1/ratio:ratio} scale={width/595*(branding?.renderingMode==='overlay'&&sideways?ratio:1)}>
    <div className="relative overflow-hidden border border-slate-200 bg-white shadow-sm"
      style={{aspectRatio:sideways?1/ratio:ratio}}>
      {visible && (error
        ? <p className="p-4 text-sm text-slate-700">Preview page could not load. Use Retry pages.</p>
        : image
          ? <><img src={image} alt={'PDF page ' + number} draggable={false}
              onLoad={event=>setRatio(event.currentTarget.naturalWidth/event.currentTarget.naturalHeight)}
              className="absolute left-1/2 top-1/2 object-contain"
              style={{width:sideways?100*ratio+'%':'100%',height:sideways?100/ratio+'%':'100%',maxWidth:'none',transform:'translate(-50%, -50%) rotate(' + rotation + 'deg)'}} />
            <span className="pointer-events-none absolute bottom-8 left-1/2 z-20 -translate-x-1/2 text-sm font-bold text-slate-500/40">Onlibry.in</span></>
          : <p role="status" className="p-4 text-sm text-slate-600">Loading preview page…</p>)}
    </div>
    </PdfPageFrame>
  </section>;
}
