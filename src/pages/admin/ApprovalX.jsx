import React,{useState} from 'react';
import {auth} from '../../config/firebase';
import {adminApiFetch} from '../../services/adminApiClient.js';
const btn='px-3 py-2 rounded bg-green-700 text-white disabled:opacity-50';
async function api(body){const token=await auth.currentUser.getIdToken(true);const r=await adminApiFetch('/api/instagram-autorender?action=approval',{cache:'no-store',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})},{module:'InstaPublishX'});const j=await r.json();if(!r.ok)throw Error(j.error||`HTTP ${r.status}`);return j.data;}
function CarouselReview({urls,locked,canUndo,onSave,onUndo}) {
  const [selected,setSelected]=useState([]);
  const [dragged,setDragged]=useState(null);
  const [asset,setAsset]=useState('');
  const [uploading,setUploading]=useState(-1);
  const [error,setError]=useState('');
  function remove(indices) {
    if (!confirm(indices.length === 1 ? "Delete this image from the pending carousel?" : "Delete the selected images from the pending carousel?")) return;
    onSave(urls.filter((_,index)=>!indices.includes(index)));
    setSelected([]);
  }
  function move(from,to) {
    if(locked||from===null||from===to||to<0||to>=urls.length)return;
    const next=[...urls];
    next.splice(to,0,next.splice(from,1)[0]);
    onSave(next);
  }
  async function uploadSlide(file,index) {
    if(!file)return;
    setError('');
    if(file.size>8*1024*1024){setError('Image limit: 8 MB');return;}
    setUploading(index);
    try {
      const fd=new FormData();
      fd.append('file',file);
      fd.append('upload_preset','onlibry_blog');
      fd.append('folder','onlibry-instagram');
      const cloud=import.meta.env.VITE_CLOUDINARY_CLOUD_NAME||'djnwoi3hk';
      const response=await adminApiFetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`,{method:'POST',body:fd},{module:'InstaPublishX'});
      const json=await response.json();
      if(!response.ok||!json.secure_url)throw Error(json.error?.message||'Image upload failed');
      const url=json.secure_url.replace('/image/upload/','/image/upload/c_fill,w_1080,h_1350,f_jpg,q_90/');
      onSave(urls.map((old,i)=>i===index?url:old));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(-1);
    }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <button className={btn} disabled={locked||urls.length===1} onClick={()=>setSelected(urls.map((_,i)=>i))}>Select All</button>
      <button className={btn} disabled={locked||!selected.length||selected.length===urls.length} onClick={()=>remove(selected)}>Remove Selected Images</button>
      {canUndo&&<button className={btn} disabled={locked} onClick={onUndo}>Undo image edit</button>}
    </div>
    {error&&<p role="status" className="text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2">{urls.map((url,index)=><div key={url} draggable={!locked}
      onDragStart={()=>setDragged(index)} onDragEnd={()=>setDragged(null)}
      onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();move(dragged,index);setDragged(null);}}
      className="space-y-1 rounded border p-1">
      <label className="flex gap-1 text-sm"><input type="checkbox" disabled={locked} checked={selected.includes(index)}
        onChange={()=>setSelected(old=>old.includes(index)?old.filter(i=>i!==index):[...old,index])}/>Slide {index+1}</label>
      <a href={url} target="_blank" rel="noreferrer"><img src={url} loading="lazy" alt={'Slide '+(index+1)} className="h-32 w-24 object-contain"/></a>
      <div className="flex justify-between gap-1 text-xs">
        <button type="button" aria-label={'Move slide '+(index+1)+' earlier'} disabled={locked||index===0} onClick={()=>move(index,index-1)}>←</button>
        <button type="button" aria-label={'Move slide '+(index+1)+' later'} disabled={locked||index===urls.length-1} onClick={()=>move(index,index+1)}>→</button>
        <button type="button" disabled={locked||urls.length===1} onClick={()=>remove([index])}>Remove</button>
      </div>
      <label className="block text-xs cursor-pointer underline">{uploading===index?'Uploading…':'Upload replacement'}<input type="file" accept="image/*" className="hidden" disabled={locked||uploading>=0} onChange={event=>{uploadSlide(event.target.files?.[0],index);event.target.value='';}}/></label>
      {asset.trim()&&<button type="button" disabled={locked} onClick={()=>onSave(urls.map((old,i)=>i===index?asset.trim():old))}>Replace</button>}
    </div>)}</div>
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-sm">Cloudinary image link<input className="ml-1 rounded border p-1" type="url" disabled={locked} value={asset} onChange={event=>setAsset(event.target.value)}/></label>
      <button className={btn} disabled={locked||!asset.trim()||urls.length>=10} onClick={()=>onSave([...urls,asset.trim()])}>Add image</button>
    </div>
  </div>;
}
function Part({r,p,i,busy,run,selected,toggle}){const [caption,setCaption]=useState(p.caption),[time,setTime]=useState((p.suggestedAt?new Date(p.suggestedAt+19800000).toISOString().slice(0,16):''));const item={id:r.id,part:i,stamp:r.stamp,revision:r.revision};const dirty=caption!==p.caption||time!==(p.suggestedAt?new Date(p.suggestedAt+19800000).toISOString().slice(0,16):'');const locked=['blocked','published'].includes(p.status);return <article className="border rounded p-3 space-y-2"><b>{r.title}</b><p>Part {i+1}/{r.parts.length} · {p.status} · {p.urls.length} slides</p><CarouselReview urls={p.urls} locked={busy||locked||dirty} canUndo={p.canUndo}
  onSave={urls=>run('edit-carousel',[{...item,urls}])} onUndo={()=>run('undo-carousel',[item])}/><textarea className="w-full border rounded p-2" rows={7} maxLength={2200} value={caption} disabled={busy||locked} onChange={e=>{setCaption(e.target.value);if(selected)toggle(item);}}/><p>{caption.length}/2200</p><label>Publishing time (IST) — blank = automatic <input type="datetime-local" value={time} disabled={busy||locked} onChange={e=>{setTime(e.target.value);if(selected)toggle(item);}}/></label><div className="flex gap-2 flex-wrap"><button className={btn} disabled={busy||locked||!dirty||!caption.trim()} onClick={()=>run('edit',[{...item,caption,suggestedAt:time?Date.parse(time+'+05:30'):0}])}>Save edits</button>{['approve','reject','revoke'].map(a=><button key={a} className={btn} disabled={busy||locked||dirty} onClick={()=>run(a,[item])}>{a}</button>)}<label><input type="checkbox" checked={selected} disabled={busy||locked||dirty} onChange={()=>toggle(item)}/> Select</label></div>{dirty&&<p>Save edits before approval.</p>}{p.decision&&<p className="text-xs">Last decision: {p.decision.status} · {new Date(p.decision.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>}</article>}
export default function ApprovalX(){const [data,setData]=useState(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[selected,setSelected]=useState([]);const key=x=>`${x.id}:${x.part}`;function toggle(x){setSelected(s=>s.some(y=>key(y)===key(x))?s.filter(y=>key(y)!==key(x)):[...s,x]);}async function run(action,items){if(action==='approve'&&!confirm('Approve selected drafts for queue transfer?'))return;setBusy(true);setMsg('');try{if(action)await api({action,items});setData(await api());setSelected([]);if(action)setMsg('Saved successfully');}catch(e){setMsg(e.message);}finally{setBusy(false);}}const parts=(data?.items||[]).flatMap(r=>r.parts.map((p,i)=>({r,p,i})));return <section className="border rounded-xl p-4 space-y-3"><h2 className="text-xl font-bold">ApprovalX V5.4 — {data?.environment||'Not loaded'}</h2><p>Approval permits queue transfer when AutoPublishX is enabled.</p><button className={btn} disabled={busy} onClick={()=>run()}>Load / Refresh approvals</button>{msg&&<p role="status" className="font-medium">{msg}</p>}{data&&<><div className="flex flex-wrap gap-3">{['pending','approved','rejected','published','blocked'].map(s=><span key={s}>{s}: {parts.filter(x=>x.p.status===s).length}</span>)}</div><input className="border p-2" placeholder="Search" value={search} onChange={e=>setSearch(e.target.value)}/><select value={filter} onChange={e=>setFilter(e.target.value)}>{['all','pending','approved','rejected','published','blocked'].map(s=><option key={s}>{s}</option>)}</select><button className={btn} disabled={busy||!selected.length||selected.length>20} onClick={()=>run('approve',selected)}>Bulk approve ({selected.length})</button>{parts.filter(({r,p})=>(filter==='all'||p.status===filter)&&r.title.toLowerCase().includes(search.toLowerCase())).map(({r,p,i})=><Part key={`${r.id}:${r.stamp}:${r.revision}:${i}`} {...{r,p,i,busy,run,toggle}} selected={selected.some(x=>key(x)===`${r.id}:${i}`)}/>)}</>}</section>}
