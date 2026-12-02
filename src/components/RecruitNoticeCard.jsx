import React from 'react';
import {FileText,ExternalLink} from 'lucide-react';
export default function RecruitNoticeCard({record:r}){
 const action='inline-flex items-center gap-1 rounded-md border border-green-200 px-2 py-1 text-xs font-medium text-green-800 hover:bg-green-50';
 return <article className="bg-white border border-gray-200 rounded-lg px-3 py-2 space-y-1 min-w-0">
 <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs"><span className="font-medium text-green-700">{r.sourceId}</span><span className="text-gray-600">Published: {r.published}</span></div>
 <h3 className="text-sm font-semibold leading-snug text-gray-900 break-words">{r.title}</h3>
 <p className="text-xs text-gray-600">{r.category}</p>
 <div className="flex flex-wrap gap-1.5 pt-1"><a className={action} href={r.officialUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/>Official notice</a>{r.pdfUrl&&r.pdfUrl!==r.officialUrl&&<a className={action} href={r.pdfUrl} target="_blank" rel="noopener noreferrer"><FileText size={13}/>PDF</a>}</div>
 </article>;
}
