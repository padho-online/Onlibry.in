// ============================================
// ONLIBRY MAIN API WORKER - WITH D1 CACHING & DELETE SYNC
// Files, Notifications, Quick Access, Slider, Categories, Logs, Purchases, CART
// IMPROVED: Sub-batch processing for large syncs
// ============================================

import {
  bumpCollectionCacheEpoch,
  fileCollections,
  findAffectedCollectionsForFile,
  refreshCollectionIds,
  refreshCollectionsForFile,
} from './file-collections.js';

let filesCacheEpoch = 1;
async function bumpFilesCacheEpoch(origin) {
  filesCacheEpoch += 1;
  const cache = globalThis.caches?.default;
  if (cache && origin) {
    await cache.put(
      new Request(new URL('/__cache/files-epoch-v1', origin).href),
      new Response(String(Date.now()), { headers: { 'Cache-Control': 'public, max-age=120' } })
    ).catch(() => {});
  }
}

function decodeFilesCursor(raw) {
  if (!raw || typeof raw !== 'string' || raw.length > 400) return null;
  try {
    const parsed = JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/')));
    if (!parsed || !Number.isInteger(parsed.p) || typeof parsed.n !== 'string' || typeof parsed.i !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function encodeFilesCursor(file) {
  if (!file) return null;
  const payload = JSON.stringify({ p: Number(file.is_premium) ? 1 : 0, n: String(file.name || ''), i: String(file.id || '') });
  return btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hashVisitor(request) {
  const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
  const ua = (request.headers.get('User-Agent') || '').slice(0, 120);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${ua}`));
  return Array.from(new Uint8Array(digest).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
}
import { contentPrice, filePremiumMark } from '../lib/content-price.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key, X-User-Id',
  'Content-Type': 'application/json'
};



// Cache TTLs (in seconds)
const CACHE_TTL = {
  FILES: 300,           // 5 minutes
  CATEGORIES: 600,      // 10 minutes
  NOTIFICATIONS: 300,   // 5 minutes
  QUICK_ACCESS: 30,
  SLIDER_CARDS: 600,    // 10 minutes
  MOCK_TESTS: 600,      // 10 minutes
  QUIZZES: 600          // 10 minutes
};

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 10);
}

// The caller credential is rotated in place. Both the existing binding and the
// overlap binding authorize catalog administration and user sync until the
// previous value is retired by a separate approval. The narrowly scoped Sheets
// sync key stays separate. See
// docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
function adminKeys(env) {
  const primary = env.ADMIN_SECRET_KEY;
  const overlap = env.ADMIN_SECRET_KEY_NEXT;
  return [
    ...(typeof primary === 'string' && primary ? [primary] : []),
    ...(typeof overlap === 'string' && overlap.length >= 32 ? [overlap] : []),
  ];
}

function isAdminRequest(request, env) {
  const adminKey = request.headers.get('X-Admin-Key');
  if (typeof adminKey !== 'string' || !adminKey) return false;
  return adminKeys(env).some(key => adminKey === key);
}

// ============================================
// CACHE HELPER FUNCTIONS
// ============================================

async function getCachedResponse(cacheKey, ttlSeconds, fetchFunction) {
  const cache = caches.default;
  const cacheUrl = new URL(`https://cache.onlibry.com/${cacheKey}`);
  
  const cachedResponse = await cache.match(cacheUrl);
  
  if (cachedResponse) {
    console.log(`ðŸ“¦ Cache HIT: ${cacheKey}`);
    return cachedResponse;
  }
  
  console.log(`ðŸ’¾ Cache MISS: ${cacheKey}, fetching from DB...`);
  
  const data = await fetchFunction();
  
  const response = new Response(JSON.stringify(data), {
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': `public, max-age=${ttlSeconds}`,
      'CF-Cache-Status': 'MISS'
    }
  });
  
  await cache.put(cacheUrl, response.clone());
  
  return response;
}

async function invalidateCache(cacheKey) {
  const cache = caches.default;
  const cacheUrl = new URL(`https://cache.onlibry.com/${cacheKey}`);
  await cache.delete(cacheUrl);
  console.log(`ðŸ—‘ï¸ Cache invalidated: ${cacheKey}`);
}

async function invalidateMultipleCaches(keys) {
  for (const key of keys) {
    await invalidateCache(key);
  }
}

// Helper function to delay execution
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;
    const db = env.DB;
    
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (/^\/api\/(?:admin\/)?collections(?:\/[a-z0-9-]{1,120})?$/.test(url.pathname)) {
      return fileCollections(request, db, url, isAdminRequest(request, env));
    }
    
    // ============================================
    // HEALTH CHECK
    // ============================================
    if (method === 'GET' && url.pathname === '/api/health') {
      return new Response(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }), { headers: CORS_HEADERS });
    }
    
    // ============================================
    // 1. FILES API (FIXED PAGINATION CACHE)
    // ============================================

    if (method === 'GET' && url.pathname === '/api/files') {
      const page = Math.max(1, Math.min(10000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
      const limit = Math.max(1, Math.min(1000, Number.parseInt(url.searchParams.get('limit'), 10) || 20));
      const cursor = decodeFilesCursor(url.searchParams.get('cursor'));
      const offset = cursor ? 0 : (page - 1) * limit;
      const search = (url.searchParams.get('search') || '').trim().slice(0, 120);
      
      const fetchFiles = async () => {
        
        try {
          let whereClause = 'WHERE show_on_website = 1';
          let params = [];
          
          if (search && search.trim()) {
            whereClause += ` AND (name LIKE ? OR tags LIKE ?)`;
            const searchPattern = `%${search.trim()}%`;
            params.push(searchPattern, searchPattern);
          }
          
          const countQuery = search ? `SELECT COUNT(*) as total FROM files ${whereClause}` :
            'SELECT visible AS total FROM catalog_file_totals WHERE id=1';
          const totalResult = await db.prepare(countQuery).bind(...params).first();
          const total = totalResult?.total || 0;
          const totalPages = Math.ceil(total / limit);
          
          let cursorClause = '';
          const dataParams = [...params];
          if (cursor) {
            cursorClause = ' AND (is_premium, name, id) > (?, ?, ?)';
            dataParams.push(cursor.p, cursor.n, cursor.i);
          }
          
          const dataQuery = `
            SELECT * FROM files 
            ${whereClause}${cursorClause}
            ORDER BY is_premium ASC, name ASC, id ASC
            LIMIT ?${cursor ? '' : ' OFFSET ?'}
          `;
          
          dataParams.push(limit + 1);
          if (!cursor) dataParams.push(offset);
          const result = await db.prepare(dataQuery).bind(...dataParams).all();
          const hasNext = result.results.length > limit;
          const rows = hasNext ? result.results.slice(0, limit) : result.results;
          const nextCursor = hasNext && rows.length ? encodeFilesCursor(rows[rows.length - 1]) : null;
          
          return {
            success: true,
            files: rows.map(file => file.is_premium === 0 ? {...file,price:0} : file),
            pagination: {
              page: page,
              limit: limit,
              total: total,
              totalPages: totalPages,
              hasNext: cursor ? hasNext : page < totalPages,
              hasPrev: page > 1,
              nextCursor
            }
          };
        } catch (error) {
          console.error('âŒ Files fetch error:', error);
          return {
            success: false,
            error: error.message,
            files: [],
            pagination: {
              page: page,
              limit: limit,
              total: 0,
              totalPages: 1
            }
          };
        }
      };
      
      if(!search&&page<=50&&url.searchParams.get('fresh')!=='1'){
        let popEpoch = '0';
        const cache = globalThis.caches?.default;
        if (cache) {
          const hit = await cache.match(new Request(new URL('/__cache/files-epoch-v1', url.origin).href)).catch(() => null);
          if (hit) popEpoch = await hit.text().catch(() => '0');
        }
        const key=`file-list-v4-${filesCacheEpoch}-${popEpoch}-${page}-${limit}-${url.searchParams.get('cursor')||''}`;
        const cacheUrl=new URL('/'+key,url.origin).href;
        // Only public catalog pages are cached. Errors and fresh admin reads bypass this path.
        const cached=await caches.default.match(cacheUrl).catch(()=>null);
        if(cached)return cached;
        const data=await fetchFiles();
        const response=Response.json(data,{headers:{...CORS_HEADERS,'Cache-Control':data.success?'public, max-age=120, stale-while-revalidate=300':'no-store'}});
        if(data.success)await caches.default.put(cacheUrl,response.clone()).catch(()=>{});
        return response;
      }
      return new Response(JSON.stringify(await fetchFiles()), {
        headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' }
      });
    }

    // ============================================
    // 2. CATEGORIES API (WITH CACHE)
    // ============================================
    
    if (method === 'GET' && url.pathname === '/api/categories') {
      const cacheKey = `categories_all`;
      return await getCachedResponse(cacheKey, CACHE_TTL.CATEGORIES, async () => {
        const result = await db.prepare(`SELECT * FROM categories WHERE is_active = 1 ORDER BY "order" ASC`).all();
        return { success: true, categories: result.results };
      });
    }
    
    // ============================================
    // 3. NOTIFICATIONS API (WITH CACHE)
    // ============================================
    
    if (method === 'GET' && url.pathname === '/api/notifications/latest') {
      const rawLimit = Number.parseInt(url.searchParams.get('limit'), 10);
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 5;
      const cacheKey = `notifications_latest_${limit}`;
      
      return await getCachedResponse(cacheKey, CACHE_TTL.NOTIFICATIONS, async () => {
        const result = await db.prepare(`
          SELECT n.*, c.name as category_name, c.color as category_color, c.icon as category_icon 
          FROM notifications n 
          LEFT JOIN categories c ON n.category_id = c.id 
          WHERE n.status = 'published' 
          ORDER BY n.is_pinned DESC, n.published_at DESC LIMIT ?
        `).bind(limit).all();
        
        return { success: true, notifications: result.results };
      });
    }
    
    if (method === 'GET' && url.pathname === '/api/notifications' && !url.pathname.includes('/latest')) {
      const rawPage = Number.parseInt(url.searchParams.get('page'), 10);
      const rawLimit = Number.parseInt(url.searchParams.get('limit'), 10);
      const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(1000, rawPage)) : 1;
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 10;
      const offset = (page - 1) * limit;
      const categorySlug = url.searchParams.get('category');
      
      let query = `SELECT n.*, c.name as category_name, c.color as category_color, c.icon as category_icon 
                   FROM notifications n 
                   LEFT JOIN categories c ON n.category_id = c.id 
                   WHERE n.status = 'published'`;
      let params = [];
      
      if (categorySlug && categorySlug !== 'all') {
        query += ` AND c.slug = ?`;
        params.push(categorySlug);
      }
      
      query += ` ORDER BY n.is_pinned DESC, n.published_at DESC LIMIT ? OFFSET ?`;
      params.push(limit, offset);
      
      const result = await db.prepare(query).bind(...params).all();
      
      let countQuery = `SELECT COUNT(*) as total FROM notifications n WHERE n.status = 'published'`;
      let countParams = [];
      if (categorySlug && categorySlug !== 'all') {
        countQuery += ` AND EXISTS (SELECT 1 FROM categories c WHERE c.id = n.category_id AND c.slug = ?)`;
        countParams.push(categorySlug);
      }
      const totalResult = await db.prepare(countQuery).bind(...countParams).first();
      
      return new Response(JSON.stringify({
        success: true,
        notifications: result.results,
        pagination: { page, limit, total: totalResult?.total || 0, totalPages: Math.ceil((totalResult?.total || 0) / limit) }
      }), { headers: CORS_HEADERS });
    }
    
    if (method === 'POST' && /^\/api\/notifications\/[^/]+\/view$/.test(url.pathname)) {
      const rawId = url.pathname.slice('/api/notifications/'.length, -'/view'.length);
      const id = decodeURIComponent(rawId).trim().slice(0, 160);
      if (!id) {
        return new Response(JSON.stringify({ success: false, error: 'Notification not found' }), { status: 404, headers: CORS_HEADERS });
      }
      try {
        const cache = globalThis.caches?.default;
        const visitor = await hashVisitor(request);
        if (cache) {
          const dedupKey = new Request(new URL(`/__cache/notif-view-v1/${encodeURIComponent(id)}/${visitor}`, url.origin).href);
          const alreadyViewed = await cache.match(dedupKey).catch(() => null);
          if (alreadyViewed) {
            return new Response(JSON.stringify({ success: true, counted: false, deduplicated: true }), {
              headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' }
            });
          }
          const rlKey = new Request(new URL(`/__cache/notif-rl-v1/${visitor}`, url.origin).href);
          const rlHit = await cache.match(rlKey).catch(() => null);
          const count = rlHit ? Number(await rlHit.text().catch(() => '0')) : 0;
          if (count >= 10) {
            return new Response(JSON.stringify({ success: false, error: 'Rate limit exceeded' }), {
              status: 429,
              headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store', 'Retry-After': '60' }
            });
          }
          await cache.put(rlKey, new Response(String(count + 1), { headers: { 'Cache-Control': 'public, max-age=60' } })).catch(() => {});
          await cache.put(dedupKey, new Response('1', { headers: { 'Cache-Control': 'public, max-age=1800' } })).catch(() => {});
        }
        const res = await db.prepare(`UPDATE notifications SET views = COALESCE(views, 0) + 1 WHERE id = ? AND status = 'published'`).bind(id).run();
        return new Response(JSON.stringify({ success: true, counted: (res.meta?.changes || 0) > 0 }), {
          headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' }
        });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }

    if (method === 'GET' && url.pathname.startsWith('/api/notifications/') && !url.pathname.includes('/latest')) {
      const id = (url.pathname.split('/api/notifications/')[1] || '').trim().slice(0, 160);
      if (!id) {
        return new Response(JSON.stringify({ success: false, error: 'Notification not found' }), { status: 404, headers: CORS_HEADERS });
      }
      try {
        const isAdmin = isAdminRequest(request, env);
        const result = await db.prepare(`
          SELECT n.*, c.name as category_name, c.color as category_color, c.icon as category_icon 
          FROM notifications n 
          LEFT JOIN categories c ON n.category_id = c.id 
          WHERE n.id = ?${isAdmin ? '' : " AND n.status = 'published'"}
        `).bind(id).first();
        
        if (!result) {
          return new Response(JSON.stringify({ success: false, error: 'Notification not found' }), { status: 404, headers: CORS_HEADERS });
        }
        return new Response(JSON.stringify({ success: true, notification: result }), {
          headers: {
            ...CORS_HEADERS,
            'Cache-Control': isAdmin ? 'private, no-store' : 'public, max-age=60, stale-while-revalidate=300'
          }
        });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    // ============================================
    // 4. QUICK ACCESS BUTTONS API (WITH CACHE)
    // ============================================
    
    if (method === 'GET' && url.pathname === '/api/quick-access') {
      const cacheKey = 'quick_access_v2';
      return await getCachedResponse(cacheKey, CACHE_TTL.QUICK_ACCESS, async () => {
        const result = await db.prepare(`SELECT * FROM quick_access_buttons WHERE is_active = 1 ORDER BY "order" ASC`).all();
        return { success: true, buttons: result.results };
      });
    }
    
    // ============================================
    // 5. SLIDER CARDS API (WITH CACHE)
    // ============================================
    
    if (method === 'GET' && url.pathname === '/api/slider-cards') {
      const cacheKey = `slider_cards_all`;
      return await getCachedResponse(cacheKey, CACHE_TTL.SLIDER_CARDS, async () => {
        const result = await db.prepare(`SELECT * FROM slider_cards WHERE is_active = 1 ORDER BY "order" ASC`).all();
        return { success: true, cards: result.results };
      });
    }
    
    // ============================================
    // 6. MOCK TESTS & QUIZZES API (WITH CACHE)
    // ============================================
    
    if (method === 'GET' && url.pathname === '/api/mock-tests') {
      const cacheKey = `mock_tests_all`;
      return await getCachedResponse(cacheKey, CACHE_TTL.MOCK_TESTS, async () => {
        const result = await db.prepare(`SELECT * FROM mock_tests_config WHERE is_active = 1 ORDER BY name ASC`).all();
        return { success: true, tests: result.results };
      });
    }
    
    if (method === 'GET' && url.pathname === '/api/quizzes') {
      const cacheKey = `quizzes_all`;
      return await getCachedResponse(cacheKey, CACHE_TTL.QUIZZES, async () => {
        const result = await db.prepare(`SELECT * FROM quizzes_config WHERE is_active = 1 ORDER BY name ASC`).all();
        return { success: true, quizzes: result.results };
      });
    }
    
    // ============================================
    // 7. PURCHASE API (NO CACHE - Real-time)
    // ============================================

    if ((url.pathname.startsWith('/api/purchase/') || url.pathname.startsWith('/api/saved/'))
        && !isAdminRequest(request, env)) {
      return Response.json({ success: false, error: 'Server authorization required' }, {
        status: 401,
        headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' },
      });
    }
    
    if (method === 'POST' && url.pathname === '/api/purchase/save') {
      try {
        const body = await request.json();
        const { userId, fileId, itemType, itemName, price, paymentId, orderId } = body;
        
        if (!userId || !fileId) {
          return new Response(JSON.stringify({ success: false, error: 'userId and fileId required' }), { status: 400, headers: CORS_HEADERS });
        }
        
        const id = generateId();
        const now = new Date().toISOString();
        const finalItemType = itemType || 'file';
        
        await db.prepare(`
          INSERT INTO user_purchases (id, user_id, file_id, item_type, item_name, price, payment_id, order_id, purchased_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(id, userId, fileId, finalItemType, itemName || '', price || 0, paymentId || null, orderId || null, now, now).run();
        
        return new Response(JSON.stringify({ success: true, purchaseId: id }), { headers: CORS_HEADERS });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    if (method === 'GET' && url.pathname === '/api/purchase/check') {
      const userId = url.searchParams.get('userId');
      const fileId = url.searchParams.get('fileId');
      if (!userId || !fileId) {
        return new Response(JSON.stringify({ success: false, error: 'userId and fileId required' }), { status: 400, headers: CORS_HEADERS });
      }
      try {
        const result = await db.prepare(`SELECT * FROM user_purchases WHERE user_id = ? AND file_id = ?`).bind(userId, fileId).first();
        return new Response(JSON.stringify({ success: true, purchased: !!result }), { headers: CORS_HEADERS });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    // ============================================
    // 8. SAVED FILES API (NO CACHE)
    // ============================================
    
    if (method === 'POST' && url.pathname === '/api/saved/save') {
      try {
        const body = await request.json();
        const { userId, fileId, fileName, action = 'save' } = body;
        
        if (!userId || !fileId) {
          return new Response(JSON.stringify({ success: false, error: 'userId and fileId required' }), { status: 400, headers: CORS_HEADERS });
        }
        
        const id = generateId();
        const now = new Date().toISOString();
        
        const existing = await db.prepare(`SELECT * FROM user_saved WHERE user_id = ? AND file_id = ?`).bind(userId, fileId).first();
        
        if (!existing) {
          await db.prepare(`INSERT INTO user_saved (id, user_id, file_id, action, saved_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, userId, fileId, action, now, now, now).run();
        } else {
          await db.prepare(`UPDATE user_saved SET action = ?, updated_at = ? WHERE user_id = ? AND file_id = ?`).bind(action, now, userId, fileId).run();
        }
        
        return new Response(JSON.stringify({ success: true, action: action }), { headers: CORS_HEADERS });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    if (method === 'DELETE' && url.pathname === '/api/saved/remove') {
      try {
        const body = await request.json();
        const { userId, fileId, fileName } = body;
        
        if (!userId || !fileId) {
          return new Response(JSON.stringify({ success: false, error: 'userId and fileId required' }), { status: 400, headers: CORS_HEADERS });
        }
        
        const now = new Date().toISOString();
        await db.prepare(`UPDATE user_saved SET action = 'unsave', updated_at = ? WHERE user_id = ? AND file_id = ?`).bind(now, userId, fileId).run();
        
        return new Response(JSON.stringify({ success: true, action: 'unsave' }), { headers: CORS_HEADERS });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    if (method === 'GET' && url.pathname.startsWith('/api/saved/user/')) {
      const userId = url.pathname.split('/api/saved/user/')[1];
      try {
        const result = await db.prepare(`
          SELECT s.file_id, s.saved_at, s.action, f.name as file_name,
            CASE WHEN f.is_premium=0 THEN 0 ELSE f.price END AS price, f.is_premium, f.cloudflare_key
          FROM user_saved s
          LEFT JOIN files f ON s.file_id = f.id OR s.file_id = f.cloudflare_key
          WHERE s.user_id = ? AND s.action = 'save'
          ORDER BY s.saved_at DESC
        `).bind(userId).all();
        
        return new Response(JSON.stringify({ success: true, saved: result.results }), { headers: CORS_HEADERS });
      } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    // ============================================
    // 9. CART API — authenticated server gateway
    // ============================================
    
    const normalizeCartType = value => {
      const type = String(value || 'file').toLowerCase();

      if (['file','subscriptionx-file'].includes(type))
        return 'file';

      if (['mock','mocktest'].includes(type))
        return 'mocktest';

      if (type === 'quiz')
        return 'quiz';

      return null;
    };

    const cartTypeSQL = `CASE
      WHEN LOWER(item_type) IN ('mock','mocktest') THEN 'mocktest'
      WHEN LOWER(item_type) = 'quiz' THEN 'quiz'
      WHEN LOWER(COALESCE(item_type,'file'))
        IN ('file','subscriptionx-file') THEN 'file'
      ELSE NULL
    END`;

    if (url.pathname.startsWith('/api/cart/')) {
      if (!isAdminRequest(request, env)) {
        return Response.json(
          { success: false, error: 'Cart authorization required' },
          { status: 401, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
        );
      }
    }

    if (method === 'GET' && url.pathname.startsWith('/api/cart/')) {
      const userId = url.pathname.split('/api/cart/')[1];
      if (!userId) {
        return new Response(JSON.stringify({ success: false, error: 'User ID required' }), { status: 400, headers: CORS_HEADERS });
      }
      
      try {
        const result = await db.prepare(`
          SELECT file_id as id, file_name as name, price, ${cartTypeSQL} as type, created_at as addedAt
          FROM cart_logs 
          WHERE user_id = ? AND status = 'active'
          ORDER BY created_at DESC
        `).bind(userId).all();
        
        console.log(`ðŸ“¦ Cart loaded for ${userId}: ${result.results.length} items`);
        
        return new Response(JSON.stringify({ success: true, cart: result.results }), { headers: CORS_HEADERS });
      } catch (error) {
        console.error('Cart GET error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    if (method === 'POST' && url.pathname === '/api/cart/add') {
      try {
        const body = await request.json();

        const { userId, fileId, fileName, price } = body;
        const itemType = normalizeCartType(body.itemType);

        if (!userId || !fileId || !itemType) {
          return Response.json(
            {
              success: false,
              error: 'Invalid cart item'
            },
            {
              status: 400,
              headers: CORS_HEADERS
            }
          );
        }

        const id = generateId();
        const now = new Date().toISOString();

        const displayPrice = Number.isFinite(Number(price))
          ? Math.max(0, Number(price))
          : 0;

        await db.batch([
          db.prepare(`
            UPDATE cart_logs
            SET status = 'inactive', updated_at = ?
            WHERE user_id = ?
              AND file_id = ?
              AND (${cartTypeSQL}) = ?
              AND status = 'active'
          `).bind(
            now,
            userId,
            fileId,
            itemType
          ),

          db.prepare(`
            INSERT INTO cart_logs (
              id,
              user_id,
              file_id,
              file_name,
              price,
              item_type,
              action,
              status,
              created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            id,
            userId,
            fileId,
            String(fileName || '').slice(0,300),
            displayPrice,
            itemType,
            'add_to_cart',
            'active',
            now
          )
        ]);

        return Response.json(
          { success: true },
          {
            headers: {
              ...CORS_HEADERS,
              'Cache-Control': 'no-store'
            }
          }
        );

      } catch (error) {
        console.error('Cart add failed:', error);

        return Response.json(
          {
            success: false,
            error: 'Could not add cart item'
          },
          {
            status: 500,
            headers: CORS_HEADERS
          }
        );
      }
    }

    if (method === 'DELETE' && url.pathname === '/api/cart/remove') {
      try {
        const body = await request.json();

        const { userId, fileId } = body;
        const itemType = normalizeCartType(body.itemType);

        if (!userId || !fileId || !itemType) {
          return Response.json(
            {
              success: false,
              error: 'Invalid cart item'
            },
            {
              status: 400,
              headers: CORS_HEADERS
            }
          );
        }

        const now = new Date().toISOString();

        await db.batch([
          db.prepare(`
            UPDATE cart_logs
            SET status = 'inactive', updated_at = ?
            WHERE user_id = ?
              AND file_id = ?
              AND (${cartTypeSQL}) = ?
              AND status = 'active'
          `).bind(
            now,
            userId,
            fileId,
            itemType
          ),

          db.prepare(`
            INSERT INTO cart_logs (
              id,
              user_id,
              file_id,
              file_name,
              price,
              item_type,
              action,
              status,
              created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            generateId(),
            userId,
            fileId,
            '',
            0,
            itemType,
            'remove_from_cart',
            'inactive',
            now
          )
        ]);

        return Response.json(
          { success: true },
          {
            headers: {
              ...CORS_HEADERS,
              'Cache-Control': 'no-store'
            }
          }
        );

      } catch (error) {
        console.error('Cart remove failed:', error);

        return Response.json(
          {
            success: false,
            error: 'Could not remove cart item'
          },
          {
            status: 500,
            headers: CORS_HEADERS
          }
        );
      }
    }

    if (method === 'DELETE' && url.pathname.startsWith('/api/cart/clear/')) {
      const userId = url.pathname.split('/api/cart/clear/')[1];
      
      if (!userId) {
        return new Response(JSON.stringify({ success: false, error: 'User ID required' }), { status: 400, headers: CORS_HEADERS });
      }
      
      try {
        const now = new Date().toISOString();
        
        await db.prepare(`
          UPDATE cart_logs SET status = 'inactive', updated_at = ?
          WHERE user_id = ? AND status = 'active'
        `).bind(now, userId).run();
        
        console.log('âœ… Cart cleared for user:', userId);
        
        return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
      } catch (error) {
        console.error('Cart clear error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    // ============================================
    // 10. PAYMENT LOG API
    // ============================================
    
    if (method === 'POST' && url.pathname === '/api/log/payment') {
      if (!isAdminRequest(request, env)) {
        return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), { status: 401, headers: CORS_HEADERS });
      }
      try {
        const rawText = await request.text();
        if (rawText.length > 16384) {
          return new Response(JSON.stringify({ success: false, error: 'Payload too large' }), { status: 413, headers: CORS_HEADERS });
        }
        const body = rawText ? JSON.parse(rawText) : {};
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return new Response(JSON.stringify({ success: false, error: 'Invalid payload' }), { status: 400, headers: CORS_HEADERS });
        }
        const id = generateId();
        const now = new Date().toISOString();
        const str = (v, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : '';
        const amount = Number.isFinite(Number(body.amount)) ? Number(body.amount) : 0;
        
        await db.prepare(`
          INSERT INTO payment_logs (id, user_id, user_email, event, plan, amount, status, payment_id, order_id, error, timestamp)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          id, 
          str(body.userId, 128) || 'guest', 
          str(body.userEmail, 200) || 'guest', 
          str(body.event, 80) || 'unknown',
          str(body.plan, 120),
          amount,
          str(body.status, 40) || 'pending',
          str(body.paymentId, 120) || null,
          str(body.orderId, 120) || null,
          str(body.error, 500) || null,
          now
        ).run();
        
        return new Response(JSON.stringify({ success: true }), { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
      } catch (error) {
        console.error('âŒ Payment log error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message }), { status: 500, headers: CORS_HEADERS });
      }
    }
    
    // ============================================
    // 11. ADMIN APIS (With Cache Invalidation)
    // ============================================
    
    // The bound Sheets job can upload catalog changes using its own credential.
    const sheetsKey=env.CATALOG_SHEETS_SYNC_SECRET;
    const sheetSync=method==='POST'&&url.pathname==='/api/sync/files'&&
      Boolean(sheetsKey)&&request.headers.get('X-Admin-Key')===sheetsKey;
    if (!sheetSync&&!isAdminRequest(request, env)) {
      return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), { status: 401, headers: CORS_HEADERS });
    }
    if(method==='GET'&&url.pathname==='/api/admin/health')
      return Response.json({authorized:true},{headers:{'Cache-Control':'no-store'}});

    
    // ADMIN GET ALL ENDPOINTS
    if (method === 'GET' && url.pathname === '/api/admin/quick-access/all') {
      const result = await db.prepare(`SELECT * FROM quick_access_buttons ORDER BY "order" ASC`).all();
      return new Response(JSON.stringify({ success: true, buttons: result.results }), { headers: CORS_HEADERS });
    }
    
    if (method === 'GET' && url.pathname === '/api/admin/categories/all') {
      const result = await db.prepare(`SELECT * FROM categories ORDER BY "order" ASC`).all();
      return new Response(JSON.stringify({ success: true, categories: result.results }), { headers: CORS_HEADERS });
    }
    
    if (method === 'GET' && url.pathname === '/api/admin/notifications/all') {
      const result = await db.prepare(`SELECT * FROM notifications ORDER BY published_at DESC`).all();
      return new Response(JSON.stringify({ success: true, notifications: result.results }), { headers: CORS_HEADERS });
    }
    
    if (method === 'GET' && url.pathname === '/api/admin/slider-cards/all') {
      const result = await db.prepare(`SELECT * FROM slider_cards ORDER BY "order" ASC`).all();
      return new Response(JSON.stringify({ success: true, cards: result.results }), { headers: CORS_HEADERS });
    }
    
    // POST /api/admin/quick-access
    if (method === 'POST' && url.pathname === '/api/admin/quick-access') {
      const body = await request.json();
      const id = generateId();
      const now = new Date().toISOString();
      await db.prepare(`
        INSERT INTO quick_access_buttons (id, label, icon, path, "order", is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, body.label, body.icon || 'Folder', body.path, body.order || 0, 1, now, now).run();
      await invalidateCache('quick_access_v2');
      return new Response(JSON.stringify({ success: true, id }), { headers: CORS_HEADERS });
    }
    
    // PUT /api/admin/quick-access/:id
    if (method === 'PUT' && url.pathname.startsWith('/api/admin/quick-access/')) {
      const id = url.pathname.split('/api/admin/quick-access/')[1];
      const body = await request.json();
      const now = new Date().toISOString();
      await db.prepare(`UPDATE quick_access_buttons SET label = ?, icon = ?, path = ?, "order" = ?, updated_at = ? WHERE id = ?`).bind(body.label, body.icon || 'Folder', body.path, body.order || 0, now, id).run();
      await invalidateCache('quick_access_v2');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // DELETE /api/admin/quick-access/:id
    if (method === 'DELETE' && url.pathname.startsWith('/api/admin/quick-access/')) {
      const id = url.pathname.split('/api/admin/quick-access/')[1];
      await db.prepare(`DELETE FROM quick_access_buttons WHERE id = ?`).bind(id).run();
      await invalidateCache('quick_access_v2');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // POST /api/admin/quick-access/reorder
    if (method === 'POST' && url.pathname === '/api/admin/quick-access/reorder') {
      const body = await request.json();
      const buttons = body.buttons;
      for (const btn of buttons) {
        await db.prepare(`UPDATE quick_access_buttons SET "order" = ? WHERE id = ?`).bind(btn.order, btn.id).run();
      }
      await invalidateCache('quick_access_v2');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // POST /api/admin/categories
    if (method === 'POST' && url.pathname === '/api/admin/categories') {
      const body = await request.json();
      const id = generateId();
      const now = new Date().toISOString();
      await db.prepare(`INSERT INTO categories (id, name, slug, color, icon, "order", is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, body.name, body.slug, body.color || 'gray', body.icon || 'Bell', body.order || 0, 1, now, now).run();
      await invalidateCache('categories_all');
      return new Response(JSON.stringify({ success: true, id }), { headers: CORS_HEADERS });
    }
    
    // PUT /api/admin/categories/:id
    if (method === 'PUT' && url.pathname.startsWith('/api/admin/categories/')) {
      const id = url.pathname.split('/api/admin/categories/')[1];
      const body = await request.json();
      const now = new Date().toISOString();
      await db.prepare(`UPDATE categories SET name = ?, slug = ?, color = ?, icon = ?, "order" = ?, updated_at = ? WHERE id = ?`).bind(body.name, body.slug, body.color, body.icon, body.order || 0, now, id).run();
      await invalidateCache('categories_all');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // DELETE /api/admin/categories/:id
    if (method === 'DELETE' && url.pathname.startsWith('/api/admin/categories/')) {
      const id = url.pathname.split('/api/admin/categories/')[1];
      await db.prepare(`DELETE FROM categories WHERE id = ?`).bind(id).run();
      await invalidateCache('categories_all');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // POST /api/admin/notifications
    if (method === 'POST' && url.pathname === '/api/admin/notifications') {
      const body = await request.json();
      const id = generateId();
      const now = new Date().toISOString();
      await db.prepare(`INSERT INTO notifications (id, title, content, category_id, link, image_url, is_pinned, status, published_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, body.title, body.content, body.category_id, body.link, body.image_url, body.is_pinned || 0, body.status || 'published', now, now, now).run();
      await invalidateMultipleCaches(['notifications_latest_5', 'notifications_latest_10', 'notifications_latest_15']);
      return new Response(JSON.stringify({ success: true, id }), { headers: CORS_HEADERS });
    }
    
    // PUT /api/admin/notifications/:id
    if (method === 'PUT' && url.pathname.startsWith('/api/admin/notifications/')) {
      const id = url.pathname.split('/api/admin/notifications/')[1];
      const body = await request.json();
      const now = new Date().toISOString();
      await db.prepare(`UPDATE notifications SET title = ?, content = ?, category_id = ?, link = ?, image_url = ?, is_pinned = ?, status = ?, updated_at = ? WHERE id = ?`).bind(body.title, body.content, body.category_id, body.link, body.image_url, body.is_pinned || 0, body.status || 'published', now, id).run();
      await invalidateMultipleCaches(['notifications_latest_5', 'notifications_latest_10', 'notifications_latest_15']);
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // DELETE /api/admin/notifications/:id
    if (method === 'DELETE' && url.pathname.startsWith('/api/admin/notifications/')) {
      const id = url.pathname.split('/api/admin/notifications/')[1];
      await db.prepare(`DELETE FROM notifications WHERE id = ?`).bind(id).run();
      await invalidateMultipleCaches(['notifications_latest_5', 'notifications_latest_10', 'notifications_latest_15']);
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // POST /api/admin/slider-cards
    if (method === 'POST' && url.pathname === '/api/admin/slider-cards') {
      const body = await request.json();
      const id = generateId();
      const now = new Date().toISOString();
      await db.prepare(`INSERT INTO slider_cards (id, title, description, image_url, link, button_text, "order", is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, body.title, body.description, body.image_url, body.link, body.button_text || null , body.order || 0, 1, now, now).run();
      await invalidateCache('slider_cards_all');
      return new Response(JSON.stringify({ success: true, id }), { headers: CORS_HEADERS });
    }
    
    // PUT /api/admin/slider-cards/:id
    if (method === 'PUT' && url.pathname.startsWith('/api/admin/slider-cards/')) {
      const id = url.pathname.split('/api/admin/slider-cards/')[1];
      const body = await request.json();
      const now = new Date().toISOString();
      await db.prepare(`UPDATE slider_cards SET title = ?, description = ?, image_url = ?, link = ?, button_text = ?, "order" = ?, updated_at = ? WHERE id = ?`).bind(body.title, body.description, body.image_url, body.link, body.button_text, body.order || 0, now, id).run();
      await invalidateCache('slider_cards_all');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // DELETE /api/admin/slider-cards/:id
    if (method === 'DELETE' && url.pathname.startsWith('/api/admin/slider-cards/')) {
      const id = url.pathname.split('/api/admin/slider-cards/')[1];
      await db.prepare(`DELETE FROM slider_cards WHERE id = ?`).bind(id).run();
      await invalidateCache('slider_cards_all');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // POST /api/admin/slider-cards/reorder
    if (method === 'POST' && url.pathname === '/api/admin/slider-cards/reorder') {
      const body = await request.json();
      const cards = body.cards;
      for (const card of cards) {
        await db.prepare(`UPDATE slider_cards SET "order" = ? WHERE id = ?`).bind(card.order, card.id).run();
      }
      await invalidateCache('slider_cards_all');
      return new Response(JSON.stringify({ success: true }), { headers: CORS_HEADERS });
    }
    
    // ============================================
    // 12. FILE SYNC (IMPROVED - WITH SUB-BATCHES)
    // ============================================
    
    if (method === 'POST' && url.pathname === '/api/sync/files') {
      const body = await request.json();
      const files = body.files || [];
      const acceptedIds = [];
      let synced = 0;
      let updated = 0;
      const now = new Date().toISOString();
      let suppressed = new Set();
      try {
        suppressed = new Set((await db.prepare('SELECT id FROM catalog_deleted_files').all()).results.map(row => row.id));
      } catch { /* Suppression table is added by the deletion migration. */ }
      let skipped = 0;
      
      console.log(`ðŸ“¦ Received ${files.length} files to sync`);
      
      // Process in sub-batches of 100 for better performance
      const SUB_BATCH_SIZE = 100;
      
      for (let i = 0; i < files.length; i += SUB_BATCH_SIZE) {
        const subBatch = files.slice(i, i + SUB_BATCH_SIZE);
        const batchNum = Math.floor(i / SUB_BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(files.length / SUB_BATCH_SIZE);
        
        console.log(`ðŸ“¦ Processing sub-batch ${batchNum}/${totalBatches}: ${subBatch.length} files`);
        
        for (const file of subBatch) {
          if (!file.id) continue;
          if (suppressed.has(file.id)) { skipped++; continue; }
          
          try {
            const isPremium = filePremiumMark(file);
            if (isPremium === null) throw Error('Invalid premium status');
            const price = isPremium ? contentPrice(file.price) : 0;
            const existing = await db.prepare(`SELECT id FROM files WHERE id = ?`).bind(file.id).first();
            
            if (existing) {
              await db.prepare(`
                UPDATE files SET 
                  name = ?, size = ?, mime_type = ?, price = ?, 
                  is_premium = ?, show_on_website = ?, tags = ?, 
                  cloudflare_key = ?, updated_at = ? 
                WHERE id = ?
              `).bind(
                file.name || '', 
                file.size || 0, 
                file.mimeType || 'application/pdf', 
                price,
                Number(isPremium),
                file.showOnWebsite ? 1 : 0, 
                file.tags || '', 
                file.cloudflareKey || file.id, 
                now, 
                file.id
              ).run();
              updated++;
            } else {
              await db.prepare(`
                INSERT INTO files (
                  id, name, size, mime_type, price, is_premium, 
                  show_on_website, tags, cloudflare_key, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `).bind(
                file.id, 
                file.name || '', 
                file.size || 0, 
                file.mimeType || 'application/pdf', 
                price,
                Number(isPremium),
                file.showOnWebsite ? 1 : 0, 
                file.tags || '', 
                file.cloudflareKey || file.id, 
                now, 
                now
              ).run();
              synced++;
            }
            acceptedIds.push(file.id);
            await refreshCollectionsForFile(db, file.id, file.tags || '').catch(() => 0);
          } catch (fileError) {
            console.error(`âŒ Error processing file ${file.id}: ${fileError.message}`);
            // Continue with next file
          }
        }
        
        console.log(`âœ… Sub-batch ${batchNum}/${totalBatches} complete: +${synced} new, ~${updated} updated so far`);
        
        // Small delay between sub-batches
        if (i + SUB_BATCH_SIZE < files.length) {
          await delay(100);
        }
      }
      
      // Invalidate multiple cache pages
      await invalidateCache('files_page1');
      await invalidateCache('files_page2');
      await invalidateCache('files_page3');
      await bumpFilesCacheEpoch(url.origin);
      await bumpCollectionCacheEpoch(url.origin);
      
      console.log(`âœ… Sync complete: +${synced} new, ~${updated} updated, total: ${files.length}`);
      
      return new Response(JSON.stringify({ 
        success: true, 
        synced: synced, 
        updated: updated, 
        skipped,
        acceptedIds,
        total: files.length 
      }), { headers: CORS_HEADERS });
    }
    
    // ============================================
    // 13. MOCK TESTS SYNC (WITH DELETE SUPPORT)
    // ============================================
    
    if (method === 'POST' && url.pathname === '/api/sync/mock-tests') {
      const body = await request.json();
      const tests = body.tests || [];
      let synced = 0;
      let updated = 0;
      let deleted = 0;
      const now = new Date().toISOString();
      
      const existingTests = await db.prepare(`SELECT id FROM mock_tests_config`).all();
      const existingIds = new Set(existingTests.results.map(t => t.id));
      const incomingIds = new Set(tests.map(t => t.id).filter(id => id));
      const idsToDelete = [...existingIds].filter(id => !incomingIds.has(id));
      
      for (const idToDelete of idsToDelete) {
        await db.prepare(`DELETE FROM mock_tests_config WHERE id = ?`).bind(idToDelete).run();
        deleted++;
        console.log(`ðŸ—‘ï¸ Deleted mock test: ${idToDelete}`);
      }
      
      for (const test of tests) {
        if (!test.id) continue;
        
        const existing = await db.prepare(`SELECT id FROM mock_tests_config WHERE id = ?`).bind(test.id).first();
        
        if (existing) {
          await db.prepare(`
            UPDATE mock_tests_config SET 
              name = ?, display_name = ?, category = ?, sub_category = ?,
              duration = ?, positive_mark = ?, negative_mark = ?, 
              is_free = ?, price = ?, instructions = ?, link = ?, updated_at = ?
            WHERE id = ?
          `).bind(test.name, test.display_name, test.category, test.sub_category, test.duration, test.positive_mark, test.negative_mark, test.is_free ? 1 : 0, test.price || 0, test.instructions || '', test.link || '', now, test.id).run();
          updated++;
        } else {
          await db.prepare(`
            INSERT INTO mock_tests_config (id, name, display_name, category, sub_category, 
              duration, positive_mark, negative_mark, is_free, price, instructions, link, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(test.id, test.name, test.display_name, test.category, test.sub_category, test.duration, test.positive_mark, test.negative_mark, test.is_free ? 1 : 0, test.price || 0, test.instructions || '', test.link || '', 1, now, now).run();
          synced++;
        }
      }
      
      await invalidateCache('mock_tests_all');
      console.log(`âœ… Mock tests sync: +${synced} new, ~${updated} updated, -${deleted} deleted`);
      
      return new Response(JSON.stringify({ 
        success: true, 
        synced: synced, 
        updated: updated, 
        deleted: deleted,
        total: tests.length 
      }), { headers: CORS_HEADERS });
    }
    
    // ============================================
    // 14. QUIZZES SYNC (WITH DELETE SUPPORT)
    // ============================================
    
    if (method === 'POST' && url.pathname === '/api/sync/quizzes') {
      const body = await request.json();
      const quizzes = body.quizzes || [];
      let synced = 0;
      let updated = 0;
      let deleted = 0;
      const now = new Date().toISOString();
      
      const existingQuizzes = await db.prepare(`SELECT id FROM quizzes_config`).all();
      const existingIds = new Set(existingQuizzes.results.map(q => q.id));
      const incomingIds = new Set(quizzes.map(q => q.id).filter(id => id));
      const idsToDelete = [...existingIds].filter(id => !incomingIds.has(id));
      
      for (const idToDelete of idsToDelete) {
        await db.prepare(`DELETE FROM quizzes_config WHERE id = ?`).bind(idToDelete).run();
        deleted++;
        console.log(`ðŸ—‘ï¸ Deleted quiz: ${idToDelete}`);
      }
      
      for (const quiz of quizzes) {
        if (!quiz.id) continue;
        
        const existing = await db.prepare(`SELECT id FROM quizzes_config WHERE id = ?`).bind(quiz.id).first();
        
        if (existing) {
          await db.prepare(`
            UPDATE quizzes_config SET 
              name = ?, display_name = ?, category = ?,
              duration = ?, positive_mark = ?, negative_mark = ?, 
              is_free = ?, price = ?, instructions = ?, link = ?, updated_at = ?
            WHERE id = ?
          `).bind(quiz.name, quiz.display_name, quiz.category, quiz.duration, quiz.positive_mark, quiz.negative_mark, quiz.is_free ? 1 : 0, quiz.price || 0, quiz.instructions || '', quiz.link || '', now, quiz.id).run();
          updated++;
        } else {
          await db.prepare(`
            INSERT INTO quizzes_config (id, name, display_name, category, 
              duration, positive_mark, negative_mark, is_free, price, instructions, link, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(quiz.id, quiz.name, quiz.display_name, quiz.category, quiz.duration, quiz.positive_mark, quiz.negative_mark, quiz.is_free ? 1 : 0, quiz.price || 0, quiz.instructions || '', quiz.link || '', 1, now, now).run();
          synced++;
        }
      }
      
      await invalidateCache('quizzes_all');
      console.log(`âœ… Quizzes sync: +${synced} new, ~${updated} updated, -${deleted} deleted`);
      
      return new Response(JSON.stringify({ 
        success: true, 
        synced: synced, 
        updated: updated, 
        deleted: deleted,
        total: quizzes.length 
      }), { headers: CORS_HEADERS });
    }
    
    // POST /api/sync/users
    if (method === 'POST' && url.pathname === '/api/sync/users') {
      const body = await request.json();
      const users = body.users || [];
      let synced = 0;
      let updated = 0;
      const now = new Date().toISOString();
      
      for (const user of users) {
        if (!user.id) continue;
        
        const existing = await db.prepare(`SELECT id FROM users WHERE id = ?`).bind(user.id).first();
        
        if (existing) {
          await db.prepare(`UPDATE users SET email = ?, display_name = ?, photo_url = ?, is_admin = ?, is_banned = ?, subscription_type = ?, subscription_end = ?, updated_at = ? WHERE id = ?`).bind(user.email || '', user.display_name || '', user.photo_url || '', user.is_admin || 0, user.is_banned || 0, user.subscription_type || 'free', user.subscription_end || null, now, user.id).run();
          updated++;
        } else {
          await db.prepare(`INSERT INTO users (id, email, display_name, photo_url, is_admin, is_banned, subscription_type, subscription_end, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(user.id, user.email || '', user.display_name || '', user.photo_url || '', user.is_admin || 0, user.is_banned || 0, user.subscription_type || 'free', user.subscription_end || null, user.created_at || now, now).run();
          synced++;
        }
      }
      
      return new Response(JSON.stringify({ success: true, synced: synced, updated: updated, total: users.length }), { headers: CORS_HEADERS });
    }
    
    // GET /api/admin/users
    if (method === 'GET' && url.pathname === '/api/admin/users') {
      const limit = parseInt(url.searchParams.get('limit') || '500');
      const offset = parseInt(url.searchParams.get('offset') || '0');
      const search = url.searchParams.get('search') || '';
      
      let query = `SELECT * FROM users`;
      let params = [];
      
      if (search) {
        query += ` WHERE email LIKE ? OR display_name LIKE ?`;
        params.push(`%${search}%`, `%${search}%`);
      }
      
      query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
      params.push(limit, offset);
      
      const result = await db.prepare(query).bind(...params).all();
      
      let countQuery = `SELECT COUNT(*) as total FROM users`;
      let countParams = [];
      if (search) {
        countQuery = `SELECT COUNT(*) as total FROM users WHERE email LIKE ? OR display_name LIKE ?`;
        countParams.push(`%${search}%`, `%${search}%`);
      }
      const totalResult = await db.prepare(countQuery).bind(...countParams).first();
      
      return new Response(JSON.stringify({ success: true, users: result.results, pagination: { total: totalResult?.total || 0, limit: limit, offset: offset } }), { headers: CORS_HEADERS });
    }
    
    // GET /api/admin/payment-logs
    if (method === 'GET' && url.pathname === '/api/admin/payment-logs') {
      const limit = parseInt(url.searchParams.get('limit') || '200');
      const result = await db.prepare(`SELECT * FROM payment_logs ORDER BY timestamp DESC LIMIT ?`).bind(limit).all();
      return new Response(JSON.stringify({ success: true, logs: result.results }), { headers: CORS_HEADERS });
    }
    
    // ============================================
    // 15. DELETE FILE FROM D1 (IMPROVED)
    // ============================================
    
    if (method === 'DELETE' && url.pathname.startsWith('/api/admin/files/')) {
      const fileId = decodeURIComponent(url.pathname.split('/api/admin/files/')[1]);
      if (!fileId) {
        return new Response(JSON.stringify({ success: false, error: 'File ID required' }), { status: 400, headers: CORS_HEADERS });
      }

      try {
        const existing = await db.prepare(`SELECT id, name, cloudflare_key, tags, category FROM files WHERE id = ? OR cloudflare_key = ?`).bind(fileId, fileId).first();
        if (!existing) {
          return new Response(JSON.stringify({ success: true, deleted: false, message: 'File not found in D1' }), { headers: CORS_HEADERS });
        }

        const objectKey = existing.cloudflare_key || existing.id;
        const purchases = await db.prepare(`SELECT COUNT(*) AS total FROM user_purchases WHERE file_id IN (?, ?)`).bind(existing.id, objectKey).first();
        if ((purchases?.total || 0) > 0) {
          return new Response(JSON.stringify({
            success: false,
            error: 'This file is attached to purchase records. Preserve the financial evidence and revoke access through reconciliation before permanent deletion.'
          }), { status: 409, headers: CORS_HEADERS });
        }

        const affectedCollections = await findAffectedCollectionsForFile(
          db,
          existing.id,
          [existing.tags || '', existing.category || '']
        ).catch(() => []);

        await db.batch([
          db.prepare(`DELETE FROM user_saved WHERE file_id IN (?, ?)`).bind(existing.id, objectKey),
          db.prepare(`DELETE FROM cart_logs WHERE file_id IN (?, ?)`).bind(existing.id, objectKey),
          db.prepare(`DELETE FROM file_folder_membership WHERE file_id = ?`).bind(existing.id),
          db.prepare(`INSERT OR REPLACE INTO catalog_deleted_files (id, cloudflare_key, deleted_at, reason) VALUES (?, ?, ?, ?)`).bind(existing.id, objectKey, new Date().toISOString(), 'admin_permanent_delete'),
          db.prepare(`DELETE FROM files WHERE id = ?`).bind(existing.id)
        ]);

        await invalidateCache('files_page1');
        await invalidateCache('files_page2');
        await invalidateCache('files_page3');
        await bumpFilesCacheEpoch(url.origin);
        await refreshCollectionIds(db, affectedCollections).catch(() => 0);
        await bumpCollectionCacheEpoch(url.origin);
        console.log('File permanently deleted from D1:', existing.id);
        return new Response(JSON.stringify({
          success: true, deleted: true, fileId: existing.id, cloudflareKey: objectKey
        }), { headers: CORS_HEADERS });
      } catch (error) {
        console.error('D1 delete error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message, fileId }), { status: 500, headers: CORS_HEADERS });
      }
    }

    if (method === 'DELETE' && url.pathname.startsWith('/api/admin/folders/')) {
      const folderId = decodeURIComponent(url.pathname.split('/api/admin/folders/')[1]);
      if (!folderId) {
        return new Response(JSON.stringify({ success: false, error: 'Folder ID required' }), { status: 400, headers: CORS_HEADERS });
      }
      try {
        const folder = await db.prepare(`SELECT id, source_path FROM content_folders WHERE id = ?`).bind(folderId).first();
        if (!folder) {
          return new Response(JSON.stringify({ success: true, deleted: false, message: 'Folder not found' }), { headers: CORS_HEADERS });
        }
        const children = await db.prepare(`SELECT COUNT(*) AS total FROM content_folders WHERE parent_id = ?`).bind(folder.id).first();
        const members = await db.prepare(`SELECT COUNT(*) AS total FROM file_folder_membership WHERE folder_id = ?`).bind(folder.id).first();
        if ((children?.total || 0) > 0 || (members?.total || 0) > 0) {
          return new Response(JSON.stringify({
            success: false,
            error: 'Move or delete nested folders and member files first. The folder hierarchy is never changed implicitly.'
          }), { status: 409, headers: CORS_HEADERS });
        }
        await db.batch([
          db.prepare(`INSERT OR REPLACE INTO catalog_deleted_folders (id, source_path, deleted_at, reason) VALUES (?, ?, ?, ?)`).bind(folder.id, folder.source_path || '', new Date().toISOString(), 'admin_permanent_delete'),
          db.prepare(`DELETE FROM content_folders WHERE id = ?`).bind(folder.id)
        ]);
        await invalidateCache('files_page1');
        await invalidateCache('files_page2');
        await invalidateCache('files_page3');
        return new Response(JSON.stringify({ success: true, deleted: true, folderId: folder.id }), { headers: CORS_HEADERS });
      } catch (error) {
        console.error('Folder delete error:', error);
        return new Response(JSON.stringify({ success: false, error: error.message, folderId }), { status: 500, headers: CORS_HEADERS });
      }
    }

    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: CORS_HEADERS });
  }
};
