import {useEffect,useMemo,useState} from 'react';
import {readBrandingStudio,saveBrandingStudio} from '../../services/pdfBranding';
import {brandingDefaults,fonts,normalizeDesign,placeholders} from '../../services/pdfBrandingDesign';
import {PdfUploadPreview} from './PdfTemplatePicker';

const field='mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-slate-900';
const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50';
const primary='rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50';
const align=['left','center','right'];
const capital=text=>text.charAt(0).toUpperCase()+text.slice(1);
const sideNames=['Left','Right','Top','Bottom'];

async function createPreviewFile(){
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();
  const page=pdf.addPage([595,842]);
  page.drawText('Sample study material',{x:48,y:740,size:24});
  page.drawText('Upload an original PDF to preview this design on your own content.',{x:48,y:705,size:13});
  return new File([await pdf.save()],'Sample study material.pdf',{type:'application/pdf'});
}

function Control({design,change,id,label,type='text',options,max,min=0}){
  const value=design[id];
  if(type==='checkbox')return <label className="flex items-center gap-2 py-1 text-sm">
    <input type="checkbox" className="size-4 accent-emerald-700" checked={value} onChange={event=>change(id,event.target.checked)}/>{label}
  </label>;
  return <label className="block min-w-0 text-sm">{label}
    {options?<select className={field} value={value} onChange={event=>change(id,event.target.value)}>
      {options.map(option=><option key={option} value={option}>{capital(option)}</option>)}
    </select>:<input className={field+(type==='color'?' h-9':'')} type={type} value={value}
      min={type==='number'?min:undefined} max={max} step={type==='number'?'any':undefined} maxLength={type==='text'?180:undefined}
      onBlur={()=>{if(type==='number'&&value==='')change(id,min);}}
      onChange={event=>change(id,type==='number'
        ?event.target.value===''?'':Math.min(max,Math.max(min,event.target.valueAsNumber))
        :event.target.value)}/>}
  </label>;
}

function Section({title,children}){
  return <details className="rounded-xl border border-slate-200 bg-white p-3">
    <summary className="cursor-pointer font-semibold text-slate-900">{title}</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
  </details>;
}

function BandControls({band,design,change}){
  const field=(key,label,type,options,max)=><Control key={key} id={band+key} {...{design,change,label,type,options,max}}/>;
  return <Section title={capital(band)}>
    {field('Enabled','Show '+band,'checkbox')}
    {field('Height','Height (pt)','number',null,180)}
    {field('Width','Strip width (%)','number',null,100)}
    {field('Align','Strip position','select',align)}
    <Control {...{design,change}} id={band+'OffsetX'} label="Horizontal offset (pt)" type="number" min={-500} max={500}/>
    <Control {...{design,change}} id={band+'OffsetY'} label="Vertical offset (pt)" type="number" min={-500} max={500}/>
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
  const [local,setLocal]=useState(null),[sample,setSample]=useState(null);
  const template=useMemo(()=>design?{id,design:normalizeDesign(design)}:null,[id,design]);
  const [message,setMessage]=useState(''),[saving,setSaving]=useState(false);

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
    setSaving(true);
    setMessage('');
    try{
      const result=await saveBrandingStudio(studio.revision,{id,name,design:template.design,action});
      setStudio(result);
      if(action==='delete')select(result.active||'existing',result);
      setMessage({save:'Template saved.',apply:'Default template saved for future uploads.',delete:'Template deleted.'}[action]);
    }catch(error){setMessage(error.message);}
    finally{setSaving(false);}
  }
  useEffect(() => {
    readBrandingStudio().then(next=>{setStudio(next);select(next.active||'existing',next);}).catch(e=>setMessage(e.message));
    createPreviewFile().then(setSample).catch(e=>setMessage(e.message));
  }, []);

  const previewFile=local||sample;
  const control=(id,label,type,max)=><Control key={id} {...{id,label,type,max,design,change}}/>;
  return <main className="space-y-4 p-3 text-slate-900 sm:p-5">
    <h1 className="text-2xl font-bold">PDF Branding Template Studio</h1>
    {message&&<p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm">{message}</p>}
    {design&&<div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,3fr)_minmax(15rem,1.8fr)]">
      <aside className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-3">
        <h2 className="font-semibold">Templates</h2>
        <label className="block text-sm">Template<select className={field} value={id} disabled={saving} onChange={event=>select(event.target.value)}>
          {Object.entries(studio.templates).map(([key,value])=><option key={key} value={key}>{value.name}{(studio.active||'existing')===key?' (default)':''}</option>)}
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
        <h2 className="font-semibold">Live PDF preview (first page)</h2>
        <label className="block text-sm">Original PDF<input className={field} type="file" accept="application/pdf,.pdf"
          onChange={event=>setLocal(event.target.files[0]||null)}/></label>
        {local&&<button type="button" className={button} onClick={()=>setLocal(null)}>Use sample PDF</button>}
        {previewFile&&<PdfUploadPreview file={previewFile} template={template} title={previewFile.name} delay={40} previewOnly/>}
      </section>
      <section className="min-w-0 space-y-3">
        <h2 className="font-semibold">Design properties</h2>
        <Control {...{design,change}} id="placement" label="Branding placement" options={['outside','overlay']}/>
        <p className="text-xs text-slate-600">{design.placement==='overlay'
          ? 'Keep the original page size. Branding can cover content near the edges.'
          : 'Extend the page to place branding outside the original PDF.'}</p>
        {['header','footer'].map(band=><BandControls key={band} {...{band,design,change}}/>)}
        <Section title="Side margins">
          {control('linkedMargins','Link margins','checkbox')}
            {sideNames.map(side=>control('margin'+side,side+' margin (pt)','number',100))}
          {['left','right'].map(side=><fieldset key={side} className="space-y-2 rounded-lg border border-slate-200 p-2">
            {control(side+'Strip',capital(side)+' strip','checkbox')}
            {design[side+'Strip']&&<>{control(side+'StripWidth','Width (pt)','number',60)}{control(side+'StripColor','Colour','color')}{control(side+'StripOpacity','Opacity (%)','number',100)}
              {control(side+'StripGradient','Use gradient','checkbox')}
              {design[side+'StripGradient']&&control(side+'StripGradientColor','Gradient end colour','color')}
            </>}
          </fieldset>)}
        </Section>
        <Section title="Page design">
          {design.placement==='outside'&&control('pageBackground','Page background','color')}
          {control('contentSpacing','Content spacing (pt)','number',80)}
          {control('pageBorder','Page border','checkbox')}
          {design.pageBorder&&<>{control('pageBorderColor','Border colour','color')}{control('pageBorderWidth','Border thickness (pt)','number',12)}</>}
        </Section>
        <Section title="Watermark">
          {control('watermarkEnabled','Show watermark','checkbox')}
          {design.watermarkEnabled&&<>
            {control('watermarkText','Text')}
            {control('watermarkColor','Colour','color')}
            {control('watermarkSize','Font size (pt)','number',50)}
            {control('watermarkOpacity','Opacity (%)','number',100)}
          </>}
        </Section>
        <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
          <button className={button} disabled={saving||!name.trim()} onClick={()=>save('save')}>Save template</button>
          <button className={primary} disabled={saving||!name.trim()} onClick={()=>save('apply')}>Save as upload default</button>
        </div>
      </section>
    </div>}
  </main>;
}
