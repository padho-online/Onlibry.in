// Local read-only / slug-safety regression for the BloggerX content Worker.
// Uses an in-memory SQLite copy of blog-api/schema.sql; no production D1 or
// network resources are touched.

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import worker from '../blog-api/src/index.js';

const SECRET = 'blog_api_local_test_secret';
const sql = new DatabaseSync(':memory:');
sql.exec(readFileSync(resolve(process.cwd(), 'blog-api/schema.sql'), 'utf8'));

const insert = sql.prepare(`
  INSERT INTO posts (
    id, title, slug, content, excerpt, meta_title, meta_description, og_image, tags,
    author_id, author_name, author_email, status, published_at, created_at, updated_at, views, likes
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insert.run(
  'post_published', 'IBPS RRB Scale 2 & 3 Admit Card', 'ibps-rrb-scale-2-3-admit-card',
  '<p>Published article body with enough words.</p>', 'Published article body with enough words.',
  'IBPS RRB Scale 2 & 3 Admit Card', 'Published article body with enough words.', 'https://img.example/a.jpg', 'IBPS',
  'author-1', 'Onlibry Team', 'author@example.com', 'published', '2026-12-20T10:00:00.000Z',
  '2026-12-20T09:00:00.000Z', '2026-12-20T10:00:00.000Z', 7924, 3
);
insert.run(
  'post_draft', 'Draft Article', 'draft-article',
  '<p>Draft body.</p>', 'Draft body.', 'Draft Article', 'Draft body.', '', 'Tests',
  'author-1', 'Onlibry Team', 'author@example.com', 'draft', null,
  '2026-12-21T09:00:00.000Z', '2026-12-21T09:00:00.000Z', 11, 0
);
insert.run(
  'post_other_draft', 'Other Draft', 'other-draft',
  '<p>Other body.</p>', 'Other body.', 'Other Draft', 'Other body.', '', 'Tests',
  'author-2', 'Other Author', 'other@example.com', 'draft', null,
  '2026-12-21T09:00:00.000Z', '2026-12-21T09:00:00.000Z', 0, 0
);

const statement = (text) => {
  const bind = (...params) => {
    const runStatement = () => sql.prepare(text);
    return {
      first: async () => runStatement().get(...params) ?? null,
      all: async () => ({ results: runStatement().all(...params) }),
      run: async () => ({ meta: { changes: runStatement().run(...params).changes } })
    };
  };
  return {
    ...bind(),
    bind,
    first: async () => sql.prepare(text).get() ?? null,
    all: async () => ({ results: sql.prepare(text).all() }),
    run: async () => ({ meta: { changes: sql.prepare(text).run().changes } })
  };
};
const env = {
  DB: {
    prepare: statement,
    batch: async (statements) => Promise.all(statements.map(statement => statement.all()))
  },
  INSTAGRAM_CLEANUP_SECRET: SECRET
};

async function api(path, { method = 'GET', body, author, admin = false } = {}) {
  const url = 'https://blog.test' + path;
  const headers = { 'Content-Type': 'application/json' };
  if (author) {
    const identity = encodeURIComponent(JSON.stringify({
      uid: author, isAdmin: admin, name: 'Onlibry Team', email: 'author@example.com'
    }));
    const timestamp = String(Date.now());
    const message = JSON.stringify(['blog-author-v1', method, path, identity, timestamp]);
    headers['X-Blog-Identity'] = identity;
    headers['X-Blog-Time'] = timestamp;
    headers['X-Blog-Signature'] = createHmac('sha256', SECRET).update(message).digest('hex');
  }
  const response = await worker.fetch(new Request(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env, {});
  const data = await response.json();
  return { status: response.status, data };
}

const rawPost = id => ({ ...sql.prepare('SELECT * FROM posts WHERE id = ?').get(id) });
const publishedBefore = rawPost('post_published');
const draftBefore = rawPost('post_draft');

// Public reads: strictly read-only, never increment views, never expose views.
let response = await api('/api/post/ibps-rrb-scale-2-3-admit-card');
assert.equal(response.status, 200);
assert.equal(response.data.success, true);
assert.equal(response.data.post.id, 'post_published');
assert.equal(response.data.post.title, 'IBPS RRB Scale 2 & 3 Admit Card');
assert.equal('views' in response.data.post, false);
assert.equal('legacyViews' in response.data.post, false);
assert.equal(JSON.stringify(response.data).includes('7924'), false);
let after = rawPost('post_published');
assert.equal(after.views, 7924, 'public article fetch never increments legacy views');
assert.equal(after.updated_at, publishedBefore.updated_at);
assert.equal(after.likes, publishedBefore.likes);

response = await api('/api/post/ibps-rrb-scale-2-3-admit-card');
assert.equal(response.status, 200);
assert.equal(rawPost('post_published').views, 7924, 'repeat GET remains read-only');

response = await api('/api/posts');
assert.equal(response.status, 200);
assert.equal(response.data.posts.length, 1, 'public listing only includes published posts');
assert.equal(response.data.posts[0].id, 'post_published');
assert.equal('views' in response.data.posts[0], false);
assert.equal('legacyViews' in response.data.posts[0], false);
assert.equal(JSON.stringify(response.data).includes('7924'), false);
assert.equal(rawPost('post_published').views, 7924, 'public listing never increments views');

response = await api('/api/post/draft-article');
assert.equal(response.status, 404);
assert.equal(rawPost('post_draft').views, 11);

// Admin stats remain separate from canonical analytics.
response = await api('/api/admin/posts?statsOnly=1', { author: 'author-1', admin: true });
assert.equal(response.status, 200);
assert.equal(response.data.success, true);
assert.equal(response.data.stats.total, 3);
assert.equal(response.data.stats.published, 1);
assert.equal(response.data.stats.drafts, 2);
assert.equal(response.data.stats.legacyViews, 7935);
assert.equal(rawPost('post_published').views, 7924);

response = await api('/api/admin/posts?statsOnly=1');
assert.equal(response.status, 401);

// Published post edits preserve the existing URL and keep content updates working.
response = await api('/api/posts/post_published', {
  method: 'PUT', author: 'author-1', admin: true,
  body: { title: 'Updated IBPS title', content: '<p>Updated body.</p>', meta: { slug: 'new-published-slug' } }
});
assert.equal(response.status, 409);
assert.equal(response.data.code, 'SLUG_LOCKED');
assert.equal(rawPost('post_published').slug, 'ibps-rrb-scale-2-3-admit-card');
assert.equal(rawPost('post_published').title, publishedBefore.title);

response = await api('/api/posts/post_published', {
  method: 'PUT', author: 'author-1', admin: true,
  body: { title: 'Updated IBPS title', content: '<p>Updated body.</p>', meta: { title: 'Updated IBPS title', slug: 'ibps-rrb-scale-2-3-admit-card' } }
});
assert.equal(response.status, 200);
assert.equal(response.data.success, true);
assert.equal(response.data.post.slug, 'ibps-rrb-scale-2-3-admit-card');
assert.equal(rawPost('post_published').title, 'Updated IBPS title');
assert.equal(rawPost('post_published').published_at, publishedBefore.published_at, 'publish history is preserved');
assert.equal(rawPost('post_published').views, 7924, 'editing does not alter legacy views');

// Admin can still change a published title without changing its slug.
response = await api('/api/posts/post_published', {
  method: 'PUT', author: 'author-1', admin: true,
  body: { title: 'UGC NET Dec 2026 Schedule', content: '<p>Updated body.</p>' }
});
assert.equal(response.status, 200);
assert.equal(response.data.post.slug, 'ibps-rrb-scale-2-3-admit-card');
assert.equal(rawPost('post_published').title, 'UGC NET Dec 2026 Schedule');

// Unpublished posts may change to a valid unique slug, but not invalid/duplicate slugs.
response = await api('/api/posts/post_draft', {
  method: 'PUT', author: 'author-1',
  body: { meta: { slug: 'Invalid Slug!' } }
});
assert.equal(response.status, 400);
assert.equal(response.data.code, 'INVALID_SLUG');
assert.equal(rawPost('post_draft').slug, 'draft-article');

response = await api('/api/posts/post_draft', {
  method: 'PUT', author: 'author-1',
  body: { meta: { slug: 'other-draft' } }
});
assert.equal(response.status, 409);
assert.equal(response.data.code, 'SLUG_CONFLICT');
assert.equal(rawPost('post_draft').slug, 'draft-article');

response = await api('/api/posts/post_draft', {
  method: 'PUT', author: 'author-1',
  body: { title: 'Draft Article Renamed', meta: { slug: 'draft-renamed' } }
});
assert.equal(response.status, 200);
assert.equal(response.data.post.slug, 'draft-renamed');
assert.equal(rawPost('post_draft').slug, 'draft-renamed');
assert.equal(rawPost('post_draft').status, 'draft');
assert.equal(rawPost('post_draft').published_at, draftBefore.published_at);

// Another author cannot edit this author's draft.
response = await api('/api/posts/post_draft', {
  method: 'PUT', author: 'author-2',
  body: { title: 'Unauthorized edit' }
});
assert.equal(response.status, 404);
assert.equal(rawPost('post_draft').slug, 'draft-renamed');

// Creating a post validates slugs and duplicate conflicts.
response = await api('/api/posts', {
  method: 'POST', author: 'author-1',
  body: { title: 'Fresh Article', content: '<p>Fresh body.</p>', status: 'draft' }
});
assert.equal(response.status, 200);
assert.equal(response.data.slug, 'fresh-article');
const fresh = rawPost(response.data.postId);
assert.equal(fresh.status, 'draft');
assert.equal(fresh.published_at, null);

response = await api('/api/posts', {
  method: 'POST', author: 'author-1',
  body: { title: 'Fresh Article', content: '<p>Duplicate body.</p>', status: 'draft' }
});
assert.equal(response.status, 409);
assert.equal(response.data.code, 'SLUG_CONFLICT');

response = await api('/api/posts', {
  method: 'POST', author: 'author-1',
  body: { title: 'Bad Slug', content: '<p>Body.</p>', meta: { slug: 'Bad Slug!' }, status: 'draft' }
});
assert.equal(response.status, 400);
assert.equal(response.data.code, 'INVALID_SLUG');

console.log('PASS: blog API read-only fetches, legacy separation and slug safety tests');
sql.close();
