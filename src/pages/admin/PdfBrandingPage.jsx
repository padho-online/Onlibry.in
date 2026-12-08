import {useEffect,useState} from 'react';
import {readBrandingStudio,saveBrandingStudio} from '../../services/pdfBranding';
import {brandingDefaults,fonts,normalizeDesign,overlayFileLimit,overlayOffsetLimit,placeholders} from '../../services/pdfBrandingDesign';
import PdfPageFrame from '../../viewer/PdfPageFrame';
import PdfViewer from '../../viewer/PdfViewer';
import {getFileDelivery} from '../../services/subscriptionService';
import {getFilesFromD1} from '../../services/d1Service';

const field='mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-slate-900';
const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50';
const primary='rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50';
const align=['left','center','right'];
const capital=text=>text.charAt(0).toUpperCase()+text.slice(1);
const sideNames=['Left','Right','Top','Bottom'];

function Control({design,change,id,label,type='text',options,max,min=0}){
  const value=design[id];
  if(type==='checkbox')return <label className="flex items-center gap-2 py-1 text-sm">
    <input type="checkbox" className="size-4 accent-emerald-700" checked={value} onChange={event=>change(id,event.target.checked)}/>{label}
  </label>;
  return <label className="block min-w-0 text-sm">{label}
    {options?<select className={field} value={value} onChange={event=>change(id,event.target.value)}>
      {options.map(option=><option key={option} value={option}>{capital(option)}</option>)}
    </select>:<input className={field+(type==='color'?' h-9':'')} type={type} value={value}
      min={type==='number'?min:undefined} max={max} maxLength={type==='text'?180:undefined}
      onChange={event=>change(id,type==='number'?Math.min(max,Math.max(min,event.target.valueAsNumber||0)):event.target.value)}/>}
  </label>;
}

function Section({title,children}){
  return <details className="rounded-xl border border-slate-200 bg-white p-3">
    <summary className="cursor-pointer font-semibold text-slate-900">{title}</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
  </details>;
}

function OverlayOffsets({prefix,design,change}){
  return <>
    <Control {...{design,change}} id={prefix+'OffsetX'} label="Horizontal offset (pt)" type="number"
      min={-overlayOffsetLimit} max={overlayOffsetLimit}/>
    <Control {...{design,change}} id={prefix+'OffsetY'} label="Vertical offset (pt)" type="number"
      min={-overlayOffsetLimit} max={overlayOffsetLimit}/>
  </>;
}

function BandControls({band,design,change}){
  const field=(key,label,type,options,max)=><Control key={key} id={band+key} {...{design,change,label,type,options,max}}/>;
  return <Section title={capital(band)}>
    {field('Enabled','Show '+band,'checkbox')}
    {field('Height','Height (pt)','number',null,180)}
    {field('Width','Strip width (%)','number',null,100)}
    {field('Align','Strip position','select',align)}
    {design.renderingMode==='overlay'&&<OverlayOffsets prefix={band} {...{design,change}}/>}
    {field('Color','Background colour','color')}
    {field('Opacity','Background opacity (%)','number',null,100)}
    {field('Gradient','Use gradient','checkbox')}
    {design[band+'Gradient']&&field('GradientColor','Gradient end colour','color')}
    <div className="sm:col-span-2">{field('Text','Text')}</div>
    {field('TextColor','Text colour','color')}
    {field('Font','Font family','select',Object.keys(fonts))}
    {field('Size','Font size (pt)','number',null,50)}
    {field('Weight','Font weight','select',['normal','bold'])}
    {field('TextAlign','Text alignment','select',align)}
    {field('Padding','Padding (pt)','number',null,40)}
    {field('Logo','Show logo','checkbox')}
    {design[band+'Logo']&&<>{field('LogoSize','Logo size (pt)','number',null,80)}{field('LogoAlign','Logo position','select',align)}</>}
    {field('Border',band==='header'?'Bottom border':'Top border','checkbox')}
    {design[band+'Border']&&<>{field('BorderColor','Border colour','color')}{field('BorderWidth','Border thickness (pt)','number',null,12)}</>}
    {band==='footer'&&<><Control {...{design,change}} id="websiteUrl" label="Website URL"/>
      <Control {...{design,change}} id="pageNumbers" label="Show page numbers" type="checkbox"/>
      {design.pageNumbers&&<Control {...{design,change}} id="pageFormat" label="Page number format"/>}
    </>}
    <p className="text-xs text-slate-600 sm:col-span-2">Placeholders: {placeholders}</p>
  </Section>;
}

export default function PdfBrandingPage(){
  const [studio,setStudio]=useState(null),[id,setId]=useState(''),[name,setName]=useState(''),[design,setDesign]=useState(null);
  const [files,setFiles]=useState([]),[catalogError,setCatalogError]=useState(''),[selected,setSelected]=useState('');
  const [local,setLocal]=useState(null),[source,setSource]=useState('catalog'),[sample,setSample]=useState(null);
  const [previewError,setPreviewError]=useState(''),[message,setMessage]=useState(''),[saving,setSaving]=useState(false);

  function select(key,library=studio){
    const record=library.templates[key];
    setId(key);setName(record.name);setDesign(normalizeDesign(record.design));
  }
  function create(duplicate){
    setId(crypto.randomUUID());
    setName(duplicate?name+' copy':'New template');
    setDesign({... (duplicate?design:brandingDefaults)});
    setMessage('Save the new template to add it to the library.');
  }
  function change(key,value){
    setDesign(previous=>{
      const bindMargins=key==='linkedMargins'&&value||previous.linkedMargins&&sideNames.some(side=>key==='margin'+side);
      const margins=bindMargins?Object.fromEntries(sideNames.map(side=>['margin'+side,key==='linkedMargins'?previous.marginLeft:value])):{};
      return {...previous,[key]:value,...margins};
    });
  }
  async function save(action){
    if(action!=='delete'&&design.renderingMode==='overlay'&&design.overlayFileIds.length&&
      !confirm('Confirm that you have permission to rebrand each listed PDF and that the overlay leaves required notices, attribution, and watermarks visible.'))return;
    setSaving(true);
    setMessage('');
    try{
      const result=await saveBrandingStudio(studio.revision,{id,name,design,action});
      setStudio(result);
      if(action==='delete')select(result.active||'existing',result);
      setMessage({save:'Template saved.',apply:'Template applied to the PDF reader.',delete:'Template deleted.'}[action]);
    }catch(error){setMessage(error.message);}
    finally{setSaving(false);}
  }
  useEffect(() => {
    readBrandingStudio().then(next=>{setStudio(next);select(next.active||'existing',next);}).catch(e=>setMessage(e.message));
    let active = true;
    (async () => {
      const all = [];
      let page = 1, data;
      do {
        data = await getFilesFromD1(page++, 100, '', true);
        if (!Array.isArray(data?.files)) throw new Error('File catalog unavailable.');
        all.push(...data.files);
      } while (active && page <= data.pagination?.totalPages);
      if (active) setFiles(all);
    })().catch(e => active && setCatalogError(e.message));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let url;
    setSample(null);
    setPreviewError('');
    (async () => {
      let bytes;
      if (source === 'local' && local) bytes = await local.arrayBuffer();
      if (source === 'catalog' && selected) {
        const delivery = await getFileDelivery(selected, 'preview');
        if (delivery.sample) bytes = Uint8Array.from(atob(delivery.sample), c => c.charCodeAt(0));
        else {
          if (!delivery.url) throw new Error('Sample PDF unavailable.');
          const response = await fetch(delivery.url);
          if (!response.ok) throw new Error('Could not load the sample PDF.');
          bytes = await response.arrayBuffer();
        }
      }
      if (active && bytes){
        url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        setSample({url,fileId:source==='catalog'?selected:null,
          title:source==='local'?local.name:files.find(file=>String(file.id)===selected)?.name||'Sample PDF'});
      }
    })().catch(e => active && setPreviewError(e.message));
    return () => { active = false; if(url)URL.revokeObjectURL(url); };
  }, [source,local,selected,files]);


  const control=(id,label,type,max)=><Control key={id} {...{id,label,type,max,design,change}}/>;
  const overlay=design?.renderingMode==='overlay';
  const overlayFiles=design?.overlayFileIds||[];
  return <main className="space-y-4 p-3 text-slate-900 sm:p-5">
    <h1 className="text-2xl font-bold">PDF Branding Template Studio</h1>
    {message&&<p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm">{message}</p>}
    {design&&<div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,3fr)_minmax(15rem,1.8fr)]">
      <aside className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-3">
        <h2 className="font-semibold">Templates</h2>
        <label className="block text-sm">Template<select className={field} value={id} disabled={saving} onChange={event=>select(event.target.value)}>
          {Object.entries(studio.templates).map(([key,value])=><option key={key} value={key}>{value.name}{(studio.active||'existing')===key?' (active)':''}</option>)}
          {!studio.templates[id]&&<option value={id}>{name} (unsaved)</option>}
        </select></label>
        <label className="block text-sm">Template name<input className={field} value={name} maxLength={80} onChange={event=>setName(event.target.value)}/></label>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={saving} onClick={()=>create(false)}>Create</button>
          <button className={button} disabled={saving} onClick={()=>create(true)}>Duplicate</button>
          <button className={button} disabled={saving} onClick={()=>setDesign({...brandingDefaults})}>Reset design to default</button>
          {studio.templates[id]&&(studio.active||'existing')!==id&&<button className={button} disabled={saving}
            onClick={()=>{if(confirm('Delete this unused template?'))save('delete');}}>Delete</button>}
        </div>
      </aside>
      <section className="min-w-0 space-y-3">
        <h2 className="font-semibold">Live PDF preview</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">Sample source<select className={field} value={source} onChange={event=>setSource(event.target.value)}>
            <option value="catalog">Available files</option><option value="local">Local PDF</option>
          </select></label>
          {source==='catalog'?<label className="min-w-0 text-sm">Available file<select className={field} value={selected} onChange={event=>setSelected(event.target.value)}>
            <option value="">Choose a file</option>{files.map(file=><option key={file.id} value={file.id}>{file.name||file.id}</option>)}
          </select></label>:<label className="min-w-0 text-sm">Local PDF<input className={field} type="file" accept="application/pdf,.pdf" onChange={event=>setLocal(event.target.files[0]||null)}/></label>}
        </div>
        {(catalogError&&source==='catalog'||previewError)&&<p role="alert" className="text-sm text-red-700">{previewError||catalogError}</p>}
        {sample?<div className="h-[36rem] overflow-hidden rounded-xl border border-slate-200">
          <PdfViewer pdfUrl={sample.url} fileName={sample.title} brandingOverride={design}/>
        </div>:<div className="rounded-xl bg-slate-100 p-4">
          <PdfPageFrame design={design} title="Sample PDF" number={1} total={4} scale={0.72}>
            <div className="aspect-[1/1.414] border border-slate-200 bg-white p-4 text-sm text-slate-600">Original PDF content</div>
          </PdfPageFrame>
        </div>}
      </section>
      <section className="min-w-0 space-y-3">
        <h2 className="font-semibold">Design properties</h2>
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
          <label className="block text-sm font-semibold">Branding Rendering Mode
            <select className={field} value={design.renderingMode} onChange={event=>change('renderingMode',event.target.value)}>
              <option value="frame">Frame Mode — Add branding around the PDF</option>
              <option value="overlay">Overlay Mode — Apply branding directly over the PDF</option>
            </select>
          </label>
          {overlay&&<>
            <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              Overlay can obscure educational content. Check each page and keep copyright notices, attribution, and watermarks visible. Positive offsets move right and down.
            </p>
            <p className="text-sm text-slate-600">Overlay applies to approved PDFs only. Other files use Frame Mode. Choose a catalog file in the preview to approve it.</p>
            {source==='catalog'&&selected&&!overlayFiles.includes(selected)&&<button type="button" className={button}
              disabled={sample?.fileId!==selected||overlayFiles.length>=overlayFileLimit}
              onClick={()=>change('overlayFileIds',[...overlayFiles,selected])}>Approve selected PDF for overlay</button>}
            {!!overlayFiles.length&&<ul className="max-h-40 space-y-2 overflow-auto" aria-label="PDFs approved for overlay">
              {overlayFiles.map(fileId=>{
                const label=files.find(file=>String(file.id)===fileId)?.name||fileId;
                return <li key={fileId} className="flex min-w-0 items-center justify-between gap-2 text-sm">
                  <span className="truncate" title={label}>{label}</span>
                  <button type="button" className={button} aria-label={`Remove overlay approval for ${label}`}
                    onClick={()=>change('overlayFileIds',overlayFiles.filter(value=>value!==fileId))}>Remove</button>
                </li>;
              })}
            </ul>}
          </>}
        </div>
        {['header','footer'].map(band=><BandControls key={band} {...{band,design,change}}/>)}
        <Section title={overlay?'Side overlays':'Side margins'}>
          {!overlay&&<>{control('linkedMargins','Link margins','checkbox')}
            {sideNames.map(side=>control('margin'+side,side+' margin (pt)','number',100))}</>}
          {['left','right'].map(side=><fieldset key={side} className="space-y-2 rounded-lg border border-slate-200 p-2">
            {control(side+'Strip',capital(side)+' strip','checkbox')}
            {design[side+'Strip']&&<>{control(side+'StripWidth','Width (pt)','number',60)}{control(side+'StripColor','Colour','color')}{control(side+'StripOpacity','Opacity (%)','number',100)}
              {overlay&&<>
                {control(side+'StripGradient','Use gradient','checkbox')}
                {design[side+'StripGradient']&&control(side+'StripGradientColor','Gradient end colour','color')}
                <OverlayOffsets prefix={side+'Strip'} {...{design,change}}/>
              </>}
            </>}
          </fieldset>)}
        </Section>
        <Section title="Page design">
          {!overlay&&<>{control('pageBackground','Page background','color')}
            {control('contentSpacing','Content spacing (pt)','number',80)}</>}
          {control('pageBorder','Page border','checkbox')}
          {design.pageBorder&&<>{control('pageBorderColor','Border colour','color')}{control('pageBorderWidth','Border thickness (pt)','number',12)}</>}
        </Section>
        <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
          <button className={button} disabled={saving||!name.trim()} onClick={()=>save('save')}>Save template</button>
          <button className={primary} disabled={saving||!name.trim()} onClick={()=>save('apply')}>Save and apply</button>
        </div>
      </section>
    </div>}
  </main>;
}
