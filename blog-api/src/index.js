import {cleanupSlide} from './instagram-cleanup.js';
import {deleteBlogDraft} from './draft-deletion.js';
import currentAffairs from '../../currentaffairsx/worker.js';
import recruit from '../../recruitfetchx/worker.js';
import { isAuthorRoute, verifiedAuthor } from './author-access.js';
// blog-api/src/index.js
// Onlibry Blog API with Cloudflare D1 + Cloudinary

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-User-Id, X-Auth-Token',
};

function generateSlug(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '')
    .trim();
}

function validSlug(slug) {
  return typeof slug === 'string' && slug.length <= 200 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

function slugConflict(message = 'Slug is already used by another post. Choose a different slug.') {
  return Response.json({ success: false, error: message, code: 'SLUG_CONFLICT' }, {
    status: 409,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  });
}

function cleanExcerpt(html) {
  // Remove all HTML tags and get plain text
  const plainText = html.replace(/<[^>]*>/g, '');
  // Remove extra whitespace and limit to 150 characters
  return plainText.trim().substring(0, 150);
}

async function uploadToCloudinary(fileData, cloudName, apiKey, apiSecret) {
  const formData = new FormData();
  formData.append('file', fileData);
  formData.append('upload_preset', 'onlibry_blog');
  formData.append('folder', 'onlibry-blog');
  
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    { method: 'POST', body: formData }
  );
  
  return await response.json();
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method;
    if(url.pathname==='/internal/instagram-slide')return cleanupSlide(request,env);
    if(url.pathname==='/internal/blog-draft')return deleteBlogDraft(request,env);

    // RecruitFetchX shares this Worker and the same content database.
    // It is mounted under /recruit so the public and health routes of
    // CurrentAffairsX keep their original paths.
    if (url.pathname === '/recruit' || url.pathname.startsWith('/recruit/')) {
      const recruitUrl = new URL(url);
      recruitUrl.pathname = url.pathname.slice('/recruit'.length) || '/';
      return recruit.fetch(new Request(recruitUrl, request), env, ctx);
    }

    // CurrentAffairsX shares this Worker and the same content database.
    // Its public, health and authenticated admin routes are kept unchanged.
    if(url.pathname==='/public'||url.pathname==='/health'||url.pathname==='/admin')
      return currentAffairs.fetch(request,env,ctx);
    
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const authorRoute = isAuthorRoute(url.pathname, method);
    const author = authorRoute ? await verifiedAuthor(request, env.INSTAGRAM_CLEANUP_SECRET?.trim()) : null;
    if (authorRoute && !author) {
      return Response.json({ error: 'Blog author authorization required' }, {
        status: 401, headers: { ...corsHeaders, 'Cache-Control': 'private, no-store' },
      });
    }
    
// ============================================
// SITEMAPX - Published Blog URLs
// ============================================

if (method === 'GET' && url.pathname === '/api/sitemap') {
  try {
    const result = await env.DB.prepare(`
      SELECT slug, updated_at, published_at, og_image
      FROM posts
      WHERE status = 'published'
      ORDER BY published_at DESC
    `).all();

    return new Response(
      JSON.stringify({
        success: true,
        posts: result.results
      }),
      {
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
          'X-Robots-Tag': 'noindex'
        }
      }
    );

  } catch (error) {
    console.error('SitemapX:', error);

    return new Response(
      JSON.stringify({
        success: false,
        error: 'Sitemap unavailable'
      }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json'
        }
      }
    );
  }
}

    // GET /api/posts - All published posts. Read-only: public blog view counts
    // are not exposed and fetching content never affects analytics.
    if (method === 'GET' && url.pathname === '/api/posts') {
      const rawLimit = url.searchParams.get('limit');
      let limit = rawLimit === null || rawLimit === '' ? 20 : parseInt(rawLimit, 10);
      if (!Number.isFinite(limit)) limit = 20;
      if (limit < 0) limit = 500;
      else limit = Math.max(1, Math.min(500, limit));
      const rawPage = parseInt(url.searchParams.get('page') || '1', 10);
      const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(1000, rawPage)) : 1;
      const offset = (page - 1) * limit;
      
      const result = await env.DB.prepare(`
        SELECT id, title, slug, excerpt, meta_title, og_image, tags,
               author_name, published_at, created_at
        FROM posts 
        WHERE status = 'published' 
        ORDER BY published_at DESC, id DESC 
        LIMIT ? OFFSET ?
      `).bind(limit + 1, offset).all();
      const hasMore = result.results.length > limit;
      const rows = hasMore ? result.results.slice(0, limit) : result.results;
      
      // Format dates and clean excerpt for frontend
      const posts = rows.map(post => ({
        id: post.id,
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt ? cleanExcerpt(post.excerpt) : '',
        meta_title: post.meta_title,
        og_image: post.og_image,
        tags: post.tags,
        author_name: post.author_name,
        published_at: post.published_at,
        created_at: post.created_at,
        publishedAt: post.published_at,
        createdAt: post.created_at,
        meta: {
          title: post.meta_title,
          ogImage: post.og_image,
          tags: post.tags,
          description: post.excerpt ? cleanExcerpt(post.excerpt) : ''
        }
      }));
      
      return new Response(JSON.stringify({ success: true, posts, page, hasMore }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' }
      });
    }
    
    // GET /api/post/:slug - Single post by slug (strictly read-only).
    if (method === 'GET' && url.pathname.startsWith('/api/post/') && !url.pathname.includes('/id/')) {
      let slug = url.pathname.split('/api/post/')[1];
      try { slug = decodeURIComponent(slug); } catch { /* use raw path segment */ }
      
      const post = await env.DB.prepare(`
        SELECT id, title, slug, content, excerpt, meta_title, meta_description, og_image,
               tags, author_id, author_name, status, published_at, created_at, updated_at, likes
        FROM posts WHERE slug = ? AND status = 'published'
      `).bind(slug).first();
      
      if (!post) {
        return new Response(JSON.stringify({ success: false, error: 'Post not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      
      // Format post for frontend. Public responses deliberately omit view counts.
      const formattedPost = {
        id: post.id,
        title: post.title,
        slug: post.slug,
        content: post.content,
        excerpt: post.excerpt ? cleanExcerpt(post.excerpt) : cleanExcerpt(post.content),
        publishedAt: post.published_at,
        createdAt: post.created_at,
        updatedAt: post.updated_at,
        likes: post.likes || 0,
        authorId: post.author_id,
        authorName: post.author_name,
        status: post.status,
        meta: {
          title: post.meta_title,
          description: post.meta_description || cleanExcerpt(post.content),
          ogImage: post.og_image,
          tags: post.tags,
          slug: post.slug
        }
      };
      
      return new Response(JSON.stringify({ success: true, post: formattedPost }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' }
      });
    }
    
    // GET /api/admin/posts - Master Blogger: list all bloggers' posts (admin only)
    if (authorRoute && method === 'GET' && url.pathname === '/api/admin/posts') {
      if (!author.isAdmin) {
        return Response.json({ success: false, error: 'Admin authorization required' }, { status: 403, headers: corsHeaders });
      }
      const page = Math.max(0, Math.min(1000000, Math.floor(Number(url.searchParams.get('page')) || 0)));
      const statsOnly = url.searchParams.get('statsOnly') === '1';
      const rawStatus = url.searchParams.get('status') || 'all';
      const status = ['published', 'draft', 'scheduled'].includes(rawStatus) ? rawStatus : 'all';
      const search = String(url.searchParams.get('search') || '').trim().slice(0, 200).toLowerCase();
      if (statsOnly) {
        const stats = await env.DB.prepare(
          "SELECT COUNT(*) total, COALESCE(SUM(status='published'),0) published, COALESCE(SUM(status='draft'),0) drafts, COALESCE(SUM(views),0) legacyViews FROM posts"
        ).first();
        return Response.json({ success: true, stats, total: stats?.total || 0, page: 0 }, {
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const clauses = [];
      const args = [];
      if (status !== 'all') {
        clauses.push('status = ?');
        args.push(status);
      }
      if (search) {
        clauses.push('(instr(lower(title),?)>0 OR instr(lower(slug),?)>0 OR instr(lower(COALESCE(author_name,\'\')),?)>0 OR instr(lower(COALESCE(author_email,\'\')),?)>0)');
        args.push(search, search, search, search);
      }
      const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
      const [stats, count, result] = await env.DB.batch([
        env.DB.prepare("SELECT COUNT(*) total, COALESCE(SUM(status='published'),0) published, COALESCE(SUM(status='draft'),0) drafts, COALESCE(SUM(views),0) legacyViews FROM posts"),
        env.DB.prepare(`SELECT COUNT(*) total FROM posts ${where}`).bind(...args),
        env.DB.prepare(`SELECT id, title, slug, status, author_id AS authorId, author_name AS authorName, author_email AS authorEmail, published_at AS publishedAt, created_at AS createdAt, updated_at AS updatedAt, views AS legacyViews, likes FROM posts ${where} ORDER BY updated_at DESC, id DESC LIMIT 25 OFFSET ?`).bind(...args, page * 25)
      ]);
      return new Response(JSON.stringify({
        success: true,
        posts: result.results,
        stats: stats.results[0],
        total: count.results[0].total,
        page
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    // GET /api/post/id/:postId - Single post by ID (for editing)
    if (authorRoute && method === 'GET' && url.pathname.startsWith('/api/post/id/')) {
      const postId = url.pathname.split('/api/post/id/')[1];
      
      const post = author.isAdmin
        ? await env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(postId).first()
        : await env.DB.prepare(`SELECT * FROM posts WHERE id = ? AND author_id = ?`).bind(postId, author.uid).first();
      
      if (!post) {
        return new Response(JSON.stringify({ success: false, error: 'Post not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      
      // Format post for editor. The raw legacy counter is explicitly labelled so
      // it is never mistaken for canonical BloggerX Analytics views.
      const formattedPost = {
        id: post.id,
        title: post.title,
        slug: post.slug,
        content: post.content,
        excerpt: post.excerpt ? cleanExcerpt(post.excerpt) : cleanExcerpt(post.content),
        publishedAt: post.published_at,
        createdAt: post.created_at,
        updatedAt: post.updated_at,
        legacyViews: post.views,
        likes: post.likes || 0,
        authorId: post.author_id,
        authorName: post.author_name,
        authorEmail: post.author_email,
        status: post.status,
        meta: {
          title: post.meta_title,
          description: post.meta_description || cleanExcerpt(post.content),
          ogImage: post.og_image,
          tags: post.tags,
          slug: post.slug
        }
      };
      
      return new Response(JSON.stringify({ success: true, post: formattedPost }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' }
      });
    }
    
    // GET /api/user/posts/:userId - User's posts
    if (authorRoute && method === 'GET' && url.pathname.startsWith('/api/user/posts/')) {
      const userId = url.pathname.split('/api/user/posts/')[1];
      if (userId !== encodeURIComponent(author.uid)) {
        return Response.json({ error: 'Blog author authorization required' }, { status: 403, headers: corsHeaders });
      }
      
      if (url.searchParams.has('page')) {
        const page = Math.max(0, Math.min(1000000, Math.floor(Number(url.searchParams.get('page')) || 0)));
        const status = url.searchParams.get('status') === 'draft' ? 'draft' : 'published';
        const search = String(url.searchParams.get('search') || '').trim().slice(0,200).toLowerCase();
        const where = "author_id=? AND status=? AND (instr(lower(title),?)>0 OR instr(lower(slug),?)>0)";
        const args = [author.uid,status,search,search];
        const [stats, count, result] = await env.DB.batch([
          env.DB.prepare("SELECT COUNT(*) total, COALESCE(SUM(status='published'),0) published, COALESCE(SUM(status='draft'),0) drafts, COALESCE(SUM(views),0) legacyViews FROM posts WHERE author_id=?").bind(author.uid),
          env.DB.prepare('SELECT COUNT(*) total FROM posts WHERE '+where).bind(...args),
          env.DB.prepare('SELECT id,title,slug,status,published_at AS publishedAt,updated_at AS updatedAt,views AS legacyViews FROM posts WHERE '+where+' ORDER BY updated_at DESC,id DESC LIMIT 25 OFFSET ?').bind(...args,page*25)
        ]);
        return new Response(JSON.stringify({success:true,posts:result.results,stats:stats.results[0],total:count.results[0].total,page}),{headers:{...corsHeaders,'Content-Type':'application/json','Cache-Control':'no-store'}});
      }
      const result = await env.DB.prepare(`
        SELECT id, title, slug, status, published_at, updated_at, views AS legacyViews
        FROM posts WHERE author_id = ? ORDER BY updated_at DESC
      `).bind(author.uid).all();
      
      const posts = result.results.map(post => ({
        id: post.id,
        title: post.title,
        slug: post.slug,
        status: post.status,
        publishedAt: post.published_at,
        updatedAt: post.updated_at,
        legacyViews: post.legacyViews
      }));
      
      return new Response(JSON.stringify({ success: true, posts, page, hasMore }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' }
      });
    }
    
    // POST /api/posts - Create post
    if (method === 'POST' && url.pathname === '/api/posts') {
      try {
        const body = await request.json();
        const { title, content, meta, status } = body;
        
        if (!title || !content) {
          return new Response(JSON.stringify({ success: false, error: 'Title and content required' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }
        const statusValue = ['published', 'draft', 'scheduled'].includes(status) ? status : 'draft';
        const explicitSlug = typeof meta?.slug === 'string' && meta.slug.trim() ? meta.slug.trim()
          : (typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : '');
        const slug = explicitSlug || generateSlug(title);
        if (!validSlug(slug)) {
          return Response.json({ success: false, error: 'Slug must use lowercase letters, numbers and hyphens.', code: 'INVALID_SLUG' }, {
            status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }
        const existingSlug = await env.DB.prepare('SELECT id FROM posts WHERE slug = ? LIMIT 1').bind(slug).first();
        if (existingSlug) return slugConflict();
        
        const id = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        const now = new Date().toISOString();
        const excerpt = cleanExcerpt(content);
        
        try {
          await env.DB.prepare(`
            INSERT INTO posts (
              id, title, slug, content, excerpt, meta_title, meta_description, og_image, tags,
              author_id, author_name, author_email, status, published_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            id, title, slug, content, excerpt,
            meta?.title || title, meta?.description || excerpt, meta?.ogImage || '', meta?.tags || '',
            author.uid, author.name, author.email,
            statusValue, statusValue === 'published' ? now : null, now, now
          ).run();
        } catch (insertError) {
          if (/unique/i.test(String(insertError?.message || ''))) return slugConflict();
          throw insertError;
        }
        
        return new Response(JSON.stringify({ success: true, postId: id, slug }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (error) {
        console.error('Create post error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }
    
    // PUT /api/posts/:id - Update post. Published URLs are preserved; only an
    // unpublished post may receive an explicit validated slug change.
    if (authorRoute && method === 'PUT') {
      try {
        let postId = url.pathname.split('/api/posts/')[1];
        try { postId = decodeURIComponent(postId); } catch { /* keep raw */ }
        const body = await request.json();
        const existing = author.isAdmin
          ? await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(postId).first()
          : await env.DB.prepare('SELECT * FROM posts WHERE id = ? AND author_id = ?').bind(postId, author.uid).first();
        if (!existing) return Response.json({ error: 'Post not found' }, { status: 404, headers: corsHeaders });

        const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title;
        const content = typeof body.content === 'string' ? body.content : existing.content;
        const status = body.status === undefined ? existing.status
          : (['published', 'draft', 'scheduled'].includes(body.status) ? body.status : existing.status);
        const meta = body.meta && typeof body.meta === 'object' ? body.meta : null;
        const now = new Date().toISOString();
        const excerpt = cleanExcerpt(content);

        const locked = existing.status === 'published' || Boolean(existing.published_at);
        let slug = existing.slug;
        const requestedSlug = meta && typeof meta.slug === 'string' ? meta.slug.trim() : '';
        if (requestedSlug && requestedSlug !== existing.slug) {
          if (locked) {
            return Response.json({
              success: false,
              code: 'SLUG_LOCKED',
              error: 'This published post keeps its existing URL. The slug cannot be changed after publication.'
            }, { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
          }
          const candidate = requestedSlug;
          if (!validSlug(candidate)) {
            return Response.json({ success: false, code: 'INVALID_SLUG', error: 'Slug must use lowercase letters, numbers and hyphens.' }, {
              status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
            });
          }
          const conflict = await env.DB.prepare('SELECT id FROM posts WHERE slug = ? AND id != ? LIMIT 1').bind(candidate, existing.id).first();
          if (conflict) return slugConflict();
          slug = candidate;
        }

        const metaTitle = meta && meta.title !== undefined ? (meta.title || title) : existing.meta_title;
        const metaDescription = meta && meta.description !== undefined ? meta.description : existing.meta_description;
        const ogImage = meta && meta.ogImage !== undefined ? meta.ogImage : existing.og_image;
        const tags = meta && meta.tags !== undefined ? meta.tags : existing.tags;
        
        let result;
        try {
          result = author.isAdmin
            ? await env.DB.prepare(`
                UPDATE posts SET
                  title = ?, slug = ?, content = ?, excerpt = ?,
                  meta_title = ?, meta_description = ?, og_image = ?, tags = ?,
                  status = ?, published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN ? ELSE published_at END,
                  updated_at = ?
                WHERE id = ?
              `).bind(
                title, slug, content, excerpt,
                metaTitle, metaDescription, ogImage, tags,
                status, status, now, now, postId
              ).run()
            : await env.DB.prepare(`
                UPDATE posts SET
                  title = ?, slug = ?, content = ?, excerpt = ?,
                  meta_title = ?, meta_description = ?, og_image = ?, tags = ?,
                  status = ?, published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN ? ELSE published_at END,
                  updated_at = ?
                WHERE id = ? AND author_id = ?
              `).bind(
                title, slug, content, excerpt,
                metaTitle, metaDescription, ogImage, tags,
                status, status, now, now, postId, author.uid
              ).run();
        } catch (updateError) {
          if (/unique/i.test(String(updateError?.message || ''))) return slugConflict();
          throw updateError;
        }
        if (!result.meta.changes) return Response.json({ error: 'Post not found' }, { status: 404, headers: corsHeaders });
        
        return new Response(JSON.stringify({ success: true, post: { id: postId, slug, title, status } }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (error) {
        console.error('Update post error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }
    
    // DELETE /api/posts/:id - Delete post
    if (method === 'DELETE' && url.pathname.startsWith('/api/posts/')) {
      if (authorRoute && author.isAdmin) {
        const postId = url.pathname.split('/api/posts/')[1];
        const result = await env.DB.prepare(`DELETE FROM posts WHERE id = ?`).bind(postId).run();
        if (!result.meta?.changes) return Response.json({ success: false, error: 'Post not found' }, { status: 404, headers: corsHeaders });
        return Response.json({ success: true }, { headers: corsHeaders });
      }
      return Response.json({error:'Authenticated draft deletion is available in the Blog Dashboard'},
        {status:403,headers:corsHeaders});
    }
    
    // POST /api/posts/:id/like - Like post
    if (method === 'POST' && url.pathname.match(/\/api\/posts\/.+\/like/)) {
      const postId = url.pathname.split('/api/posts/')[1].split('/like')[0];
      await env.DB.prepare(`UPDATE posts SET likes = likes + 1 WHERE id = ? AND status = 'published'`).bind(postId).run();
      
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
    
    // POST /api/posts/:id/save - Save post (bookmark)
    if (method === 'POST' && url.pathname.match(/\/api\/posts\/.+\/save/)) {
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
    
    // POST /api/upload - Upload image to Cloudinary
    if (method === 'POST' && url.pathname === '/api/upload') {
      try {
        const formData = await request.formData();
        const file = formData.get('file');
        
        if (!file) {
          return new Response(JSON.stringify({ success: false, error: 'No file uploaded' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }
        
        const result = await uploadToCloudinary(
          file,
          env.CLOUDINARY_CLOUD_NAME,
          env.CLOUDINARY_API_KEY,
          env.CLOUDINARY_API_SECRET
        );
        
        return new Response(JSON.stringify({ success: true, url: result.secure_url, publicId: result.public_id }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (error) {
        console.error('Upload error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }
    
    // 404 - Not found
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  },
  async scheduled(event, env, ctx) {
    // The consolidated content cron keeps retention, source-date verification
    // and automatic generation on the shared content Worker.
    if (event?.cron === '*/5 * * * *') return recruit.scheduled(event, env, ctx);
    return currentAffairs.scheduled(event, env, ctx);
  }
};
