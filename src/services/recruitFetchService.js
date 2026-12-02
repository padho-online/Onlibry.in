let cached,expires=0,pending;
const safe=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};
export async function getRecruitUpdates(){
 if(cached&&Date.now()<expires)return cached;
 if(pending)return pending;
 pending=(async()=>{const r=await fetch('/api/exam-updates?feed=recruit');if(!r.ok)throw Error('Recruitment feed unavailable');const x=await r.json();if(!Array.isArray(x.records))throw Error('Invalid feed');cached=[...new Map(x.records.filter(r=>r.id&&r.title&&['Recruitment','Competitive Exam'].includes(r.category)&&/^\d{4}-\d{2}-\d{2}$/.test(r.published)&&safe(r.officialUrl)).map(r=>[r.id,{...r,officialUrl:safe(r.officialUrl),pdfUrl:safe(r.pdfUrl)}])).values()].sort((a,b)=>b.published.localeCompare(a.published));expires=Date.now()+300000;return cached;})();
 try{return await pending;}finally{pending=null;}
}
