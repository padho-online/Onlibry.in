const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
const url=v=>{try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}};
export function composeCaption(r,i,total){
 const exam=r.kind==='exam'; const link=exam?'https://onlibry.in/notification/'+encodeURIComponent('examfetch:'+r.identity):'https://onlibry.in/blog/'+encodeURIComponent(r.slug);
 const tag=v=>clean(v).replace(/[^\p{L}\p{N}]/gu,'').slice(0,60);
 const tags=[...new Set(['Onlibry',exam?tag(r.university):'EducationalUpdates',exam?tag(r.courses):tag(r.title.split(/[:–-]/)[0]),'ExamUpdates',exam?'UniversityUpdates':'Education'].filter(Boolean))].slice(0,5).map(t=>'#'+t).join(' ');
 const lines=[exam?'📢 '+(clean(r.university)||'University')+' Update':'📢 Educational Update',clean(r.title),total>1?`Part ${i+1} of ${total}`:'',exam&&r.courses?'Course: '+clean(r.courses):'',exam&&r.semester?'Semester: '+clean(r.semester):'',exam?'Swipe to view the notification.':'Swipe to explore the update.',`Full details: ${link}`,exam&&url(r.url)?`Notice: ${url(r.url)}`:'','Visit onlibry.in for preparation files and educational updates. Follow @onlibry.in and share with friends.',tags];
 let caption=lines.filter(Boolean).join('\n\n'); if(caption.length>2200)caption=[lines[0],clean(r.title).slice(0,500),total>1?`Part ${i+1} of ${total}`:'',`Full details: ${link}`, 'Follow @onlibry.in',tags].filter(Boolean).join('\n\n'); if(caption.length>2200)throw Error('Caption exceeds limit');return caption;
}
