export function dashboardPost(r,data){
const a=data.approval.items.find(x=>x.id===r.id),c=data.compose.items.find(x=>x.id===r.id),t=data.autopublish.items.filter(x=>x.id===r.id),jobs=data.queue.filter(j=>j.approvalLink?.id===r.id||a?.parts.some(p=>p.sourceKey===j.sourceKey));const statuses=(r.renderParts||[]).map((_,i)=>r.renderDisposition==='published'||a?.parts[i]?.status==='published'||t.find(x=>x.part===i)?.status==='published'?'published':jobs.find(j=>(j.approvalLink?.id===r.id&&j.approvalLink?.part===i)||(a?.parts[i]?.sourceKey&&j.sourceKey===a.parts[i].sourceKey))?.status||t.find(x=>x.part===i)?.status||a?.parts[i]?.status||'pending');const status=r.renderDisposition==='archived'?'archived':r.renderDisposition==='published'||statuses.length&&statuses.every(s=>s==='published')?'published':r.renderStatus==='failed'||statuses.some(s=>['failed','uncertain','blocked','expired','stale','cancelled'].includes(s))?'attention':statuses.some(s=>['scheduled','processing','publishing'].includes(s))?'scheduled':a?'review':r.renderStatus==='rendered'?'compose':'render';return {...r,a,c,t,jobs,status,statuses};
}

export function matchesPost(r,tab,filter,search){
  return (tab==='Published history'?r.status==='published':r.status!=='published')&&(filter==='all'||filter==='active'&&!['published','archived'].includes(r.status)||r.status===filter)&&r.title.toLowerCase().includes(search.toLowerCase());
}

