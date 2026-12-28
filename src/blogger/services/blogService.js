// src/blogger/services/blogService.js
import {auth} from '../../config/firebase';

const API_URL = import.meta.env.VITE_BLOG_API_URL;

async function authorFetch(path, options = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to manage your posts');
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + await user.getIdToken());
  return fetch('/api/blog-author' + path, { ...options, headers, cache: 'no-store' });
}

// Helper: Get auth token
function getAuthToken() {
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  return user?.uid || null;
}

// Helper: Headers
function getHeaders() {
  return {
    'Content-Type': 'application/json',
    'X-User-Id': getAuthToken(),
  };
}

// ============================================
// BLOG POST CRUD OPERATIONS
// ============================================

// Get all published posts
export async function getAllBlogPosts(limit = 20) {
  try {
    const response = await fetch(`${API_URL}/api/posts?limit=${limit}`);
    const data = await response.json();
    return data.success ? data.posts : [];
  } catch (error) {
    console.error('Get posts error:', error);
    return [];
  }
}

// Get single post by slug
export async function getBlogPostBySlug(slug) {
  try {
    const response = await fetch(`${API_URL}/api/post/${encodeURIComponent(slug)}`);
    const data = await response.json();
    return data.success ? data.post : null;
  } catch (error) {
    console.error('Get post by slug error:', error);
    return null;
  }
}

async function readAuthorResult(response) {
  let data;
  try {
    data = await response.json();
  } catch {
    data = { success: false, error: 'Invalid server response' };
  }
  return {
    ...data,
    success: data.success !== undefined ? data.success : response.ok,
    status: response.status,
    code: data.code || (response.status === 409 ? 'CONFLICT' : undefined),
  };
}

// Get post by ID (for editing)
export async function getBlogPostById(postId) {
  console.log('📡 Fetching post by ID:', postId);
  
  if (!postId) {
    console.error('❌ Invalid post ID:', postId);
    return null;
  }

  try {
    const response = await authorFetch(`/api/post/id/${encodeURIComponent(postId)}`);
    
    if (!response.ok) {
      if (response.status === 404) {
        console.error('❌ Post not found (404)');
        return null;
      }
      console.error('❌ HTTP error:', response.status);
      return null;
    }
    
    const data = await response.json();
    return data.success ? data.post : null;
  } catch (error) {
    console.error('❌ Get post by ID error:', error);
    return null;
  }
}

// Get user's all posts (for dashboard)
export async function getUserPosts(userId) {
  try {
    const response = await authorFetch(`/api/user/posts/${encodeURIComponent(userId)}`);
    const data = await response.json();
    return data.success ? data.posts : [];
  } catch (error) {
    console.error('Get user posts error:', error);
    return [];
  }
}

// Create new post
export async function createBlogPost(post) {
  try {
    const response = await authorFetch('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(post),
    });
    return await readAuthorResult(response);
  } catch (error) {
    console.error('Create post error:', error);
    return { success: false, error: error.message };
  }
}

// Update post
export async function updateBlogPost(postId, updates) {
  try {
    const response = await authorFetch(`/api/posts/${encodeURIComponent(postId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    return await readAuthorResult(response);
  } catch (error) {
    console.error('Update post error:', error);
    return { success: false, error: error.message };
  }
}

// Delete post
export async function deleteBlogPost(postId) {
  try {
    if(!auth.currentUser)return {success:false,error:'Sign in to delete a draft'};
    const response = await fetch('/api/indexx?engine=blog-draft-deletion', {
      method: 'POST',
      headers: {'Content-Type':'application/json',Authorization:'Bearer '+await auth.currentUser.getIdToken()},
      body: JSON.stringify({id:postId})
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Delete post error:', error);
    return { success: false, error: error.message };
  }
}

// Upload image to Cloudinary
export async function uploadImage(file) {
  try {
    const formData = new FormData();
    formData.append('file', file);
    
    const response = await authorFetch('/api/upload', {
      method: 'POST',
      body: formData,
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Upload error:', error);
    return { success: false, error: error.message };
  }
}

// Like post
export async function likePost(postId) {
  try {
    const response = await fetch(`${API_URL}/api/posts/${postId}/like`, {
      method: 'POST',
      headers: getHeaders(),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Like error:', error);
    return { success: false };
  }
}

// Save post (bookmark)
export async function savePost(postId) {
  try {
    const response = await fetch(`${API_URL}/api/posts/${postId}/save`, {
      method: 'POST',
      headers: getHeaders(),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Save error:', error);
    return { success: false };
  }
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

export function generateSlug(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '')
    .trim();
}

export function calculateReadingTime(content) {
  const text = content.replace(/<[^>]*>/g, '');
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0).length;
  const minutes = Math.max(1, Math.ceil(words / 200));
  return { minutes, text: `${minutes} min read` };
}

export function formatDate(dateString) {
  if (!dateString) return 'N/A';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch (error) {
    return 'N/A';
  }
}
export async function getUserPostsPage(userId,{page,status,search,signal}) {
  const query=new URLSearchParams({page:String(page),status,search});
  const response=await authorFetch(`/api/user/posts/${encodeURIComponent(userId)}?${query}`,{signal});
  const data=await response.json();
  if(!response.ok||!data.success||!data.stats)throw Error(data.error||'Paged blog API unavailable');
  return data;
}
