import {isRecruitmentBlog} from '../blogger/utils/blogPresentation';
const API = import.meta.env.VITE_BLOG_API_URL;
export async function getRecruitmentBlogNotices(){
  // Existing public endpoint returns only published posts; -1 means no SQLite LIMIT.
  const response=await fetch(`${API}/api/posts?limit=-1`);
  if(!response.ok)throw Error('Blog feed unavailable');
  const data=await response.json();
  if(!data.success||!Array.isArray(data.posts))throw Error('Invalid blog feed');
  return data.posts.filter(p=>p.id&&p.slug&&p.title&&isRecruitmentBlog(p)).map(p=>({id:'blog:'+p.id,blogRecord:p,published_at:p.publishedAt||p.published_at||p.createdAt}));
}
export function mergeRecruitmentNotices(records,blogs){
  const ids=new Set(blogs.map(b=>b.blogRecord.id));
  const titles=new Set(blogs.map(b=>normalize(b.blogRecord.title)));
  return [...blogs,...records.filter(r=>!ids.has('rfx_'+r.id)&&!titles.has(normalize(r.title))).map(r=>({id:'recruitfetch:'+r.id,recruitRecord:r}))].sort((a,b)=>(Date.parse(b.published_at||b.recruitRecord?.published)||0)-(Date.parse(a.published_at||a.recruitRecord?.published)||0));
}
function normalize(s){return String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
