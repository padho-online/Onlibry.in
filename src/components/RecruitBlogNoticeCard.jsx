import React from 'react';
import {Link} from 'react-router-dom';
import {FileText,ArrowRight} from 'lucide-react';
export default function RecruitBlogNoticeCard({post}){
 const date=new Date(post.publishedAt||post.published_at||post.createdAt);
 return <article className="bg-white border border-gray-200 rounded-lg px-3 py-2 space-y-1 min-w-0">
 <div className="flex flex-wrap justify-between gap-2 text-xs text-gray-600"><span className="font-medium text-green-700 inline-flex items-center gap-1"><FileText size={13}/>Onlibry Article</span>{!Number.isNaN(date.getTime())&&<span>Published: {date.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})}</span>}</div>
 <Link to={`/blog/${encodeURIComponent(post.slug)}`} className="block text-sm font-semibold text-gray-900 hover:text-green-700 break-words">{post.title}</Link>
 <p className="text-xs text-gray-600">Recruitment &amp; Competitive Exams</p>
 <Link to={`/blog/${encodeURIComponent(post.slug)}`} className="inline-flex items-center gap-1 rounded-md border border-green-200 px-2 py-1 text-xs font-medium text-green-800 hover:bg-green-50">Read complete article <ArrowRight size={13}/></Link>
 </article>;
}
