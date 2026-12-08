import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import PdfPageFrame, {usePdfBranding} from './PdfPageFrame';
import DisplayAd from '../adsmanagerx/components/DisplayAd';
import {pdfAdAfter} from '../adsmanagerx/config';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

function ToolIcon({name}) {
  const paths = {download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',fit:'M4 4v16M20 4v16M7 12h10m-7-3-3 3 3 3m4-6 3 3-3 3',rotate:'M3 11a9 9 0 1 1 3 8M3 4v7h7',fullscreen:'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6',retry:'M20 7a9 9 0 1 0 1 10M20 3v5h-5'};
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}

function Page({ doc, number, width, zoom, rotation, locked, renderLockedPage, preview, retryKey, branding, title, total }) {
  const host = useRef(null), canvas = useRef(null);
  const layout=branding?(branding.renderingMode||'frame'):'plain';
  const [near, setNear] = useState(false), [size, setSize] = useState({width:595,height:842}), [error, setError] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '500px 0px' });
    observer.observe(host.current); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near || locked) return;
    let stopped = false, task, page;
    const target = canvas.current;
    setError(false);
    (async () => {
      page = await doc.getPage(number); if (stopped) return;
      const base = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
      setSize(previous=>previous.width===base.width&&previous.height===base.height?previous:{width:base.width,height:base.height});
      const cssWidth = width * zoom;
      const factor = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4000000 / (cssWidth * cssWidth * base.height / base.width)));
      const viewport = page.getViewport({ scale: cssWidth / base.width * factor, rotation: (page.rotate + rotation) % 360 });
      target.width = Math.ceil(viewport.width); target.height = Math.ceil(viewport.height);
      task = page.render({ canvasContext: target.getContext('2d', { alpha: false }), viewport });
      await task.promise;
    })().catch(e => { if (!stopped && e.name !== 'RenderingCancelledException') setError(true); });
    return () => { stopped = true; task?.cancel(); if (target) { target.width = 0; target.height = 0; } };
  }, [doc, number, near, locked, width, zoom, rotation, retryKey, layout]);
  const framed=layout==='frame';
  const frameWidth=framed?branding.marginLeft+branding.marginRight+2*branding.contentSpacing+
    (branding.leftStrip?branding.leftStripWidth:0)+(branding.rightStrip?branding.rightStripWidth:0)+
    (branding.pageBorder?2*branding.pageBorderWidth:0):0;
  return <section ref={host} data-page={number} className="relative mx-auto mb-5 shrink-0" style={{width: width * zoom, maxWidth: 'none'}}>
    <div className="text-center text-xs mb-2 text-slate-600">Page {number}</div>
    <PdfPageFrame design={locked?null:branding} {...{title,number,total,rotation}}
      pageRatio={size.width/size.height} scale={width*zoom/(size.width+frameWidth)}>
    <div className="relative bg-white text-slate-900 border border-slate-200 shadow-sm" style={{aspectRatio: size.width / size.height}}>
      {locked ? <div className="absolute inset-0 overflow-auto bg-slate-50 p-3 text-center text-slate-900 sm:p-5">
        {near && (renderLockedPage?.(number) || <p>Page {number} is locked</p>)}
      </div> : <><canvas ref={canvas} className="absolute inset-0 block w-full h-full" aria-label={`PDF page ${number}`} />{preview && <span className="absolute bottom-8 left-1/2 z-20 -translate-x-1/2 text-slate-500/40 font-bold pointer-events-none">Onlibry.in</span>}{error && <div className="absolute inset-0 z-20 grid place-items-center bg-white">Page could not render. Use Retry pages.</div>}</>}
    </div>
    </PdfPageFrame>
  </section>;
}
export default function PdfViewer({adConfig,adAccess,pdfUrl,fileId, fileName='Document', isSubscribed=false, canDownload=isSubscribed, isPreviewMode=false, totalPages, renderLockedPage, onDownload, onPageChange, initialPage, onClose, brandingOverride, previewFirstPage=false}) {
  const branding=usePdfBranding(brandingOverride,fileId);
  const [doc,setDoc]=useState(null), [error,setError]=useState(''), [progress,setProgress]=useState(null), [retry,setRetry]=useState(0), [pageRetry,setPageRetry]=useState(0);
  const [width,setWidth]=useState(600), [zoom,setZoom]=useState(1), [rotation,setRotation]=useState(0), [current,setCurrent]=useState(1), [jump,setJump]=useState('1');
  const [menuOpen,setMenuOpen]=useState(false), [compact,setCompact]=useState(true);
  const header=useRef(null), titleProbe=useRef(null), toolsProbe=useRef(null);
  useEffect(()=>{const measure=()=>{if(header.current&&titleProbe.current&&toolsProbe.current)setCompact(titleProbe.current.scrollWidth+toolsProbe.current.offsetWidth+64>header.current.clientWidth);}; const ro=new ResizeObserver(measure); if(header.current)ro.observe(header.current); if(toolsProbe.current)ro.observe(toolsProbe.current); measure(); return()=>ro.disconnect();},[fileName,doc?.numPages]);
  const scroll=useRef(null), root=useRef(null), currentRef=useRef(1), callback=useRef(onPageChange);
  callback.current=onPageChange;
  const preview=isPreviewMode&&!isSubscribed;
  const pageCount = doc ? (preview && totalPages ? totalPages : doc.numPages) : 0;
  useEffect(()=>{ let active=true; setDoc(null);setError('');setProgress(null);
    if(!pdfUrl) return;
    const task=pdfjs.getDocument({url:pdfUrl,isEvalSupported:false,cMapUrl:'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.296/cmaps/',cMapPacked:true});
    task.onProgress=({loaded,total})=>{if(active&&total>0)setProgress(Math.min(100,Math.round(loaded/total*100)));};
    task.promise.then(d=>{if(active)setDoc(d);}).catch(()=>{if(active)setError('Unable to load PDF. Please retry.');});
    return ()=>{active=false;task.destroy().catch(()=>{});};
  },[pdfUrl,retry]);
  useEffect(()=>{const el=scroll.current;if(!el)return;const ro=new ResizeObserver(()=>setWidth(Math.max(120,Math.min(1000,el.clientWidth-24))));ro.observe(el);return()=>ro.disconnect();},[]);
  useLayoutEffect(() => {
    if (doc && currentRef.current > 1)
      scroll.current?.querySelector(`[data-page="${currentRef.current}"]`)?.scrollIntoView({block:'start'});
  }, [doc]);
  const restored=useRef(false);
  useLayoutEffect(()=>{
    if (!doc || preview || restored.current || !initialPage) return;
    restored.current=true;
    if (currentRef.current!==1) return;
    const n=Math.max(1,Math.min(pageCount,initialPage));
    currentRef.current=n;
    setCurrent(n);
    setJump(String(n));
    scroll.current?.querySelector('[data-page="'+n+'"]')?.scrollIntoView({block:'start'});
  },[doc,preview,pageCount,initialPage]);
  const go=(n)=>{if(!doc)return;const p=Math.max(1,Math.min(pageCount,Number(n)||1));scroll.current?.querySelector(`[data-page="${p}"]`)?.scrollIntoView({block:'start'});setJump(String(p));};
  const onScroll=()=>{const el=scroll.current;if(!el)return;const top=el.getBoundingClientRect().top;const pages=el.querySelectorAll('[data-page]');let lo=0,hi=pages.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(pages[mid].getBoundingClientRect().bottom<=top+20)lo=mid+1;else hi=mid;}const n=Number(pages[lo]?.dataset.page);if(n&&n!==currentRef.current){currentRef.current=n;setCurrent(n);setJump(String(n));callback.current?.(n,pageCount);}};
  const btn='inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-slate-200 bg-white text-slate-900 text-sm';
  const tools = <>
    <button className={btn} aria-label="Previous page" title="Previous page" onClick={()=>go(current-1)}>‹</button>
    <form className="flex items-center gap-1" onSubmit={e=>{e.preventDefault();go(jump);}}><input aria-label="Page number" className="w-14 border rounded px-1" type="number" min="1" max={pageCount||1} value={jump} onChange={e=>setJump(e.target.value)}/><span className="text-xs"> / {pageCount}</span></form>
    <button className={btn} aria-label="Next page" title="Next page" onClick={()=>go(current+1)}>›</button>
    <button className={btn} aria-label="Zoom out" title="Zoom out" onClick={()=>setZoom(z=>Math.max(.5,z-.25))}>−</button>
    <span className="text-xs">{Math.round(zoom*100)}%</span>
    <button className={btn} aria-label="Zoom in" title="Zoom in" onClick={()=>setZoom(z=>Math.min(3,z+.25))}>+</button>
    <button className={btn} aria-label="Fit width" title="Fit width" onClick={()=>setZoom(1)}><ToolIcon name="fit"/></button>
    <button className={btn} aria-label="Rotate" title="Rotate" onClick={()=>setRotation(r=>(r+90)%360)}><ToolIcon name="rotate"/></button>
    <button className={btn} aria-label="Fullscreen" title="Fullscreen" onClick={()=>{if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});else root.current?.requestFullscreen?.().catch(()=>{});}}><ToolIcon name="fullscreen"/></button>
    <button className={btn} aria-label="Retry pages" title="Retry pages" onClick={()=>setPageRetry(r=>r+1)}><ToolIcon name="retry"/></button>
  </>;
  return <div ref={root} className="h-full min-h-0 flex flex-col bg-white text-slate-900" style={{colorScheme: 'light'}}>
    <div ref={header} className="relative shrink-0 px-2 py-1 border-b border-slate-200 flex items-center gap-2 min-w-0">
      <strong className="min-w-0 flex-1 truncate text-sm" title={fileName}>{fileName}</strong>
      <span ref={titleProbe} className="absolute invisible pointer-events-none whitespace-nowrap text-sm font-bold" aria-hidden="true">{fileName}</span>
      <div ref={toolsProbe} className="absolute invisible pointer-events-none w-[390px] sm:w-[700px]" aria-hidden="true" />
      {compact&&<button className={btn} aria-label="Reader menu" aria-expanded={menuOpen} onClick={()=>setMenuOpen(v=>!v)}>☰</button>}
      <div className={compact?(menuOpen?'absolute right-2 top-full z-50 bg-white border rounded shadow-lg p-2 flex flex-wrap gap-1 max-w-[calc(100vw-16px)]':'hidden'):'flex items-center gap-1 whitespace-nowrap'}> {tools} {!preview&&canDownload&&onDownload&&<button className={btn} onClick={onDownload} aria-label="Download" title="Download"><ToolIcon name="download"/><span className="hidden sm:inline">Download</span></button>}</div>
      {onClose&&<button className={btn} onClick={onClose} aria-label="Close viewer" title="Close viewer">✕</button>}
    </div>
    <div ref={scroll} onScroll={onScroll} className="flex-1 min-h-0 overflow-auto p-3">{error?<div className="text-center p-8">{error} <button className={btn} onClick={()=>setRetry(r=>r+1)}>Retry</button></div>:!doc?<div className="text-center p-8">Loading PDF… {progress!==null?`${progress}%`:''}</div>:Array.from({length:previewFirstPage?1:pageCount},(_,i)=><React.Fragment key={i+1}><Page doc={doc} number={i+1} width={width} zoom={zoom} rotation={rotation} locked={preview&&i>=Math.min(3,doc.numPages)} renderLockedPage={renderLockedPage} preview={preview} retryKey={pageRetry} branding={branding} title={fileName} total={pageCount}/>{!preview && pdfAdAfter(i+1,pageCount,adConfig?.pdfInterval) && <DisplayAd placement="pdf_reader_inline" config={adConfig} access={adAccess}/>}</React.Fragment>)}</div>
    <div className="shrink-0 px-3 py-1 text-xs">Page {current} / {pageCount}<progress className="w-full block" value={current} max={pageCount||1}/></div>
  </div>;
}
