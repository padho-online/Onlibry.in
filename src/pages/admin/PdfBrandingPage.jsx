import { useEffect, useState } from 'react';
import { readPdfBranding, savePdfBranding, validateBranding } from '../../services/pdfBranding';
import { addWatermarkToPDF } from '../../services/pdfUploadService';
import { getFileDelivery } from '../../services/subscriptionService';
import { getFilesFromD1 } from '../../services/d1Service';

const fieldClass = 'block w-full rounded border p-2';
const parts = ['header', 'footer'];

function BandEditor({part, settings, change}) {
  const field = key => ({
    value: settings[part + key],
    onChange: event => change(part + key, event.target.value)
  });
  return <fieldset className="space-y-3 rounded border bg-white p-4">
    <legend className="px-1 font-semibold capitalize">{part}</legend>
    <label><input type="checkbox" checked={settings[part+'Enabled']}
      onChange={e => change(part+'Enabled', e.target.checked)} /> Include {part}</label>
    <label className="block">Text<input className={fieldClass} maxLength={140} {...field('Text')} /></label>
    <div className="grid grid-cols-2 gap-3">
      {[['Height','Height (pt)',4,180],['Width','Page width (%)',5,100],['Opacity','Opacity (%)',0,100]].map(([key,label,min,max]) =>
        <label key={key}>{label}<input className={fieldClass} type="number" required min={min} max={max}
          value={settings[part+key]} onChange={e => change(part+key, e.target.value === '' ? '' : Number(e.target.value))} /></label>)}
      {[['Align','Strip position'],['TextAlign','Text alignment']].map(([key,label]) =>
        <label key={key}>{label}<select className={fieldClass} {...field(key)}>
          {['left','center','right'].map(value => <option key={value}>{value}</option>)}
        </select></label>)}
    </div>
  </fieldset>;
}

export default function PdfBrandingPage() {
  const [settings,setSettings] = useState(null);
  const [files,setFiles] = useState([]);
  const [catalogError,setCatalogError] = useState('');
  const [selected,setSelected] = useState('');
  const [local,setLocal] = useState(null);
  const [source,setSource] = useState('catalog');
  const [sample,setSample] = useState(null);
  const [preview,setPreview] = useState('');
  const [previewError,setPreviewError] = useState('');
  const [message,setMessage] = useState('');
  const [saving,setSaving] = useState(false);

  useEffect(() => {
    readPdfBranding().then(setSettings).catch(e => setMessage(e.message));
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
      if (active && bytes) setSample({bytes});
    })().catch(e => active && setPreviewError(e.message));
    return () => { active = false; };
  }, [source,local,selected]);

  useEffect(() => {
    setPreview('');
    if (!settings || !sample) return;
    let active = true, url;
    const timer = setTimeout(async () => {
      try {
        validateBranding(settings);
        const bytes = await addWatermarkToPDF(sample.bytes, settings, true);
        if (!active) return;
        url = URL.createObjectURL(new Blob([bytes], {type:'application/pdf'}));
        setPreview(url);
        setPreviewError('');
      } catch (e) { if (active) setPreviewError(e.message); }
    }, 250);
    return () => { active = false; clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [sample,settings]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try { await savePdfBranding(settings); setMessage('Saved for new PDF uploads.'); }
    catch (e) { setMessage(e.message); }
    finally { setSaving(false); }
  }

  return <main className="space-y-4 p-4">
    <h1 className="text-2xl font-bold">PDF header and footer</h1>
    <div className="grid gap-6 lg:grid-cols-2">
      <form className="space-y-4" onSubmit={save}>
        <p>Settings apply to new uploads. Use printable English text.</p>
        {settings && parts.map(part => <BandEditor key={part} {...{part,settings}}
          change={(key,value) => {setSettings(previous => ({...previous,[key]:value})); setMessage('');}} />)}
        <button disabled={!settings || saving} className="rounded bg-green-700 px-4 py-2 text-white">Save settings</button>
        <p role="status">{message}</p>
      </form>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">First-page preview</h2>
        <label>Sample source<select className={fieldClass} value={source} onChange={e => setSource(e.target.value)}>
          <option value="catalog">Available files</option><option value="local">Local PDF</option>
        </select></label>
        {source === 'catalog' ? <><label>Available file<select className={fieldClass} value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">Choose a file</option>{files.map(f => <option key={f.id} value={f.id}>{f.name || f.id}</option>)}
        </select></label><p className="text-sm">{catalogError || 'Existing files may already contain printed branding. Use an original PDF for a clean preview.'}</p></>
        : <label>Choose a local PDF<input className={fieldClass} type="file" accept="application/pdf,.pdf" onChange={e => setLocal(e.target.files[0] || null)} /></label>}
        {previewError && <p role="alert">{previewError}</p>}
        {preview && <iframe title="PDF branding preview" className="w-full rounded border" height="640" src={preview} />}
      </section>
    </div>
  </main>;
}
