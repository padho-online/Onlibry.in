import PageSkeleton from '../../components/PageSkeleton';
// src/blogger/pages/BlogDashboard.jsx
// Fixed - Working edit navigation with debug

import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getUserPostsPage, deleteBlogPost } from '../services/blogService';
import { Plus, Edit, Trash2, Eye, Share2, BarChart2, Search, X } from 'lucide-react';

import ShareDialog from '../components/ShareDialog';
import '../styles/blogger.css';
function BlogDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [status,setStatus]=useState('published');
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(0);
  const [deleting,setDeleting]=useState(null);

  const [sharing,setSharing]=useState(null);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);

  const [stats,setStats]=useState({total:0,published:0,drafts:0,legacyViews:0});
  const [total,setTotal]=useState(0),[refresh,setRefresh]=useState(0),[error,setError]=useState(''),[refreshing,setRefreshing]=useState(false);
  useEffect(()=>{
    if(!user){navigate('/login');return;}
    const controller=new AbortController();
    setRefreshing(true);setError('');
    const timer=setTimeout(async()=>{try{
      const data=await getUserPostsPage(user.uid,{page,status,search,signal:controller.signal});
      if(controller.signal.aborted)return;
      setPosts(data.posts);setStats(data.stats);setTotal(data.total);
      if(page>Math.max(0,Math.ceil(data.total/25)-1))setPage(Math.max(0,Math.ceil(data.total/25)-1));
    }catch(e){if(!controller.signal.aborted)setError(e.message)}finally{if(!controller.signal.aborted){setLoading(false);setRefreshing(false)}}},250);
    return()=>{clearTimeout(timer);controller.abort()};
  },[user?.uid,page,status,search,refresh]);

  const handleDelete = async (postId) => {
    if (window.confirm('Delete this post permanently?')) {
      setDeleting(postId);
      const result = await deleteBlogPost(postId).finally(()=>setDeleting(null));
      if (result.success) {
        setPosts(old=>old.filter(p=>p.id!==postId));setRefresh(v=>v+1);
        alert('✅ Post deleted');
      } else {
        alert(result.error || 'Delete failed');
      }
    }
  };

  const handleEdit = (postId) => {
    console.log('📝 Edit button clicked. Post ID:', postId);
    console.log('📝 Post ID type:', typeof postId);
    console.log('📝 Post ID length:', postId?.length);
    navigate(`/blog/edit/${postId}`);
  };

  const parseDate = value => {
    if (!value) return NaN;
    const raw = String(value);
    const iso = raw.replace(' ', 'T');
    return Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(iso) ? iso+'Z' : iso);
  };
  const visiblePosts=posts;
  const publishDate = p => {
    const t = parseDate(p.publishedAt);
    return p.status === 'published' && Number.isFinite(t) ? new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(t) : 'Not published';
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="py-6">
      <style>{`@media(max-width:767px){.dashboard-dated-actions{gap:1px;justify-content:flex-start;flex-wrap:wrap}.dashboard-dated-actions span,.dashboard-dated-actions button,.dashboard-dated-actions a{padding:6px 3px}.dashboard-dated-actions svg{width:15px;height:15px}}`}</style>

      <div className="max-w-7xl mx-auto px-4">
        {/* Header */}
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-gray-800">Blog Dashboard</h1>
          <Link
            to="/blog/create"
            className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700"
          >
            <Plus size={16} /> New Post
          </Link>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-white rounded-xl shadow-sm p-4">
            <div className="text-2xl font-bold text-gray-800">{stats.total}</div>
            <div className="text-xs text-gray-500">Total Posts</div>
          </div>
          <div className="bg-green-50 rounded-xl shadow-sm p-4">
            <div className="text-2xl font-bold text-green-600">{stats.published}</div>
            <div className="text-xs text-gray-500">Published</div>
          </div>
          <div className="bg-yellow-50 rounded-xl shadow-sm p-4">
            <div className="text-2xl font-bold text-yellow-600">{stats.drafts}</div>
            <div className="text-xs text-gray-500">Drafts</div>
          </div>
          <div className="bg-blue-50 rounded-xl shadow-sm p-4">
            <div className="text-2xl font-bold text-blue-600">{Number(stats.legacyViews ?? 0).toLocaleString()}</div>
            <div className="text-xs text-gray-500">Legacy raw views</div>
          </div>
        </div>

        <div className="flex items-center gap-2 mb-3 min-w-0"><div className="flex flex-1 min-w-0 items-center gap-2 border rounded-lg px-2 bg-white"><Search size={16} className="shrink-0 text-gray-500"/><input aria-label="Search posts" className="w-full min-w-0 py-2 text-sm bg-transparent outline-none" placeholder="Search posts..." value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/>{search&&<button type="button" aria-label="Clear search" onClick={()=>{setSearch('');setPage(0)}}><X size={15}/></button>}</div><select id="post-status" aria-label="Post status" className="border rounded-lg px-2 py-2 text-sm max-w-[48%] shrink-0" value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}}><option value="published">Published ({stats.published})</option><option value="draft">Drafts ({stats.drafts})</option></select></div>
        {error&&<p role="alert">{error} <button onClick={()=>setRefresh(v=>v+1)}>Retry</button></p>}{refreshing&&<p role="status" className="text-xs text-gray-500">Updating posts…</p>}<div className="space-y-2">{visiblePosts.map(post=><div key={post.id} className="blog-dashboard-card"><h3>{post.title}</h3><div className="blog-dashboard-actions dashboard-dated-actions"><span title="Legacy raw views (not canonical analytics)"><BarChart2 size={16}/>{Number(post.legacyViews ?? 0).toLocaleString()}</span><Link aria-label="View post" title={status==='draft'?'Open draft editor':'View post'} to={status==='published'?`/blog/${post.slug}`:`/blog/edit/${post.id}`}><Eye size={17}/></Link><button title="Edit" aria-label="Edit" onClick={()=>handleEdit(post.id)}><Edit size={17}/></button>{status==='draft'&&<button disabled={deleting===post.id} title="Delete draft" aria-label="Delete draft" onClick={()=>handleDelete(post.id)}><Trash2 size={17}/></button>}<button title="Share" aria-label="Share" disabled={status!=='published'} onClick={()=>setSharing(post)}><Share2 size={17}/></button><time className="ml-auto whitespace-nowrap text-[10px] sm:text-xs text-gray-500" dateTime={post.publishedAt || undefined}>{publishDate(post)}</time></div></div>)}</div>
        {total>25&&<div className="flex justify-center gap-4 py-4"><button disabled={!page} onClick={()=>setPage(p=>Math.max(0,p-1))}>Previous</button><span>{Math.min(page+1,Math.ceil(total/25))} / {Math.ceil(total/25)}</span><button disabled={(page+1)*25>=total} onClick={()=>setPage(p=>p+1)}>Next</button></div>}{!visiblePosts.length&&<p className="text-center py-8 text-gray-500">{search.trim()?"No matching posts.":`No ${status} posts.`}</p>}
        {sharing&&<ShareDialog post={sharing} onClose={()=>setSharing(null)}/>}
      </div>
    </div>
  );
}

export default BlogDashboard;