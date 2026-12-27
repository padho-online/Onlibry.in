import { accountProgressRoute } from './account-progress.mjs';
import { newBookContent, newId, slugPattern, validateBook } from './content.mjs';
import { bookWriteFields } from './import-identity.mjs';

import { findTemplate, instantiateTemplate, templatesRoute } from './templates.mjs';
import { mediaRoute } from './media.mjs';
import { bookIdPattern, bookPurchasePrice } from './permissions.mjs';
import { createReaderIndex, searchBookIndex } from './reader-index.mjs';
import { pdfRoute } from './pdf-jobs.mjs';
import { offlineRoute } from './offline.mjs';
import { booksInCollection, catalogBooks, discoverBooks } from './discovery.mjs';
import { reportBookIssue } from './report.mjs';
import { applyNewBookSettings, loadModuleSettings, validateModuleSettings } from './settings.mjs';
import { bookActivitySummary, recordBookActivity } from './activity.mjs';
import { bookDeletion } from './admin-delete.mjs';
import {
  applyBookBulkBatch, buildSafeBookExportRows, deleteBookTaxonomy, exportBookCatalog,
  getBookBulkHistory, getBookBulkSettings, listBookTaxonomy, previewBookBulkChanges,
  rollbackBookBackup, saveBookBulkSettings, upsertBookTaxonomy,
} from './bulk.mjs';

const methods = {
  'media-list': 'GET', 'media-upload': 'POST', 'media-retire': 'POST', 'media-admin': 'GET', 'media-public': 'GET', 'cover-public': 'GET',
  'progress-get': 'GET', 'progress-save': 'POST', 'my-books': 'GET',
  'pdf-request': 'POST', 'pdf-status': 'GET', 'pdf-download': 'GET',
  'offline-package': 'GET', 'offline-status': 'GET',
  templates: 'GET', template: 'GET', 'template-save': 'POST', 'template-delete': 'POST',
  catalog: 'GET', discover: 'GET', collections: 'GET', 'collection-books': 'GET', book: 'GET', manifest: 'GET', topic: 'GET',
  search: 'GET', report: 'POST', list: 'GET', draft: 'GET', versions: 'GET', 'admin-counts': 'GET',
  create: 'POST', save: 'POST', publish: 'POST', status: 'POST', restore: 'POST', commerce: 'POST',
  'module-settings': 'GET', 'module-settings-save': 'POST',
  analytics: 'GET',
  'delete-impact': 'GET', delete: 'POST', 'admin-categories': 'GET', 'admin-pdf-jobs': 'GET',
  'bulk-export': 'GET', 'bulk-preview': 'POST', 'bulk-apply': 'POST', 'bulk-rollback': 'POST',
  'bulk-history': 'GET', 'bulk-settings': 'GET', 'bulk-settings-save': 'POST',
  'bulk-taxonomy': 'GET', 'bulk-taxonomy-save': 'POST', 'bulk-taxonomy-delete': 'POST', 'bulk-gas': 'POST',
};
const pageSize = 24;
const publicFields = 'b.id, b.slug, v.title, v.description, v.category, v.version, b.reading_access';
const publicJoin = 'FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version';
const adminFields = 'id, slug, title, description, category, status, revision, published_version, updated_at, reading_access, sale_price_paise, purchase_permissions, sample_text, free_offline';

function reject(status, message, code) { throw Object.assign(new Error(message), { booksStatus: status, code }); }
function draftBook(row) {
  const { draft, metadata, ...book } = row;
  return { ...book, metadata: JSON.parse(metadata), content: JSON.parse(draft) };
}

async function readBody(request) {
  if (!request.body || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
    reject(415, 'Send an application/json body');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1280 * 1024) {
        await reader.cancel();
        reject(413, 'Book request exceeds 1280 KiB');
      }
      body += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(body + decoder.decode());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) reject(400, 'Expected an object');
    return parsed;
  } catch (error) {
    if (error.booksStatus) throw error;
    reject(400, 'Invalid JSON body');
  } finally {
    reader.releaseLock();
  }
}

function validated(input, publishing) {
  try { return validateBook(input, { publishing }); }
  catch (error) { reject(422, error.message); }
}
const hasExternalImages = content => content.units.some(unit => unit.topics.some(topic => topic.blocks.some(block =>
  block.type === 'image' || block.answerBlocks?.some(part => part.type === 'image') ||
  block.promptBlocks?.some(part => part.type === 'image'))));

export async function routeBooks(request, { db, bucket, enabled, blocked, verifyAdmin, verifyIdentity, verifyAccess, dispatchPdf, guestSample }) {
  const reply = (data, status = 200, headers = {}) => Response.json(data, {
    status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...(guestSample?.cookie ? { 'Set-Cookie': guestSample.cookie } : {}), ...headers },
  });
  if (!enabled || !db || blocked) return reply({ error: 'BooksEngineX is unavailable' }, 503);
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'catalog';
  if (!Object.hasOwn(methods, action)) return reply({ error: 'Unknown book action' }, 404);
  if (request.method !== methods[action]) return reply({ error: 'Method not allowed' }, 405, { Allow: methods[action] });
  const query = (sql, ...params) => db.prepare(sql).bind(...params);
  try {
    async function account() {
      const authorization = request.headers.get('Authorization');
      if (!authorization?.startsWith('Bearer ') || !verifyIdentity) return null;
      try { return await verifyIdentity(authorization.slice(7)); }
      catch { return null; }
    }
    async function allowGuestBook(book, identity) {
      if (!identity?.uid && guestSample && !(await guestSample.claim('book', book.id))) {
        reject(403, 'You have used your guest book. Sign in to read another book.', 'GUEST_SAMPLE_USED');
      }
    }
    const published = async (key, value) => {
      const book = await query('SELECT ' + publicFields + ', b.sale_price_paise, b.free_offline, CASE WHEN v.public_preview=1 THEN v.sample_text ELSE \'\' END AS sample_text, v.metadata, v.published_at ' + publicJoin +
        " WHERE b.status='published' AND b." + key + '=?', value).first();
      return book ? { ...book, metadata: JSON.parse(book.metadata) } : null;
    };
    async function access(book, identity) {
      const free = book.reading_access === 'free';
      const denied = { allowed: false, expiresAt: null };
      const freeOffline = free && book.free_offline === 1;
      const fallback = { read: { allowed: free, expiresAt: null }, pdf: denied, offline: { allowed: freeOffline, expiresAt: null },
        ads: denied, adsResolved: !request.headers.has('Authorization') };
      if (!identity?.uid) return fallback;
      try {
        const decision = await verifyAccess?.(identity.uid, book.id);
        return decision?.version === book.version && decision.readingAccess === book.reading_access
          ? { read: decision.read, pdf: decision.pdf, offline: freeOffline ? fallback.offline : decision.offline ?? denied, ads: decision.ads, adsResolved: true,
            checkoutAvailable: decision.checkoutAvailable === true }
          : fallback;
      } catch {
        return fallback;
      }
    }
    const currentVersion = async (book, field, params = []) => {
      const row = await query('SELECT ' + field + ' AS value ' + publicJoin +
        " WHERE b.status='published' AND b.id=? AND b.published_version=? AND b.reading_access=?",
        ...params, book.id, book.version, book.reading_access).first();
      if (!row) reject(404, 'Book not found');
      return JSON.parse(row.value);
    };
    const content = book => currentVersion(book, 'v.content');
    async function index(book, kind) {
      const stored = await currentVersion(book, kind === 'manifest' ? 'v.reader_manifest' : 'v.search_index');
      if (stored && (kind === 'manifest' ? stored.indexVersion === 2 : Array.isArray(stored) && stored.every(item => typeof item.prompt === 'string' && typeof item.answer === 'string'))) return stored;
      return createReaderIndex(await content(book))[kind];
    }
    if (action === 'catalog') {
      const limitParam = Number(url.searchParams.get('limit'));
      const effectivePageSize = Number.isInteger(limitParam) && limitParam > 0 && limitParam <= 200 ? limitParam : pageSize;
      return reply(await catalogBooks({ query, params: url.searchParams, pageSize: effectivePageSize, reject }));
    }
    if (action === 'discover') {
      const term = (url.searchParams.get('q') ?? '').trim();
      if (term.length < 2 || term.length > 80) reject(400, 'Enter 2 to 80 characters to search');
      return reply({ books: await discoverBooks(db, term) });
    }
    if (action === 'collections') {
      const [manual, metadata] = await Promise.all([
        query(`SELECT r.collection_slug AS slug,COUNT(*) AS books
          FROM books_collection_refs r JOIN books_catalog b ON b.id=r.book_id AND b.published_version=r.version
          WHERE b.status='published' GROUP BY r.collection_slug ORDER BY books DESC,slug LIMIT 24`).all(),
        query(`SELECT field,value,COUNT(*) AS books FROM books_discovery_facets
          WHERE field IN ('examination','university','course','subject','semester','year')
          GROUP BY field,value HAVING COUNT(*)>=2 ORDER BY books DESC,field,value LIMIT 24`).all(),
      ]);
      return reply({ collections: manual.results, groups: metadata.results });
    }
    if (action === 'collection-books') {
      const slug = url.searchParams.get('collection') ?? '';
      if (slug.length > 120 || !slugPattern.test(slug)) reject(400, 'Invalid collection slug');
      return reply({ books: await booksInCollection(db, slug) });
    }
    if (action === 'report') {
      const identity = await account();
      if (!identity?.uid) reject(401, 'Sign in to report an issue');
      const { slug, version, unit, topic, message } = await readBody(request);
      if (typeof slug !== 'string' || typeof message !== 'string' || message.trim().length < 5 || message.length > 1200) {
        reject(422, 'Describe the issue in 5 to 1200 characters');
      }
      const book = await published('slug', slug);
      if (!book || book.version !== version || !(await access(book, identity)).read.allowed) reject(404, 'Book not found');
      const manifest = await index(book, 'manifest');
      const selected = manifest.units.find(item => item.id === unit)?.topics.find(item => item.id === topic);
      if (!selected) reject(404, 'Topic not found');
      if (!await reportBookIssue({ book, topic: selected, identity, message: message.trim(), query })) reject(429, 'You can report up to five book issues per day');
      await recordBookActivity(query, book.id, identity.uid, [['issue_report', selected.id]]);
      return reply({ reported: true }, 201);
    }
    if (action.startsWith('pdf-')) {
      const identity = await account();
      if (!identity?.uid) reject(401, 'Sign in to download book PDFs');
      const body = action === 'pdf-request' ? await readBody(request) : null;
      const slug = body?.slug ?? url.searchParams.get('slug') ?? '';
      const version = body?.version ?? Number(url.searchParams.get('version'));
      if (typeof slug !== 'string' || !slugPattern.test(slug) || !Number.isSafeInteger(version) || version < 1) {
        reject(400, 'Invalid book PDF version');
      }
      const book = await published('slug', slug);
      if (!book || book.version !== version) reject(404, 'Book publication not found');
      if (!(await access(book, identity)).pdf?.allowed) reject(403, 'Book PDF download permission is required');
      const response = await pdfRoute({ action, book, query, bucket, dispatch: dispatchPdf, reply, reject });
      if (action === 'pdf-download' && response.ok) await recordBookActivity(query, book.id, identity.uid, [['pdf_download', String(version)]]);
      return response;
    }
    if (action.startsWith('offline-')) {
      const identity = await account();
      if (request.headers.has('Authorization') && !identity?.uid) reject(401, 'Sign in to refresh offline access');
      const book = await published('slug', url.searchParams.get('slug') ?? '');
      if (!book || url.searchParams.get('version') !== String(book.version)) reject(404, 'Book publication not found');
      const capability = (await access(book, identity)).offline;
      if (action === 'offline-package' && capability?.allowed) await allowGuestBook(book, identity);
      const response = await offlineRoute({ action, book, identity, capability,
        query, bucket, content, reply, reject });
      if (action === 'offline-package' && response.ok) {
        await recordBookActivity(query, book.id, identity?.uid, [['offline_copy', String(book.version)]]);
      }
      return response;
    }
    if (['book', 'manifest', 'topic', 'search'].includes(action)) {
      const slug = url.searchParams.get('slug') ?? '';
      const book = await published('slug', slug);
      if (!book) reject(404, 'Book not found');
      const identity = await account();
      const capabilities = await access(book, identity);
      if (action === 'topic' || action === 'search') {
        if (!capabilities.read.allowed || url.searchParams.get('version') !== String(book.version)) reject(404, 'Book not found');
        if (action === 'search') {
          const term = (url.searchParams.get('q') ?? '').trim();
          if (term.length < 2 || term.length > 100) reject(400, 'Enter 2 to 100 characters to search');
          await allowGuestBook(book, identity);
          return reply({ results: searchBookIndex(await index(book, 'search'), term) });
        }
        const manifest = await index(book, 'manifest');
        const unitIndex = manifest.units.findIndex(unit => unit.id === url.searchParams.get('unit'));
        const topicIndex = manifest.units[unitIndex]?.topics.findIndex(topic => topic.id === url.searchParams.get('topic'));
        if (unitIndex < 0 || topicIndex < 0) reject(404, 'Topic not found');
        const topic = await currentVersion(book, 'json_extract(v.content,?)', [`$.units[${unitIndex}].topics[${topicIndex}]`]);
        if (!topic) reject(404, 'Topic not found');
        await allowGuestBook(book, identity);
        await recordBookActivity(query, book.id, identity?.uid, [['topic_read', topic.id]]);
        return reply({ topic });
      }
      const { sale_price_paise: salePrice, free_offline: _offline, ...metadata } = book;
      const guestDetails = Boolean(guestSample && !identity?.uid && action === 'manifest' && url.searchParams.get('details') === '1');
      if (capabilities.read.allowed && !guestDetails) await allowGuestBook(book, identity);
      const source = capabilities.read.allowed ? action === 'manifest' ? await index(book, 'manifest') : await content(book) : null;
      const payload = guestDetails && source ? {
        ...source, units: source.units.map(unit => ({
          id: unit.id, title: unit.title, number: unit.number, topics: unit.topics.map(({ id, title }) => ({ id, title })),
        })),
      } : source;
      const readerManifest = action === 'manifest' ? source ?? await currentVersion(book, 'v.reader_manifest') : source;
      const units = readerManifest?.units;
      const topics = units?.flatMap(unit => unit.topics);
      const counts = units && { units: units.length, topics: topics.length,
        questions: topics.reduce((total, topic) => total + (topic.questions?.length ??
          topic.blocks?.filter(block => ['question', 'mcq'].includes(block.type)).length ?? 0), 0) };
      if (payload && !guestDetails) await recordBookActivity(query, book.id, identity?.uid, [['book_open', '']]);
      return reply({ book: { ...metadata, pricePaise: bookPurchasePrice({ ...metadata, sale_price_paise: salePrice }),
        ...(counts ? { counts } : {}), ...(payload ? { content: payload } : {}) }, capabilities });
    }

    if (action === 'media-public' || action === 'cover-public') {
      const book = await published('slug', url.searchParams.get('slug') ?? '');
      const version = url.searchParams.get('version');
      if (!book || ((version !== null || action === 'cover-public') && version !== String(book.version))) reject(404, 'Image not found');
      const identity = action === 'media-public' && (guestSample || book.reading_access !== 'free') ? await account() : null;
      if (action === 'media-public' && book.reading_access !== 'free' && !(await access(book, identity)).read.allowed) {
        reject(404, 'Image not found');
      }
      const media = await mediaRoute({ action, request, url, query, bucket, reject, reply, book });
      if (action !== 'media-public' || !guestSample || !media.ok) return media;
      await allowGuestBook(book, identity);
      if (!guestSample.cookie) return media;
      const headers = new Headers(media.headers);
      headers.set('Set-Cookie', guestSample.cookie);
      return new Response(media.body, { status: media.status, headers });
    }
    if (['progress-get', 'progress-save', 'my-books'].includes(action)) {
      const identity = await account();
      if (!identity?.uid) reject(401, 'Sign in to sync reading progress');
      const body = request.method === 'POST' ? await readBody(request) : null;
      return await accountProgressRoute({ action, url, query, body, identity, reject, reply, async authorizedBook(id) {
        const book = await published('id', id);
        if (!book) reject(404, 'Book not found');
        const capabilities = await access(book, identity);
        const offlineMode = (body?.mode ?? url.searchParams.get('mode')) === 'offline';
        if (!capabilities.read.allowed && !(offlineMode && capabilities.offline.allowed)) reject(404, 'Book not found');
        return action === 'progress-save' ? content(book) : null;
      } });
    }
    const admin = await verifyAdmin({ headers: Object.fromEntries(request.headers) });
    if (!admin.allowed) reject(admin.status, 'Book administrator authorization required');
    if (action === 'module-settings') return reply(await loadModuleSettings(query));
    if (action === 'module-settings-save') {
      const { revision, settings: input } = await readBody(request);
      if (!Number.isSafeInteger(revision) || revision < 0) reject(422, 'Invalid Books settings revision');
      let settings;
      try { settings = validateModuleSettings(input); }
      catch (error) { reject(422, error.message); }
      const saved = await query(`INSERT INTO books_module_settings(id,values_json,revision,updated_by)
        SELECT 1,?,1,? WHERE ?=0 OR EXISTS (SELECT 1 FROM books_module_settings WHERE id=1)
        ON CONFLICT(id) DO UPDATE SET values_json=excluded.values_json,revision=books_module_settings.revision+1,updated_by=excluded.updated_by
        WHERE books_module_settings.revision=?`, JSON.stringify(settings), admin.uid, revision, revision).run();
      if (!saved.meta.changes) reject(409, 'Books settings changed. Reload before saving.');
      return reply({ revision: revision + 1, settings });
    }
    if (action.startsWith('media-')) {
      const uploadKiB = action === 'media-upload' ? (await loadModuleSettings(query)).settings.mediaUploadKiB : undefined;
      return await mediaRoute({ action, request, url, query, bucket, reject, reply, admin, uploadKiB });
    }
    if (action === 'admin-counts') {
      const { results } = await query('SELECT status, COUNT(*) AS total FROM books_catalog GROUP BY status').all();
      const counts = Object.fromEntries(results.map(row => [row.status, Number(row.total)]));
      return reply({ counts, total: results.reduce((sum, row) => sum + Number(row.total), 0) });
    }
    if (action === 'admin-categories') {
      const { results } = await query(`SELECT category,COUNT(*) AS books,
        SUM(status='published') AS published FROM books_catalog GROUP BY category ORDER BY category COLLATE NOCASE LIMIT 100`).all();
      return reply({ categories: results });
    }
    if (action === 'admin-pdf-jobs') {
      const { results } = await query(`SELECT b.id,b.title,p.version,p.state,p.attempts
        FROM books_pdf_jobs p JOIN books_catalog b ON b.id=p.book_id
        ORDER BY p.due_at DESC,b.id LIMIT 50`).all();
      return reply({ jobs: results });
    }
    if (action === 'bulk-export') {
      const exported = await exportBookCatalog(query);
      return reply({ ...exported, sheetRows: buildSafeBookExportRows(exported.items) });
    }
    if (action === 'bulk-history') return reply(await getBookBulkHistory(query));
    if (action === 'bulk-settings') return reply(await getBookBulkSettings(query));
    if (action === 'bulk-taxonomy') return reply({ taxonomy: await listBookTaxonomy(query) });
    if (action === 'list') {
      const after = url.searchParams.get('after');
      const status = url.searchParams.get('status') || 'all';
      const access = url.searchParams.get('access') || 'all';
      const term = (url.searchParams.get('q') || '').trim();
      const category = (url.searchParams.get('category') || '').trim();
      const sort = url.searchParams.get('sort') || 'recent';
      if (!['all', 'published', 'draft', 'archived'].includes(status) || !['all', 'free', 'restricted'].includes(access) ||
          !['recent', 'title'].includes(sort) || term.length > 180 || category.length > 120) reject(400, 'Invalid admin filters');
      const conditions = [], params = [];
      const add = (sql, ...values) => { conditions.push(sql); params.push(...values); };
      if (status === 'draft') add("status IN ('draft','unpublished')");
      else if (status !== 'all') add('status=?', status);
      if (access !== 'all') add('reading_access=?', access);
      if (term) add('instr(lower(title),lower(?)) + instr(slug,lower(?)) + instr(lower(category),lower(?))>0', term, term, term);
      if (category) add('category=? COLLATE NOCASE', category);
      const cursor = after ? await query('SELECT updated_at, id, title FROM books_catalog WHERE id=?', after).first() : null;
      if (after && !cursor) reject(400, 'Invalid admin cursor');
      if (cursor && sort === 'title') add('(title COLLATE NOCASE,id) > (?,?)', cursor.title, cursor.id);
      else if (cursor) add('(updated_at,id) < (?,?)', cursor.updated_at, cursor.id);
      const { results } = await query(`SELECT ${adminFields},
        (SELECT asset_id FROM books_cover_refs c WHERE c.book_id=books_catalog.id AND c.version=books_catalog.published_version) AS coverAssetId,
        json_array_length(draft,'$.units') AS units,
        (SELECT count(*) FROM json_each(draft,'$.units') u, json_each(u.value,'$.topics') t, json_each(t.value,'$.blocks') q
          WHERE json_extract(q.value,'$.type') IN ('question','mcq')) AS questions
        FROM books_catalog ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
        ORDER BY ${sort === 'title' ? 'title COLLATE NOCASE,id' : 'updated_at DESC,id DESC'} LIMIT ?`, ...params, pageSize + 1).all();
      const books = results.slice(0, pageSize);
      return reply({ books, next: results.length > pageSize ? books.at(-1).id : null });
    }
    const body = request.method === 'POST' ? await readBody(request) : null;
    if (action.startsWith('template')) return await templatesRoute({ action, query, url, body, admin, reject, reply });
    if (action === 'bulk-preview') return reply(await previewBookBulkChanges(query, body.rows || []));
    if (action === 'bulk-apply') {
      return reply(await applyBookBulkBatch(db, query, {
        rows: body.rows || [], idempotencyKey: body.idempotencyKey || '', jobId: body.jobId || '',
        actor: admin.uid, batchSize: body.batchSize,
      }));
    }
    if (action === 'bulk-rollback') return reply(await rollbackBookBackup(query, { backupId: body.backupId, actor: admin.uid }));
    if (action === 'bulk-settings-save') return reply(await saveBookBulkSettings(query, body, admin.uid));
    if (action === 'bulk-taxonomy-save') return reply({ taxonomy: await upsertBookTaxonomy(query, body) });
    if (action === 'bulk-taxonomy-delete') return reply({ taxonomy: await deleteBookTaxonomy(query, body) });
    if (action === 'bulk-gas') {
      const row = await query('SELECT apps_script_url, gas_secret FROM book_bulk_settings WHERE id = 1').first();
      const targetUrl = body.appsScriptUrl || row?.apps_script_url || '';
      if (!targetUrl) reject(400, 'Google Apps Script URL is not configured');
      let parsed;
      try {
        parsed = new URL(targetUrl);
        if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('script.google.com')) throw Error();
      } catch { reject(400, 'Apps Script URL must be an HTTPS script.google.com URL'); }
      const gasRes = await fetch(parsed.href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, secret: body.gasSecret || row?.gas_secret || '' }),
        signal: AbortSignal.timeout(25000),
      });
      const text = await gasRes.text();
      let data;
      try { data = JSON.parse(text); } catch { reject(502, 'Apps Script returned non-JSON response'); }
      return reply(data, gasRes.ok ? 200 : 502);
    }
    if (action === 'create') {
      const { templateId: requestedTemplate, ...input } = bookWriteFields(body);
      const { settings } = await loadModuleSettings(query);
      const templateId = requestedTemplate ?? (input.content === undefined ? settings.templateId : '');
      if (templateId) {
        const template = await findTemplate(templateId, query);
        if (!template) reject(404, 'Template not found');
        if ('content' in input) reject(422, 'Select a template or provide content');
        input.content = instantiateTemplate(template.content);
      }
      const book = validated({ ...input, content: applyNewBookSettings(input.content ?? newBookContent(), settings) });
      const id = newId();
      const result = await query(
        'INSERT INTO books_catalog (id, slug, title, description, category, draft, updated_by, sample_text, metadata, reading_access, purchase_permissions, free_offline) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO NOTHING',
        id, book.slug, book.title, book.description, book.category, JSON.stringify(book.content), admin.uid, book.sample_text ?? '',
        JSON.stringify(book.metadata ?? {}), settings.readingAccess, settings.includePdf ? 3 : 1, Number(settings.freeOffline)).run();
      if (!result.meta.changes) reject(409, 'Book slug is already in use');
      return reply({ id }, 201);
    }
    const id = body?.id ?? url.searchParams.get('id');
    if (typeof id !== 'string' || !bookIdPattern.test(id)) reject(400, 'Invalid book ID');
    if (action === 'analytics') {
      if (!await query('SELECT id FROM books_catalog WHERE id=?', id).first()) reject(404, 'Book not found');
      return reply({ days: 30, totals: await bookActivitySummary(query, id) });
    }
    const row = await query('SELECT ' + adminFields + ', draft, metadata FROM books_catalog WHERE id=?', id).first();
    if (!row) reject(404, 'Book not found');
    if (action === 'draft') return reply({ book: draftBook(row) });
    if (action === 'delete-impact') return await bookDeletion({ action, book: draftBook(row), query, db, reply, reject });
    if (action === 'versions') {
      const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before) || before < 1) reject(400, 'Invalid version cursor');
      const { results } = await query(
        'SELECT version, title, published_at FROM books_versions WHERE book_id=? AND version<? ORDER BY version DESC LIMIT ?',
        id, before, pageSize + 1).all();
      return reply({ versions: results.slice(0, pageSize), next: results.length > pageSize ? results[pageSize - 1].version : null });
    }
    if (row.revision !== body.revision) reject(409, 'This draft changed. Reload before trying again');
    if (action === 'delete') return await bookDeletion({ action, book: draftBook(row), body, query, db, reply, reject });
    let result;
    if (action === 'save' || action === 'restore') {
      let book = body.book;
      if (action === 'restore') {
        if (!Number.isSafeInteger(body.version) || body.version < 1) reject(400, 'Invalid publication version');
        const version = await query('SELECT title, description, category, content, sample_text, metadata FROM books_versions WHERE book_id=? AND version=?',
          id, body.version).first();
        if (!version) reject(404, 'Publication not found');
        book = { title: version.title, description: version.description, category: version.category, sample_text: version.sample_text,
          slug: row.slug, content: JSON.parse(version.content), metadata: JSON.parse(version.metadata) };
      }
      book = validated(bookWriteFields(book, row));
      result = await query('UPDATE books_catalog SET title=?, description=?, category=?, draft=?, sample_text=?, metadata=?, revision=revision+1, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?',
        book.title, book.description, book.category, JSON.stringify(book.content), book.sample_text ?? row.sample_text,
        book.metadata === undefined ? row.metadata : JSON.stringify(book.metadata), admin.uid, row.id, body.revision).run();
    } else if (action === 'commerce') {
      const { readingAccess, pricePaise, permissions, freeOffline = false } = body;
      if (!['free', 'restricted'].includes(readingAccess) || !Number.isInteger(pricePaise) ||
          pricePaise < 0 || pricePaise > 10000000 || (readingAccess === 'free' && pricePaise !== 0) ||
          ![1, 3, 5, 7].includes(permissions) || typeof freeOffline !== 'boolean' ||
          (readingAccess === 'restricted' && freeOffline)) reject(422, 'Invalid book access or purchase settings');
      if (readingAccess === 'restricted' && row.reading_access === 'free' && row.status === 'published') {
        const current = await currentVersion({ ...row, version: row.published_version }, 'v.content');
        if (hasExternalImages(current)) reject(422, 'Unpublish this book before restricting it and replace external images with uploaded media');
      }
      result = await query(`UPDATE books_catalog SET reading_access=?, sale_price_paise=?, purchase_permissions=?, free_offline=?,
        revision=revision+1, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?`,
        readingAccess, pricePaise, permissions, Number(freeOffline), admin.uid, id, body.revision).run();
    } else if (action === 'status') {
      const allowed = { draft: ['archived'], archived: [row.published_version ? 'unpublished' : 'draft'],
        published: ['unpublished', 'archived'], unpublished: ['archived'] };
      if (!allowed[row.status].includes(body.status)) reject(422, 'Unsupported status change');
      result = await query('UPDATE books_catalog SET status=?, revision=revision+1, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?',
        body.status, admin.uid, id, body.revision).run();
    } else {
      if (row.status === 'archived') reject(422, 'Restore the archived book before publishing');
      const { content, title, description, category, slug, metadata } = draftBook(row);
      validated({ title, description, category, slug, content, metadata }, true);
      if (row.reading_access === 'restricted' && hasExternalImages(content)) reject(422, 'Use uploaded media for images in restricted books');
      const reader = createReaderIndex(content);
      const manifestJson = JSON.stringify(reader.manifest);
      const searchJson = JSON.stringify(reader.search);
      const encoder = new TextEncoder();
      const contentBytes = encoder.encode(row.draft ?? '').byteLength;
      const manifestBytes = encoder.encode(manifestJson).byteLength;
      // Keep the combined books_versions row comfortably below Cloudflare D1's 2,000,000-byte row limit.
      const searchBudget = Math.max(0, Math.min(512 * 1024, 1800 * 1024 - contentBytes - manifestBytes));
      const searchIndex = encoder.encode(searchJson).byteLength <= searchBudget ? searchJson : null;
      const version = (row.published_version ?? 0) + 1;
      const { settings } = await loadModuleSettings(query);
      const statements = [
        query(`INSERT INTO books_versions (book_id, version, title, description, category, content, published_by, sample_text, reader_manifest, search_index, metadata, public_preview)
          SELECT id, ?, title, description, category, draft, ?, sample_text, ?, ?, metadata, ? FROM books_catalog WHERE id=? AND revision=?`,
          version, admin.uid, manifestJson, searchIndex, Number(content.settings?.publicPreview !== false), id, body.revision),
        query("UPDATE books_catalog SET status='published', published_version=?, revision=revision+1, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?",
          version, admin.uid, id, body.revision),
      ];
      // Version retention prunes history older than the configured window. The
      // configured value is the number of published snapshots to keep, so the
      // oldest retained version is `version - retention + 1`. The published
      // version is never eligible, and dependent rows are removed first so the
      // version foreign keys stay satisfied.
      const floor = version - settings.versionRetention + 1;
      if (settings.versionRetention > 0 && floor > 1) {
        statements.push(
          query('DELETE FROM books_pdf_jobs WHERE book_id=? AND version<?', id, floor),
          query('DELETE FROM books_collection_refs WHERE book_id=? AND version<?', id, floor),
          query('DELETE FROM books_versions WHERE book_id=? AND version<?', id, floor),
        );
      }
      const [insert] = await db.batch(statements);
      result = insert;
    }
    if (!result.meta.changes) reject(409, 'This draft changed. Reload before trying again');
    return reply({ revision: body.revision + 1 });
  } catch (error) {
    if (error.booksStatus) return reply({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.booksStatus);
    if (/books_(media_refs|template_media|cover_refs)\.asset_id/.test(error.message)) return reply({ error: 'Content references a missing or retired asset' }, 422);
    console.error('BooksEngineX request failed', action, error.name);
    return reply({ error: 'Book operation failed' }, 500);
  }
}
