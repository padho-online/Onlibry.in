import {
  BULK_OPERATIONS,
  applyTagOperation,
  buildCanonicalTaxonomyMap,
  computeFieldDiff,
  escapeFormulaCell,
  isBlankCell,
  isClearToken,
  normalizeTaxonomyValue,
  parseBooleanCell,
  parseNonNegativeNumber,
  parseTagList,
  sanitizeCellText,
  sanitizeSafeUrl,
  taxonomyKey,
} from '../lib/bulk-sync-core.js';
import { bookTypes, newId, validateBook } from './content.mjs';
import { createReaderIndex } from './reader-index.mjs';
import { loadModuleSettings } from './settings.mjs';
import { bookDeletion } from './admin-delete.mjs';

export const BOOK_TAXONOMY_FIELDS = [
  'category',
  'subcategory',
  'tags',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'semester',
  'language',
  'difficulty',
];

export const BOOK_METADATA_COLUMNS = [
  'id',
  'slug',
  'title',
  'subtitle',
  'description',
  'shortDescription',
  'author',
  'publisher',
  'edition',
  'isbn',
  'bookType',
  'category',
  'subcategory',
  'tags',
  'keywords',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'semester',
  'year',
  'language',
  'difficulty',
  'price',
  'discountPrice',
  'readingAccess',
  'visibility',
  'status',
  'featured',
  'coverAssetId',
  'seoTitle',
  'seoDescription',
  'seoKeywords',
  'unitCount',
  'topicCount',
  'questionCount',
  'contentBytes',
  'revision',
  'publishedVersion',
  'createdAt',
  'updatedAt',
];

const TAXONOMY_TEXT_FIELDS = [
  'subcategory',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'semester',
  'language',
  'difficulty',
];

const CLEARABLE_BOOK_FIELDS = new Set([
  'subtitle',
  'description',
  'shortDescription',
  'author',
  'publisher',
  'edition',
  'isbn',
  'category',
  'subcategory',
  'tags',
  'keywords',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'semester',
  'year',
  'language',
  'difficulty',
  'discountPrice',
  'coverAssetId',
  'seoTitle',
  'seoDescription',
  'seoKeywords',
]);

const hasExternalImages = content => (content?.units || []).some(unit => (unit.topics || []).some(topic => (topic.blocks || []).some(block =>
  block.type === 'image' || block.answerBlocks?.some(part => part.type === 'image') ||
  block.promptBlocks?.some(part => part.type === 'image'))));

function formatBookCatalogRow(row) {
  const meta = row.metadata ? JSON.parse(row.metadata) : {};
  const content = row.draft ? JSON.parse(row.draft) : { units: [] };
  const units = Array.isArray(content.units) ? content.units : [];
  const topicCount = units.reduce((sum, u) => sum + (Array.isArray(u.topics) ? u.topics.length : 0), 0);
  const questionCount = units.reduce((sum, u) => sum + (u.topics || []).reduce((tSum, t) =>
    tSum + (t.blocks || []).filter(b => b.type === 'question' || b.type === 'mcq').length, 0), 0);
  const contentBytes = new TextEncoder().encode(row.draft || '').byteLength;
  const effectivePaise = row.reading_access === 'free'
    ? (Number(meta.lastPricePaise) || 0)
    : Number(row.sale_price_paise || 0);

  return {
    id: row.id,
    slug: row.slug,
    title: row.title || '',
    subtitle: meta.subtitle || '',
    description: row.description || '',
    shortDescription: meta.shortDescription || '',
    author: meta.author || '',
    publisher: meta.publisher || '',
    edition: meta.edition || '',
    isbn: meta.isbn || '',
    bookType: content.bookType || 'textbook',
    category: row.category || '',
    subcategory: meta.subcategory || '',
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    keywords: Array.isArray(meta.keywords) ? meta.keywords : [],
    subject: meta.subject || '',
    university: meta.university || '',
    course: meta.course || '',
    examination: meta.examination || '',
    academicYear: meta.academicYear || '',
    semester: meta.semester || '',
    year: meta.year ?? '',
    language: meta.language || '',
    difficulty: meta.difficulty || '',
    price: effectivePaise ? Number((effectivePaise / 100).toFixed(2)) : 0,
    discountPrice: meta.discountPrice ?? '',
    readingAccess: row.reading_access || 'free',
    visibility: meta.visibility === 'hidden' ? 'hidden' : 'visible',
    status: row.status || 'draft',
    featured: Boolean(meta.featured),
    coverAssetId: meta.coverAssetId || '',
    seoTitle: meta.seoTitle || '',
    seoDescription: meta.seoDescription || '',
    seoKeywords: Array.isArray(meta.seoKeywords) ? meta.seoKeywords : [],
    unitCount: units.length,
    topicCount,
    questionCount,
    contentBytes,
    revision: Number(row.revision || 1),
    publishedVersion: row.published_version ?? null,
    createdAt: row.created_at || row.updated_at || '',
    updatedAt: row.updated_at || '',
  };
}

export async function getBookBulkSettings(query) {
  const row = await query('SELECT * FROM book_bulk_settings WHERE id = 1').first();
  if (!row) {
    return {
      spreadsheetId: '',
      appsScriptUrl: '',
      gasSecretConfigured: false,
      batchSize: 10,
      autoImport: false,
      autoPublish: false,
      updatedAt: 0,
      updatedBy: '',
    };
  }
  return {
    spreadsheetId: row.spreadsheet_id || '',
    appsScriptUrl: row.apps_script_url || '',
    gasSecretConfigured: Boolean(row.gas_secret),
    batchSize: Number(row.batch_size) || 10,
    autoImport: row.auto_import === 1,
    autoPublish: row.auto_publish === 1,
    updatedAt: Number(row.updated_at || 0),
    updatedBy: row.updated_by || '',
  };
}

export async function saveBookBulkSettings(query, body = {}, actor = 'admin') {
  const spreadsheetId = sanitizeCellText(body.spreadsheetId ?? '', 200);
  const appsScriptUrlRaw = sanitizeCellText(body.appsScriptUrl ?? '', 500);
  let appsScriptUrl = '';
  if (appsScriptUrlRaw) {
    const safe = sanitizeSafeUrl(appsScriptUrlRaw, { allowRelative: false });
    if (!safe) throw Object.assign(new Error('Invalid Google Apps Script URL'), { booksStatus: 400 });
    appsScriptUrl = safe;
  }
  const batchSize = Math.max(1, Math.min(50, Math.round(Number(body.batchSize) || 10)));
  const autoImport = body.autoImport === true ? 1 : 0;
  const autoPublish = body.autoPublish === true ? 1 : 0;
  const existing = await query('SELECT gas_secret FROM book_bulk_settings WHERE id = 1').first();
  const gasSecret = typeof body.gasSecret === 'string' && body.gasSecret.trim()
    ? body.gasSecret.trim().slice(0, 256)
    : (existing?.gas_secret || '');
  const now = Date.now();
  await query(
    `INSERT INTO book_bulk_settings (id, spreadsheet_id, apps_script_url, gas_secret, batch_size, auto_import, auto_publish, updated_by, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       spreadsheet_id = excluded.spreadsheet_id,
       apps_script_url = excluded.apps_script_url,
       gas_secret = excluded.gas_secret,
       batch_size = excluded.batch_size,
       auto_import = excluded.auto_import,
       auto_publish = excluded.auto_publish,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
    spreadsheetId,
    appsScriptUrl,
    gasSecret,
    batchSize,
    autoImport,
    autoPublish,
    actor,
    now
  ).run();
  return getBookBulkSettings(query);
}

export async function listBookTaxonomy(query) {
  const { results } = await query('SELECT field, canonical_value, aliases_json, updated_at FROM book_taxonomy ORDER BY field, canonical_value COLLATE NOCASE').all();
  const grouped = Object.fromEntries(BOOK_TAXONOMY_FIELDS.map(f => [f, []]));
  for (const row of results || []) {
    if (!grouped[row.field]) grouped[row.field] = [];
    grouped[row.field].push({
      value: row.canonical_value,
      aliases: JSON.parse(row.aliases_json || '[]'),
      updatedAt: row.updated_at,
    });
  }
  return grouped;
}

export async function upsertBookTaxonomy(query, { field, value, aliases = [] }) {
  if (!BOOK_TAXONOMY_FIELDS.includes(field)) {
    throw Object.assign(new Error('Unsupported taxonomy field: ' + field), { booksStatus: 400 });
  }
  const canonicalValue = sanitizeCellText(value, 160).replace(/\s+/g, ' ').trim();
  const canonicalKey = taxonomyKey(canonicalValue);
  if (!canonicalValue || !canonicalKey) {
    throw Object.assign(new Error('Taxonomy value is required'), { booksStatus: 400 });
  }
  const cleanAliases = [...new Set((Array.isArray(aliases) ? aliases : []).map(a => sanitizeCellText(a, 160)).filter(Boolean))];
  await query(
    `INSERT INTO book_taxonomy (field, canonical_key, canonical_value, aliases_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(field, canonical_key) DO UPDATE SET
       canonical_value = excluded.canonical_value,
       aliases_json = excluded.aliases_json,
       updated_at = excluded.updated_at`,
    field,
    canonicalKey,
    canonicalValue,
    JSON.stringify(cleanAliases),
    Date.now()
  ).run();
  return listBookTaxonomy(query);
}

export async function deleteBookTaxonomy(query, { field, value }) {
  const key = taxonomyKey(value);
  if (!key) throw Object.assign(new Error('Taxonomy value is required'), { booksStatus: 400 });
  await query('DELETE FROM book_taxonomy WHERE field = ? AND canonical_key = ?', field, key).run();
  return listBookTaxonomy(query);
}

async function loadCanonicalMaps(query) {
  const grouped = await listBookTaxonomy(query);
  const maps = {};
  for (const field of BOOK_TAXONOMY_FIELDS) {
    maps[field] = buildCanonicalTaxonomyMap(grouped[field] || []);
  }
  return maps;
}

export async function exportBookCatalog(query) {
  const { results } = await query('SELECT * FROM books_catalog ORDER BY updated_at DESC, id DESC').all();
  const items = (results || []).map(formatBookCatalogRow);
  const taxonomy = await listBookTaxonomy(query);
  return {
    items,
    columns: BOOK_METADATA_COLUMNS,
    taxonomy,
    summary: {
      total: items.length,
      published: items.filter(i => i.status === 'published').length,
      draft: items.filter(i => i.status === 'draft' || i.status === 'unpublished').length,
      archived: items.filter(i => i.status === 'archived').length,
      free: items.filter(i => i.readingAccess === 'free').length,
      premium: items.filter(i => i.readingAccess === 'restricted').length,
      hidden: items.filter(i => i.visibility === 'hidden').length,
    },
  };
}

export function buildSafeBookExportRows(items) {
  return items.map(item => {
    const out = {};
    for (const col of BOOK_METADATA_COLUMNS) {
      const val = item[col];
      out[col] = Array.isArray(val) ? escapeFormulaCell(val.join(', ')) : escapeFormulaCell(val);
    }
    return out;
  });
}

function validateAndComputeNextBook(row, incomingRow, canonicalMaps) {
  const operation = String(incomingRow.operation || 'UPDATE').trim().toUpperCase();
  if (!BULK_OPERATIONS.includes(operation)) {
    return { valid: false, error: `Unsupported operation "${operation}"` };
  }
  if (!row) {
    return { valid: false, error: 'Book not found in database (new books cannot be created via metadata sync)' };
  }

  const expectedRevision = incomingRow.revision !== undefined && incomingRow.revision !== '' ? Number(incomingRow.revision) : null;
  if (!incomingRow.forceOverwrite && expectedRevision !== null && Number.isFinite(expectedRevision) && expectedRevision !== Number(row.revision)) {
    return {
      valid: false,
      code: 'STALE_CONFLICT',
      error: `Stale revision conflict: spreadsheet has rev ${expectedRevision}, database is rev ${row.revision}`,
    };
  }

  const currentFormatted = formatBookCatalogRow(row);
  if (operation === 'DELETE') {
    if (row.status === 'published') {
      return { valid: false, error: 'Unpublish the book before permanent deletion' };
    }
    if (incomingRow.confirmation !== row.slug && !incomingRow.confirmDelete) {
      return { valid: false, error: 'Explicit confirmation (book slug) is required for permanent deletion' };
    }
    return {
      valid: true,
      operation,
      changes: [{ field: 'status', before: row.status, after: 'DELETED' }],
      currentFormatted,
    };
  }

  const nextMeta = JSON.parse(row.metadata || '{}');
  const nextContent = JSON.parse(row.draft || '{"schemaVersion":1,"bookType":"textbook","units":[]}');
  let nextTitle = row.title;
  let nextDescription = row.description;
  let nextCategory = row.category;
  let nextStatus = row.status;
  let nextAccess = row.reading_access;
  let nextSalePricePaise = Number(row.sale_price_paise || 0);

  if (operation === 'CLEAR_FIELD') {
    const field = sanitizeCellText(incomingRow.clearField || incomingRow.field || '', 64);
    if (!CLEARABLE_BOOK_FIELDS.has(field)) {
      return { valid: false, error: `Field "${field}" cannot be cleared or is not supported` };
    }
    if (field === 'description') nextDescription = '';
    else if (field === 'category') nextCategory = '';
    else if (field === 'tags' || field === 'keywords' || field === 'seoKeywords') nextMeta[field] = [];
    else delete nextMeta[field];
  }

  if (operation === 'PUBLISH') {
    if (nextStatus === 'archived') return { valid: false, error: 'Restore the archived book before publishing' };
    nextStatus = 'published';
  } else if (operation === 'UNPUBLISH') {
    if (nextStatus === 'published') nextStatus = 'unpublished';
  } else if (operation === 'ARCHIVE') {
    if (nextStatus === 'published') return { valid: false, error: 'Unpublish the book before archiving' };
    nextStatus = 'archived';
  } else if (operation === 'RESTORE') {
    if (nextStatus !== 'archived') return { valid: false, error: 'Book is not archived' };
    nextStatus = row.published_version ? 'unpublished' : 'draft';
  } else if (operation === 'SHOW') {
    nextMeta.visibility = 'visible';
  } else if (operation === 'HIDE') {
    nextMeta.visibility = 'hidden';
  } else if (operation === 'MAKE_FREE') {
    if (nextSalePricePaise > 0) nextMeta.lastPricePaise = nextSalePricePaise;
    nextAccess = 'free';
    nextSalePricePaise = 0;
  } else if (operation === 'MAKE_PREMIUM') {
    nextAccess = 'restricted';
    if (nextSalePricePaise === 0 && Number(nextMeta.lastPricePaise) > 0) {
      nextSalePricePaise = Number(nextMeta.lastPricePaise);
    }
  }

  try {
    if (!isBlankCell(incomingRow.title)) {
      const t = sanitizeCellText(incomingRow.title, 180);
      if (!t) throw new Error('Title cannot be empty');
      nextTitle = t;
    }
    if (!isBlankCell(incomingRow.description)) {
      nextDescription = isClearToken(incomingRow.description) ? '' : sanitizeCellText(incomingRow.description, 3000);
    }
    if (!isBlankCell(incomingRow.category)) {
      nextCategory = isClearToken(incomingRow.category) ? '' : normalizeTaxonomyValue(incomingRow.category, canonicalMaps.category);
    }
    if (!isBlankCell(incomingRow.bookType)) {
      const bt = sanitizeCellText(incomingRow.bookType, 40).toLowerCase();
      if (!bookTypes.includes(bt)) throw new Error(`Unsupported bookType "${bt}"`);
      nextContent.bookType = bt;
    }

    for (const tf of TAXONOMY_TEXT_FIELDS) {
      const raw = incomingRow[tf];
      if (isBlankCell(raw)) continue;
      if (isClearToken(raw)) delete nextMeta[tf];
      else nextMeta[tf] = normalizeTaxonomyValue(raw, canonicalMaps[tf]);
    }

    for (const [plainField, limit] of [
      ['subtitle', 180], ['shortDescription', 400], ['author', 180], ['publisher', 160],
      ['edition', 100], ['isbn', 32], ['seoTitle', 180], ['seoDescription', 400],
    ]) {
      const raw = incomingRow[plainField];
      if (isBlankCell(raw)) continue;
      if (isClearToken(raw)) delete nextMeta[plainField];
      else nextMeta[plainField] = sanitizeCellText(raw, limit);
    }

    if (!isBlankCell(incomingRow.year)) {
      if (isClearToken(incomingRow.year)) delete nextMeta.year;
      else {
        const yr = Number(incomingRow.year);
        if (!Number.isInteger(yr) || yr < 1000 || yr > 9999) throw new Error('year must be a 4-digit year');
        nextMeta.year = yr;
      }
    }

    if (!isBlankCell(incomingRow.readingAccess)) {
      const acc = sanitizeCellText(incomingRow.readingAccess, 20).toLowerCase();
      if (!['free', 'restricted', 'premium', 'paid'].includes(acc)) throw new Error('readingAccess must be free or restricted');
      const targetAccess = acc === 'free' ? 'free' : 'restricted';
      if (targetAccess === 'free' && nextAccess === 'restricted') {
        if (nextSalePricePaise > 0) nextMeta.lastPricePaise = nextSalePricePaise;
        nextSalePricePaise = 0;
      } else if (targetAccess === 'restricted' && nextAccess === 'free') {
        if (nextSalePricePaise === 0 && Number(nextMeta.lastPricePaise) > 0) {
          nextSalePricePaise = Number(nextMeta.lastPricePaise);
        }
      }
      nextAccess = targetAccess;
    }

    if (!isBlankCell(incomingRow.price)) {
      const priceRupees = parseNonNegativeNumber(incomingRow.price);
      if (priceRupees === null || priceRupees > 100000) throw new Error('price must be between 0 and 100000');
      const paise = Math.round(priceRupees * 100);
      nextMeta.lastPricePaise = paise;
      nextSalePricePaise = nextAccess === 'free' ? 0 : paise;
    }

    if (!isBlankCell(incomingRow.discountPrice)) {
      if (isClearToken(incomingRow.discountPrice)) delete nextMeta.discountPrice;
      else {
        const dp = parseNonNegativeNumber(incomingRow.discountPrice);
        if (dp === null || dp > 100000) throw new Error('discountPrice must be between 0 and 100000');
        nextMeta.discountPrice = dp;
      }
    }

    if (!isBlankCell(incomingRow.visibility)) {
      const vis = sanitizeCellText(incomingRow.visibility, 20).toLowerCase();
      if (!['visible', 'public', 'show', 'hidden', 'hide'].includes(vis)) throw new Error('visibility must be visible or hidden');
      nextMeta.visibility = ['hidden', 'hide'].includes(vis) ? 'hidden' : 'visible';
    }

    if (!isBlankCell(incomingRow.featured)) {
      const f = parseBooleanCell(incomingRow.featured);
      if (f === null) throw new Error('featured must be true/false');
      nextMeta.featured = f;
    }

    if (!isBlankCell(incomingRow.coverAssetId)) {
      if (isClearToken(incomingRow.coverAssetId)) delete nextMeta.coverAssetId;
      else {
        const asset = sanitizeCellText(incomingRow.coverAssetId, 64);
        if (!/^[a-f0-9]{64}$/.test(asset)) throw new Error('coverAssetId must be a 64-character hex media asset ID');
        nextMeta.coverAssetId = asset;
      }
    }

    if (!isBlankCell(incomingRow.tags)) {
      if (isClearToken(incomingRow.tags)) nextMeta.tags = [];
      else if (operation === 'ADD_TAGS' || operation === 'REMOVE_TAGS' || operation === 'REPLACE_TAGS') {
        nextMeta.tags = applyTagOperation(nextMeta.tags || [], incomingRow.tags, operation, canonicalMaps.tags);
      } else {
        nextMeta.tags = parseTagList(incomingRow.tags, canonicalMaps.tags);
      }
    }

    if (!isBlankCell(incomingRow.keywords)) {
      nextMeta.keywords = isClearToken(incomingRow.keywords) ? [] : parseTagList(incomingRow.keywords, null, 20);
    }
    if (!isBlankCell(incomingRow.seoKeywords)) {
      nextMeta.seoKeywords = isClearToken(incomingRow.seoKeywords) ? [] : parseTagList(incomingRow.seoKeywords, null, 25);
    }

    if (!isBlankCell(incomingRow.status) && operation === 'UPDATE') {
      const st = sanitizeCellText(incomingRow.status, 20).toLowerCase();
      if (!['draft', 'published', 'unpublished', 'archived'].includes(st)) {
        throw new Error('status must be draft, published, unpublished, or archived');
      }
      if (st === 'archived' && row.status === 'published') {
        throw new Error('Unpublish the book before archiving');
      }
      nextStatus = st;
    }

    // Validate using authoritative BooksEngineX validator!
    validateBook(
      {
        title: nextTitle,
        slug: row.slug,
        description: nextDescription,
        category: nextCategory,
        sample_text: row.sample_text || '',
        content: nextContent,
        metadata: nextMeta,
      },
      { publishing: nextStatus === 'published' }
    );

    if (nextStatus === 'published' && nextAccess === 'restricted' && hasExternalImages(nextContent)) {
      throw new Error('Use uploaded media for images in restricted published books');
    }
  } catch (err) {
    return { valid: false, error: err.message, currentFormatted };
  }

  const nextRowMock = {
    ...row,
    title: nextTitle,
    description: nextDescription,
    category: nextCategory,
    status: nextStatus,
    reading_access: nextAccess,
    sale_price_paise: nextSalePricePaise,
    draft: JSON.stringify(nextContent),
    metadata: JSON.stringify(nextMeta),
  };
  const nextFormatted = formatBookCatalogRow(nextRowMock);
  const changes = computeFieldDiff(currentFormatted, nextFormatted, [
    'title', 'subtitle', 'description', 'shortDescription', 'author', 'publisher', 'edition', 'isbn',
    'bookType', 'category', 'subcategory', 'tags', 'keywords', 'subject', 'university', 'course',
    'examination', 'academicYear', 'semester', 'year', 'language', 'difficulty', 'price', 'discountPrice',
    'readingAccess', 'visibility', 'status', 'featured', 'coverAssetId', 'seoTitle', 'seoDescription', 'seoKeywords',
  ]);

  return {
    valid: true,
    operation,
    changes,
    currentFormatted,
    nextFormatted,
    nextTitle,
    nextDescription,
    nextCategory,
    nextStatus,
    nextAccess,
    nextSalePricePaise,
    nextContent,
    nextMeta,
  };
}

export async function previewBookBulkChanges(query, rows = []) {
  const canonicalMaps = await loadCanonicalMaps(query);
  const previews = [];
  for (let i = 0; i < rows.length; i++) {
    const incoming = rows[i] || {};
    const id = sanitizeCellText(incoming.id || incoming.bookId || '', 80);
    if (!id) {
      previews.push({ rowIndex: i, id: '', valid: false, error: 'Missing book id', changes: [] });
      continue;
    }
    const row = await query('SELECT * FROM books_catalog WHERE id = ?', id).first();
    const evaluation = validateAndComputeNextBook(row, incoming, canonicalMaps);
    previews.push({
      rowIndex: i,
      id,
      title: row?.title || incoming.title || id,
      currentRevision: row?.revision ?? null,
      ...evaluation,
    });
  }
  return {
    total: previews.length,
    validCount: previews.filter(p => p.valid).length,
    invalidCount: previews.filter(p => !p.valid).length,
    conflictCount: previews.filter(p => p.code === 'STALE_CONFLICT').length,
    previews,
  };
}

export async function applyBookBulkBatch(db, query, { rows = [], idempotencyKey = '', jobId = '', actor = 'admin', batchSize = 10 }) {
  if (!Array.isArray(rows) || !rows.length) {
    throw Object.assign(new Error('No rows provided to apply'), { booksStatus: 400 });
  }
  const now = Date.now();
  if (idempotencyKey) {
    const existing = await query('SELECT * FROM book_bulk_jobs WHERE idempotency_key = ?', idempotencyKey).first();
    if (existing && existing.status !== 'running') {
      return {
        jobId: existing.id,
        idempotentReplay: true,
        status: existing.status,
        summary: JSON.parse(existing.summary_json || '{}'),
      };
    }
  }

  const activeJob = await query(
    "SELECT id, updated_at FROM book_bulk_jobs WHERE status = 'running' AND id <> ? AND updated_at > ? LIMIT 1",
    jobId || '',
    now - 120_000
  ).first();
  if (activeJob) {
    throw Object.assign(new Error(`Another BookBulkX sync job (${activeJob.id}) is currently running`), { booksStatus: 409 });
  }

  const activeId = jobId || newId();
  const existingJob = await query('SELECT * FROM book_bulk_jobs WHERE id = ?', activeId).first();
  let cursor = existingJob ? Number(existingJob.cursor || 0) : 0;
  let succeeded = existingJob ? Number(existingJob.succeeded_rows || 0) : 0;
  let failed = existingJob ? Number(existingJob.failed_rows || 0) : 0;
  const results = existingJob ? (JSON.parse(existingJob.summary_json || '{}').results || []) : [];

  if (!existingJob) {
    await query(
      `INSERT INTO book_bulk_jobs (id, idempotency_key, status, operation_type, total_rows, processed_rows, succeeded_rows, failed_rows, cursor, payload_json, summary_json, created_by, created_at, updated_at)
       VALUES (?, ?, 'running', 'bulk_sync', ?, 0, 0, 0, 0, ?, '{}', ?, ?, ?)`,
      activeId, idempotencyKey || null, rows.length, JSON.stringify({ batchSize }), actor, now, now
    ).run();
  }

  const canonicalMaps = await loadCanonicalMaps(query);
  const safeBatchSize = Math.max(1, Math.min(50, Number(batchSize) || 10));
  const sliceEnd = Math.min(rows.length, cursor + safeBatchSize);

  for (let i = cursor; i < sliceEnd; i++) {
    const incoming = rows[i] || {};
    const id = sanitizeCellText(incoming.id || incoming.bookId || '', 80);
    const row = id ? await query('SELECT * FROM books_catalog WHERE id = ?', id).first() : null;
    const evaluation = validateAndComputeNextBook(row, incoming, canonicalMaps);

    if (!evaluation.valid) {
      failed++;
      await query(
        `INSERT INTO book_bulk_logs (id, job_id, book_id, operation, status, before_json, after_json, error_message, actor, created_at)
         VALUES (?, ?, ?, ?, 'failed', ?, NULL, ?, ?, ?)`,
        newId(), activeId, id || `row:${i + 1}`, String(incoming.operation || 'UPDATE'),
        row ? JSON.stringify(formatBookCatalogRow(row)) : null, evaluation.error, actor, Date.now()
      ).run();
      results.push({ rowIndex: i, id, status: 'failed', error: evaluation.error, code: evaluation.code || null });
      continue;
    }

    await query(
      `INSERT INTO book_bulk_backups (id, job_id, book_id, revision, snapshot_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      newId(), activeId, row.id, row.revision,
      JSON.stringify({
        title: row.title,
        description: row.description,
        category: row.category,
        status: row.status,
        reading_access: row.reading_access,
        sale_price_paise: row.sale_price_paise,
        published_version: row.published_version,
        metadata: row.metadata,
        bookType: JSON.parse(row.draft || '{}').bookType || 'textbook',
      }),
      actor, Date.now()
    ).run();

    try {
      if (evaluation.operation === 'DELETE') {
        await bookDeletion({
          action: 'delete',
          book: { ...row, content: JSON.parse(row.draft || '{"units":[]}') },
          body: { confirmation: row.slug },
          query,
          db,
          reply: (d) => d,
          reject: (status, message) => { throw Object.assign(new Error(message), { booksStatus: status }); },
        });
        succeeded++;
        await query(
          `INSERT INTO book_bulk_logs (id, job_id, book_id, operation, status, before_json, after_json, error_message, actor, created_at)
           VALUES (?, ?, ?, 'DELETE', 'success', ?, NULL, NULL, ?, ?)`,
          newId(), activeId, row.id, JSON.stringify(evaluation.currentFormatted), actor, Date.now()
        ).run();
        results.push({ rowIndex: i, id: row.id, status: 'success', operation: 'DELETE', deleted: true });
      } else if (evaluation.changes.length === 0) {
        succeeded++;
        await query(
          `INSERT INTO book_bulk_logs (id, job_id, book_id, operation, status, before_json, after_json, error_message, actor, created_at)
           VALUES (?, ?, ?, ?, 'skipped', ?, ?, NULL, ?, ?)`,
          newId(), activeId, row.id, evaluation.operation,
          JSON.stringify(evaluation.currentFormatted), JSON.stringify(evaluation.currentFormatted), actor, Date.now()
        ).run();
        results.push({ rowIndex: i, id: row.id, status: 'skipped', operation: evaluation.operation, revision: row.revision });
      } else {
        const updateRes = await query(
          `UPDATE books_catalog
           SET title = ?, description = ?, category = ?, status = ?, reading_access = ?, sale_price_paise = ?,
               draft = ?, metadata = ?, revision = revision + 1, updated_by = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND revision = ?`,
          evaluation.nextTitle,
          evaluation.nextDescription,
          evaluation.nextCategory,
          evaluation.nextStatus === 'published' ? row.status : evaluation.nextStatus,
          evaluation.nextAccess,
          evaluation.nextSalePricePaise,
          JSON.stringify(evaluation.nextContent),
          JSON.stringify(evaluation.nextMeta),
          actor,
          row.id,
          row.revision
        ).run();
        if (!updateRes.meta.changes) {
          throw new Error('Book revision changed concurrently; retry row');
        }

        if (evaluation.nextStatus === 'published') {
          const newRev = row.revision + 1;
          const reader = createReaderIndex(evaluation.nextContent);
          const manifestJson = JSON.stringify(reader.manifest);
          const searchJson = JSON.stringify(reader.search);
          const encoder = new TextEncoder();
          const contentBytes = encoder.encode(JSON.stringify(evaluation.nextContent)).byteLength;
          const manifestBytes = encoder.encode(manifestJson).byteLength;
          const searchBudget = Math.max(0, Math.min(512 * 1024, 1800 * 1024 - contentBytes - manifestBytes));
          const searchIndex = encoder.encode(searchJson).byteLength <= searchBudget ? searchJson : null;
          const nextVersion = (row.published_version ?? 0) + 1;
          const { settings } = await loadModuleSettings(query);
          const stmts = [
            query(
              `INSERT INTO books_versions (book_id, version, title, description, category, content, published_by, sample_text, reader_manifest, search_index, metadata, public_preview)
               SELECT id, ?, title, description, category, draft, ?, sample_text, ?, ?, metadata, ? FROM books_catalog WHERE id = ? AND revision = ?`,
              nextVersion, actor, manifestJson, searchIndex, Number(evaluation.nextContent.settings?.publicPreview !== false), row.id, newRev
            ),
            query(
              "UPDATE books_catalog SET status = 'published', published_version = ?, revision = revision + 1, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND revision = ?",
              nextVersion, actor, row.id, newRev
            ),
          ];
          const floor = nextVersion - settings.versionRetention + 1;
          if (settings.versionRetention > 0 && floor > 1) {
            stmts.push(
              query('DELETE FROM books_pdf_jobs WHERE book_id = ? AND version < ?', row.id, floor),
              query('DELETE FROM books_collection_refs WHERE book_id = ? AND version < ?', row.id, floor),
              query('DELETE FROM books_versions WHERE book_id = ? AND version < ?', row.id, floor)
            );
          }
          await db.batch(stmts);
        }

        succeeded++;
        await query(
          `INSERT INTO book_bulk_logs (id, job_id, book_id, operation, status, before_json, after_json, error_message, actor, created_at)
           VALUES (?, ?, ?, ?, 'success', ?, ?, NULL, ?, ?)`,
          newId(), activeId, row.id, evaluation.operation,
          JSON.stringify(evaluation.currentFormatted), JSON.stringify(evaluation.nextFormatted), actor, Date.now()
        ).run();
        results.push({ rowIndex: i, id: row.id, status: 'success', operation: evaluation.operation });
      }
    } catch (err) {
      failed++;
      await query(
        `INSERT INTO book_bulk_logs (id, job_id, book_id, operation, status, before_json, after_json, error_message, actor, created_at)
         VALUES (?, ?, ?, ?, 'failed', ?, NULL, ?, ?, ?)`,
        newId(), activeId, row.id, evaluation.operation,
        JSON.stringify(evaluation.currentFormatted), err.message, actor, Date.now()
      ).run();
      results.push({ rowIndex: i, id: row.id, status: 'failed', error: err.message });
    }
  }

  const nextCursor = sliceEnd;
  const done = nextCursor >= rows.length;
  const finalStatus = done ? (failed === 0 ? 'completed' : succeeded === 0 ? 'failed' : 'partial') : 'running';
  const summary = { results, total: rows.length, processed: nextCursor, succeeded, failed };

  await query(
    `UPDATE book_bulk_jobs SET status = ?, processed_rows = ?, succeeded_rows = ?, failed_rows = ?, cursor = ?, summary_json = ?, updated_at = ? WHERE id = ?`,
    finalStatus, nextCursor, succeeded, failed, nextCursor, JSON.stringify(summary), Date.now(), activeId
  ).run();

  return {
    jobId: activeId,
    status: finalStatus,
    done,
    cursor: nextCursor,
    total: rows.length,
    succeeded,
    failed,
    results,
  };
}

export async function rollbackBookBackup(query, { backupId, actor = 'admin' }) {
  const backup = await query('SELECT * FROM book_bulk_backups WHERE id = ?', backupId).first();
  if (!backup) throw Object.assign(new Error('Backup snapshot not found'), { booksStatus: 404 });
  const snap = JSON.parse(backup.snapshot_json);
  const current = await query('SELECT * FROM books_catalog WHERE id = ?', backup.book_id).first();
  if (!current) throw Object.assign(new Error('Book no longer exists; deleted books cannot be restored from metadata backup'), { booksStatus: 409 });

  const content = JSON.parse(current.draft || '{}');
  if (snap.bookType) content.bookType = snap.bookType;

  await query(
    `UPDATE books_catalog
     SET title = ?, description = ?, category = ?, status = ?, reading_access = ?, sale_price_paise = ?,
         published_version = ?, draft = ?, metadata = ?, revision = revision + 1, updated_by = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    snap.title, snap.description, snap.category, snap.status, snap.reading_access, snap.sale_price_paise,
    snap.published_version, JSON.stringify(content), snap.metadata, actor, backup.book_id
  ).run();

  await query(
    `INSERT INTO book_bulk_logs (id, job_id, book_id, operation, status, before_json, after_json, error_message, actor, created_at)
     VALUES (?, ?, ?, 'ROLLBACK', 'rolled_back', ?, ?, NULL, ?, ?)`,
    newId(), backup.job_id, backup.book_id, JSON.stringify(formatBookCatalogRow(current)), JSON.stringify(snap), actor, Date.now()
  ).run();

  return { rolledBack: true, id: backup.book_id };
}

export async function getBookBulkHistory(query, limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const [jobs, logs, backups] = await Promise.all([
    query('SELECT id, status, operation_type, total_rows, processed_rows, succeeded_rows, failed_rows, cursor, created_by, created_at, updated_at FROM book_bulk_jobs ORDER BY created_at DESC LIMIT ?', safeLimit).all(),
    query('SELECT id, job_id, book_id, operation, status, error_message, actor, created_at FROM book_bulk_logs ORDER BY created_at DESC LIMIT ?', safeLimit).all(),
    query('SELECT id, job_id, book_id, revision, created_by, created_at FROM book_bulk_backups ORDER BY created_at DESC LIMIT ?', safeLimit).all(),
  ]);
  return { jobs: jobs.results || [], logs: logs.results || [], backups: backups.results || [] };
}
