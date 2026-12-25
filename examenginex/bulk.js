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
import { paperMarking } from './scoring.js';
import { validateExamDraft } from './trusted-import.js';
import { isRetiredExam } from './retired-papers.js';

export const EXAM_TAXONOMY_FIELDS = [
  'category',
  'subCategory',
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

export const EXAM_METADATA_COLUMNS = [
  'paperId',
  'identityKind',
  'slug',
  'title',
  'description',
  'kind',
  'category',
  'subCategory',
  'tags',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'examYear',
  'semester',
  'language',
  'difficulty',
  'durationMinutes',
  'positiveMark',
  'negativeMark',
  'price',
  'discountPrice',
  'free',
  'visibility',
  'status',
  'featured',
  'thumbnail',
  'seoTitle',
  'seoDescription',
  'seoKeywords',
  'passingPercent',
  'instructions',
  'questionCount',
  'sectionCount',
  'totalMarks',
  'versionId',
  'createdAt',
  'updatedAt',
];

const TAXONOMY_TEXT_FIELDS = [
  'category',
  'subCategory',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'semester',
  'language',
  'difficulty',
];

const CLEARABLE_METADATA_FIELDS = new Set([
  'description',
  'category',
  'subCategory',
  'tags',
  'subject',
  'university',
  'course',
  'examination',
  'academicYear',
  'examYear',
  'semester',
  'language',
  'difficulty',
  'price',
  'discountPrice',
  'thumbnail',
  'seoTitle',
  'seoDescription',
  'seoKeywords',
  'passingPercent',
  'instructions',
]);

function first(db, sql, ...params) {
  return db.prepare(sql).bind(...params).first();
}

function all(db, sql, ...params) {
  return db.prepare(sql).bind(...params).all().then(res => res.results || []);
}

function run(db, sql, ...params) {
  return db.prepare(sql).bind(...params).run();
}

function computeTotalMarks(scheme, questions) {
  try {
    const marked = paperMarking(scheme, questions, { allowUnresolvedAnswers: true });
    if (Number.isFinite(marked?.maxScore)) return Number(marked.maxScore.toFixed(4));
  } catch {
    // Fallback if marking is incomplete
  }
  const defaultCorrect = Number(scheme?.default?.correct);
  if (!Number.isFinite(defaultCorrect)) return null;
  const sectionMap = new Map((scheme?.sections || []).map(s => [s.id, s.marking || {}]));
  let total = 0;
  for (const q of questions) {
    const secMark = sectionMap.get(q.sectionId)?.correct;
    const val = Number(q.marking?.correct ?? secMark ?? defaultCorrect ?? 0);
    if (Number.isFinite(val)) total += val;
  }
  return Number(total.toFixed(4));
}

function formatExamCatalogRow(row, questions = []) {
  const scheme = row.scheme ? JSON.parse(row.scheme) : {};
  const meta = scheme.metadata || {};
  const status = row.archivedAt ? 'archived' : row.activeVersion ? 'published' : 'draft';
  const sectionCount = Array.isArray(scheme.sections) ? scheme.sections.length : 0;
  const qCount = Number(row.questionCount ?? questions.length ?? 0);
  const defaultCorrect = Number(scheme.default?.correct);
  const totalMarks = questions.length
    ? computeTotalMarks(scheme, questions)
    : (Number.isFinite(defaultCorrect) && qCount > 0 ? Number((defaultCorrect * qCount).toFixed(4)) : null);
  const free = row.free === 1 || row.free === true;
  return {
    paperId: row.paperId,
    identityKind: row.identityKind,
    slug: row.slug,
    title: scheme.examination?.title || row.title || '',
    description: meta.description || '',
    kind: scheme.examination?.kind || row.identityKind,
    category: meta.category || '',
    subCategory: meta.subCategory || '',
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    subject: meta.subject || '',
    university: meta.university || '',
    course: meta.course || '',
    examination: meta.examination || '',
    academicYear: meta.academicYear || '',
    examYear: meta.examYear ?? '',
    semester: meta.semester || '',
    language: meta.language || '',
    difficulty: meta.difficulty || '',
    durationMinutes: Math.round((Number(row.durationSeconds) || 0) / 60),
    positiveMark: scheme.default?.correct ?? '',
    negativeMark: scheme.default?.incorrect ?? '',
    price: meta.price ?? '',
    discountPrice: meta.discountPrice ?? '',
    free,
    visibility: meta.visibility === 'hidden' ? 'hidden' : 'visible',
    status,
    featured: Boolean(meta.featured),
    thumbnail: meta.thumbnail || '',
    seoTitle: meta.seoTitle || '',
    seoDescription: meta.seoDescription || '',
    seoKeywords: Array.isArray(meta.seoKeywords) ? meta.seoKeywords : [],
    passingPercent: meta.passingPercent ?? '',
    instructions: meta.instructions || '',
    questionCount: Number(row.questionCount ?? questions.length ?? 0),
    sectionCount,
    totalMarks,
    versionId: row.versionId,
    activeVersion: row.activeVersion || null,
    origin: row.origin || 'legacy',
    createdAt: Number(row.createdAt || row.updatedAt || 0),
    updatedAt: Number(row.updatedAt || 0),
    archivedAt: row.archivedAt ? Number(row.archivedAt) : null,
  };
}

export async function getExamBulkSettings(db) {
  const row = await first(db, 'SELECT * FROM exam_bulk_settings WHERE id = 1');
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

export async function saveExamBulkSettings(db, body = {}, actor = 'admin') {
  const spreadsheetId = sanitizeCellText(body.spreadsheetId ?? '', 200);
  const appsScriptUrlRaw = sanitizeCellText(body.appsScriptUrl ?? '', 500);
  let appsScriptUrl = '';
  if (appsScriptUrlRaw) {
    const safe = sanitizeSafeUrl(appsScriptUrlRaw, { allowRelative: false });
    if (!safe) throw Object.assign(new Error('Invalid Google Apps Script URL'), { status: 400 });
    appsScriptUrl = safe;
  }
  const batchSize = Math.max(1, Math.min(50, Math.round(Number(body.batchSize) || 10)));
  // Default automatic import and automatic publishing to disabled
  const autoImport = body.autoImport === true ? 1 : 0;
  const autoPublish = body.autoPublish === true ? 1 : 0;
  const existing = await first(db, 'SELECT gas_secret FROM exam_bulk_settings WHERE id = 1');
  const gasSecret = typeof body.gasSecret === 'string' && body.gasSecret.trim()
    ? body.gasSecret.trim().slice(0, 256)
    : (existing?.gas_secret || '');
  const now = Date.now();
  await run(
    db,
    `INSERT INTO exam_bulk_settings (id, spreadsheet_id, apps_script_url, gas_secret, batch_size, auto_import, auto_publish, updated_by, updated_at)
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
  );
  return getExamBulkSettings(db);
}

export async function listExamTaxonomy(db) {
  const rows = await all(db, 'SELECT field, canonical_value, aliases_json, updated_at FROM exam_taxonomy ORDER BY field, canonical_value COLLATE NOCASE');
  const grouped = Object.fromEntries(EXAM_TAXONOMY_FIELDS.map(f => [f, []]));
  for (const row of rows) {
    if (!grouped[row.field]) grouped[row.field] = [];
    grouped[row.field].push({
      value: row.canonical_value,
      aliases: JSON.parse(row.aliases_json || '[]'),
      updatedAt: row.updated_at,
    });
  }
  return grouped;
}

export async function upsertExamTaxonomy(db, { field, value, aliases = [] }) {
  if (!EXAM_TAXONOMY_FIELDS.includes(field)) {
    throw Object.assign(new Error('Unsupported taxonomy field: ' + field), { status: 400 });
  }
  const canonicalValue = sanitizeCellText(value, 160).replace(/\s+/g, ' ').trim();
  const canonicalKey = taxonomyKey(canonicalValue);
  if (!canonicalValue || !canonicalKey) {
    throw Object.assign(new Error('Taxonomy value is required'), { status: 400 });
  }
  const cleanAliases = [...new Set((Array.isArray(aliases) ? aliases : []).map(a => sanitizeCellText(a, 160)).filter(Boolean))];
  const now = Date.now();
  await run(
    db,
    `INSERT INTO exam_taxonomy (field, canonical_key, canonical_value, aliases_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(field, canonical_key) DO UPDATE SET
       canonical_value = excluded.canonical_value,
       aliases_json = excluded.aliases_json,
       updated_at = excluded.updated_at`,
    field,
    canonicalKey,
    canonicalValue,
    JSON.stringify(cleanAliases),
    now
  );
  return listExamTaxonomy(db);
}

export async function deleteExamTaxonomy(db, { field, value }) {
  const key = taxonomyKey(value);
  if (!key) throw Object.assign(new Error('Taxonomy value is required'), { status: 400 });
  await run(db, 'DELETE FROM exam_taxonomy WHERE field = ? AND canonical_key = ?', field, key);
  return listExamTaxonomy(db);
}

async function loadCanonicalMaps(db) {
  const grouped = await listExamTaxonomy(db);
  const maps = {};
  for (const field of EXAM_TAXONOMY_FIELDS) {
    maps[field] = buildCanonicalTaxonomyMap(grouped[field] || []);
  }
  return maps;
}

export async function exportExamCatalog(db) {
  const rows = await all(
    db,
    `WITH versions AS (
       SELECT v.*, row_number() OVER (PARTITION BY kind, paper_id ORDER BY created_at DESC, id DESC) AS position,
              min(v.created_at) OVER (PARTITION BY kind, paper_id) AS first_created_at
       FROM exam_versions v
     )
     SELECT p.kind AS identityKind, p.id AS paperId, p.slug, p.title, p.free, p.active_version AS activeVersion,
            v.id AS versionId, v.duration_seconds AS durationSeconds, v.scheme, v.origin, v.created_at AS updatedAt,
            v.first_created_at AS createdAt, a.archived_at AS archivedAt,
            (SELECT count(*) FROM exam_questions q WHERE q.version_id = v.id) AS questionCount
     FROM exam_papers p
     JOIN versions v ON v.kind = p.kind AND v.paper_id = p.id AND v.position = 1
     LEFT JOIN exam_archives a ON a.kind = p.kind AND a.paper_id = p.id
     ORDER BY v.created_at DESC`
  );

  const items = [];
  for (const row of rows) {
    if (isRetiredExam(row.identityKind, row.paperId)) continue;
    items.push(formatExamCatalogRow(row));
  }
  const taxonomy = await listExamTaxonomy(db);
  return {
    items,
    columns: EXAM_METADATA_COLUMNS,
    taxonomy,
    summary: {
      total: items.length,
      published: items.filter(i => i.status === 'published').length,
      draft: items.filter(i => i.status === 'draft').length,
      archived: items.filter(i => i.status === 'archived').length,
      free: items.filter(i => i.free).length,
      premium: items.filter(i => !i.free).length,
      hidden: items.filter(i => i.visibility === 'hidden').length,
    },
  };
}

export function buildSafeSheetExportRows(items) {
  return items.map(item => {
    const out = {};
    for (const col of EXAM_METADATA_COLUMNS) {
      const val = item[col];
      out[col] = Array.isArray(val) ? escapeFormulaCell(val.join(', ')) : escapeFormulaCell(val);
    }
    return out;
  });
}

async function loadPaperState(db, paperId, identityKind = null) {
  const row = await first(
    db,
    `WITH versions AS (
       SELECT v.*, row_number() OVER (PARTITION BY kind, paper_id ORDER BY created_at DESC, id DESC) AS position,
              min(v.created_at) OVER (PARTITION BY kind, paper_id) AS first_created_at
       FROM exam_versions v
     )
     SELECT p.kind AS identityKind, p.id AS paperId, p.slug, p.title, p.free, p.active_version AS activeVersion,
            v.id AS versionId, v.duration_seconds AS durationSeconds, v.scheme, v.origin, v.source_key AS sourceKey,
            v.state AS versionState, v.created_at AS updatedAt, v.first_created_at AS createdAt,
            a.archived_at AS archivedAt
     FROM exam_papers p
     JOIN versions v ON v.kind = p.kind AND v.paper_id = p.id AND v.position = 1
     LEFT JOIN exam_archives a ON a.kind = p.kind AND a.paper_id = p.id
     WHERE p.id = ? ${identityKind ? 'AND p.kind = ?' : ''}
     ORDER BY v.created_at DESC LIMIT 1`,
    ...(identityKind ? [paperId, identityKind] : [paperId])
  );
  if (!row) return null;
  const qRows = await all(db, 'SELECT content FROM exam_questions WHERE version_id = ? ORDER BY position', row.versionId);
  const questions = qRows.map(q => JSON.parse(q.content));
  return {
    row,
    questions,
    scheme: JSON.parse(row.scheme),
    formatted: formatExamCatalogRow(row, questions),
  };
}

function validateAndComputeNextExam(current, incomingRow, canonicalMaps) {
  const operation = String(incomingRow.operation || 'UPDATE').trim().toUpperCase();
  if (!BULK_OPERATIONS.includes(operation)) {
    return { valid: false, error: `Unsupported operation "${operation}"` };
  }
  if (!current) {
    return { valid: false, error: 'Exam not found in database (new exams cannot be created via metadata sync)' };
  }
  if (isRetiredExam(current.row.identityKind, current.row.paperId)) {
    return { valid: false, error: 'Paper is retired' };
  }

  // Conflict / stale version check
  const expectedVersionId = sanitizeCellText(incomingRow.versionId || incomingRow.expectedVersionId || '', 128);
  const expectedUpdatedAt = incomingRow.expectedUpdatedAt ? Number(incomingRow.expectedUpdatedAt) : null;
  if (!incomingRow.forceOverwrite) {
    if (expectedVersionId && expectedVersionId !== current.row.versionId) {
      return {
        valid: false,
        code: 'STALE_CONFLICT',
        error: `Stale version conflict: spreadsheet has ${expectedVersionId.slice(0, 8)}, database is ${current.row.versionId.slice(0, 8)}`,
      };
    }
    if (expectedUpdatedAt && Number.isFinite(expectedUpdatedAt) && expectedUpdatedAt < Number(current.row.updatedAt)) {
      return {
        valid: false,
        code: 'STALE_CONFLICT',
        error: 'Stale timestamp conflict: exam was updated in database after export',
      };
    }
  }

  if (operation === 'DELETE') {
    if (current.row.activeVersion) {
      return { valid: false, error: 'Unpublish the exam before permanent deletion' };
    }
    if (!incomingRow.confirmDelete && incomingRow.confirmation !== current.row.slug && incomingRow.confirmation !== current.row.paperId) {
      return { valid: false, error: 'Explicit confirmation (slug or paperId) is required for permanent deletion' };
    }
    return {
      valid: true,
      operation,
      changes: [{ field: 'status', before: current.formatted.status, after: 'DELETED' }],
      nextMeta: null,
    };
  }

  const nextScheme = structuredClone(current.scheme);
  nextScheme.metadata = { ...(nextScheme.metadata || {}) };
  nextScheme.default = { ...(nextScheme.default || {}) };
  nextScheme.examination = { ...(nextScheme.examination || {}) };

  let nextTitle = current.formatted.title;
  let nextDurationSeconds = Number(current.row.durationSeconds);
  let nextFree = Boolean(current.formatted.free);
  let nextStatus = current.formatted.status;
  let nextKind = current.formatted.kind;

  // Handle explicit CLEAR_FIELD operation
  if (operation === 'CLEAR_FIELD') {
    const targetField = sanitizeCellText(incomingRow.clearField || incomingRow.field || '', 64);
    if (!CLEARABLE_METADATA_FIELDS.has(targetField)) {
      return { valid: false, error: `Field "${targetField}" cannot be cleared or is not supported` };
    }
    if (targetField === 'tags' || targetField === 'seoKeywords') {
      nextScheme.metadata[targetField] = [];
    } else {
      delete nextScheme.metadata[targetField];
    }
  }

  // Apply operation-level state transitions
  if (operation === 'PUBLISH') {
    if (nextStatus === 'archived') {
      return { valid: false, error: 'Restore the archived exam before publishing' };
    }
    nextStatus = 'published';
  } else if (operation === 'UNPUBLISH') {
    nextStatus = 'draft';
  } else if (operation === 'ARCHIVE') {
    if (current.row.activeVersion) {
      return { valid: false, error: 'Unpublish the exam before archiving' };
    }
    nextStatus = 'archived';
  } else if (operation === 'RESTORE') {
    if (nextStatus !== 'archived') {
      return { valid: false, error: 'Exam is not archived' };
    }
    nextStatus = 'draft';
  } else if (operation === 'SHOW') {
    nextScheme.metadata.visibility = 'visible';
  } else if (operation === 'HIDE') {
    nextScheme.metadata.visibility = 'hidden';
  } else if (operation === 'MAKE_FREE') {
    // Preserve stored price & discountPrice!
    nextFree = true;
  } else if (operation === 'MAKE_PREMIUM') {
    nextFree = false;
  }

  // Apply cell-level metadata updates (blank cells = unchanged, clear token = explicit clear)
  const applyTextField = (field, maxLen = 300, taxonomyField = null) => {
    const raw = incomingRow[field];
    if (isBlankCell(raw)) return;
    if (isClearToken(raw)) {
      if (!CLEARABLE_METADATA_FIELDS.has(field)) {
        throw new Error(`Field "${field}" cannot be cleared`);
      }
      delete nextScheme.metadata[field];
      return;
    }
    const cleaned = taxonomyField
      ? normalizeTaxonomyValue(raw, canonicalMaps[taxonomyField])
      : sanitizeCellText(raw, maxLen);
    if (field === 'title') {
      if (!cleaned) throw new Error('Title cannot be empty');
      nextTitle = cleaned;
    } else {
      nextScheme.metadata[field] = cleaned;
    }
  };

  try {
    applyTextField('title', 180);
    applyTextField('description', 3000);
    for (const tf of TAXONOMY_TEXT_FIELDS) {
      applyTextField(tf, 160, tf);
    }
    applyTextField('instructions', 5000);
    applyTextField('seoTitle', 180);
    applyTextField('seoDescription', 400);

    if (!isBlankCell(incomingRow.kind)) {
      const k = sanitizeCellText(incomingRow.kind, 20).toLowerCase();
      const mapped = k === 'mock test' ? 'mock' : k;
      if (!['mock', 'quiz'].includes(mapped)) throw new Error('Exam type must be "mock" or "quiz"');
      nextKind = mapped;
    }

    if (!isBlankCell(incomingRow.examYear)) {
      if (isClearToken(incomingRow.examYear)) delete nextScheme.metadata.examYear;
      else {
        const yr = Number(incomingRow.examYear);
        if (!Number.isInteger(yr) || yr < 1900 || yr > 2100) throw new Error('examYear must be a valid 4-digit year');
        nextScheme.metadata.examYear = yr;
      }
    }

    if (!isBlankCell(incomingRow.durationMinutes)) {
      const mins = Number(incomingRow.durationMinutes);
      if (!Number.isFinite(mins) || mins < 1 || mins > 1440) throw new Error('durationMinutes must be between 1 and 1440');
      nextDurationSeconds = Math.round(mins * 60);
    }

    if (!isBlankCell(incomingRow.positiveMark)) {
      const pos = parseNonNegativeNumber(incomingRow.positiveMark);
      if (pos === null) throw new Error('positiveMark must be a non-negative number');
      nextScheme.default.correct = pos;
    }

    if (!isBlankCell(incomingRow.negativeMark)) {
      const neg = parseNonNegativeNumber(incomingRow.negativeMark);
      if (neg === null) throw new Error('negativeMark must be a non-negative number');
      nextScheme.default.incorrect = neg;
    }

    if (!isBlankCell(incomingRow.price)) {
      if (isClearToken(incomingRow.price)) delete nextScheme.metadata.price;
      else {
        const price = parseNonNegativeNumber(incomingRow.price);
        if (price === null) throw new Error('price must be a non-negative number');
        nextScheme.metadata.price = price;
      }
    }

    if (!isBlankCell(incomingRow.discountPrice)) {
      if (isClearToken(incomingRow.discountPrice)) delete nextScheme.metadata.discountPrice;
      else {
        const dp = parseNonNegativeNumber(incomingRow.discountPrice);
        if (dp === null) throw new Error('discountPrice must be a non-negative number');
        if (Number.isFinite(nextScheme.metadata.price) && dp > nextScheme.metadata.price) {
          throw new Error('discountPrice cannot exceed price');
        }
        nextScheme.metadata.discountPrice = dp;
      }
    }

    if (!isBlankCell(incomingRow.passingPercent)) {
      if (isClearToken(incomingRow.passingPercent)) delete nextScheme.metadata.passingPercent;
      else {
        const pp = parseNonNegativeNumber(incomingRow.passingPercent);
        if (pp === null || pp > 100) throw new Error('passingPercent must be between 0 and 100');
        nextScheme.metadata.passingPercent = pp;
      }
    }

    if (!isBlankCell(incomingRow.free)) {
      const parsedFree = parseBooleanCell(incomingRow.free);
      if (parsedFree === null) throw new Error('free must be true/false');
      nextFree = parsedFree;
    }

    if (!isBlankCell(incomingRow.visibility)) {
      const vis = sanitizeCellText(incomingRow.visibility, 20).toLowerCase();
      if (!['visible', 'public', 'show', 'hidden', 'hide'].includes(vis)) {
        throw new Error('visibility must be visible or hidden');
      }
      nextScheme.metadata.visibility = ['hidden', 'hide'].includes(vis) ? 'hidden' : 'visible';
    }

    if (!isBlankCell(incomingRow.featured)) {
      const parsedFeatured = parseBooleanCell(incomingRow.featured);
      if (parsedFeatured === null) throw new Error('featured must be true/false');
      nextScheme.metadata.featured = parsedFeatured;
    }

    if (!isBlankCell(incomingRow.thumbnail)) {
      if (isClearToken(incomingRow.thumbnail)) delete nextScheme.metadata.thumbnail;
      else {
        const safeThumb = sanitizeSafeUrl(incomingRow.thumbnail, { allowRelative: true });
        if (!safeThumb) throw new Error('thumbnail must be a valid HTTPS or internal URL');
        nextScheme.metadata.thumbnail = safeThumb;
      }
    }

    if (!isBlankCell(incomingRow.tags)) {
      if (isClearToken(incomingRow.tags)) {
        nextScheme.metadata.tags = [];
      } else if (operation === 'ADD_TAGS' || operation === 'REMOVE_TAGS' || operation === 'REPLACE_TAGS') {
        nextScheme.metadata.tags = applyTagOperation(nextScheme.metadata.tags || [], incomingRow.tags, operation, canonicalMaps.tags);
      } else {
        nextScheme.metadata.tags = parseTagList(incomingRow.tags, canonicalMaps.tags);
      }
    }

    if (!isBlankCell(incomingRow.seoKeywords)) {
      if (isClearToken(incomingRow.seoKeywords)) nextScheme.metadata.seoKeywords = [];
      else nextScheme.metadata.seoKeywords = parseTagList(incomingRow.seoKeywords, null, 25);
    }

    if (!isBlankCell(incomingRow.status) && operation === 'UPDATE') {
      const st = sanitizeCellText(incomingRow.status, 20).toLowerCase();
      if (!['draft', 'published', 'archived'].includes(st)) {
        throw new Error('status must be draft, published, or archived');
      }
      if (st === 'archived' && current.row.activeVersion && nextStatus !== 'draft') {
        throw new Error('Unpublish the exam before archiving');
      }
      nextStatus = st;
    }
  } catch (err) {
    return { valid: false, error: err.message };
  }

  // Validate marking & publish rules if publishing or already published
  nextScheme.examination = {
    ...nextScheme.examination,
    title: nextTitle,
    expectedQuestions: current.questions.length,
    free: nextFree,
    ...(nextKind !== current.row.identityKind ? { kind: nextKind } : {}),
  };
  if (nextKind === current.row.identityKind) {
    delete nextScheme.examination.kind;
  }

  if (nextStatus === 'published') {
    if (current.row.origin === 'legacy' && (operation === 'PUBLISH' || current.formatted.status !== 'published')) {
      return { valid: false, error: 'Legacy paper activation requires completed migration reconciliation before publishing' };
    }
    const validation = validateExamDraft({
      scheme: nextScheme,
      title: nextTitle,
      durationSeconds: nextDurationSeconds,
      expectedQuestions: current.questions.length,
      questions: current.questions,
    });
    if (validation.errors.length) {
      return { valid: false, error: validation.errors[0] };
    }
  } else {
    try {
      paperMarking(nextScheme, current.questions, { allowUnresolvedAnswers: current.row.origin === 'original' });
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  const nextFormatted = formatExamCatalogRow(
    {
      ...current.row,
      title: nextTitle,
      free: nextFree ? 1 : 0,
      durationSeconds: nextDurationSeconds,
      scheme: JSON.stringify(nextScheme),
      activeVersion: nextStatus === 'published' ? (current.row.activeVersion || 'pending') : null,
      archivedAt: nextStatus === 'archived' ? (current.row.archivedAt || Date.now()) : null,
    },
    current.questions
  );
  const changes = computeFieldDiff(current.formatted, nextFormatted, [
    'title', 'description', 'kind', 'category', 'subCategory', 'tags', 'subject', 'university', 'course',
    'examination', 'academicYear', 'examYear', 'semester', 'language', 'difficulty', 'durationMinutes',
    'positiveMark', 'negativeMark', 'price', 'discountPrice', 'free', 'visibility', 'status', 'featured',
    'thumbnail', 'seoTitle', 'seoDescription', 'seoKeywords', 'passingPercent', 'instructions',
  ]);

  return {
    valid: true,
    operation,
    changes,
    nextTitle,
    nextFree,
    nextStatus,
    nextDurationSeconds,
    nextScheme,
    nextFormatted,
  };
}

export async function previewExamBulkChanges(db, rows = []) {
  const canonicalMaps = await loadCanonicalMaps(db);
  const previews = [];
  for (let i = 0; i < rows.length; i++) {
    const incoming = rows[i] || {};
    const paperId = sanitizeCellText(incoming.paperId || incoming.id || '', 180);
    const identityKind = sanitizeCellText(incoming.identityKind || '', 20) || null;
    if (!paperId) {
      previews.push({
        rowIndex: i,
        paperId: '',
        valid: false,
        error: 'Missing paperId',
        changes: [],
      });
      continue;
    }
    const current = await loadPaperState(db, paperId, identityKind);
    const evaluation = validateAndComputeNextExam(current, incoming, canonicalMaps);
    previews.push({
      rowIndex: i,
      paperId,
      identityKind: current?.row.identityKind || identityKind || '',
      title: current?.formatted.title || incoming.title || paperId,
      currentVersionId: current?.row.versionId || null,
      currentUpdatedAt: current?.row.updatedAt || null,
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

async function sha256Hex(value) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

async function writeNewVersionFromMetadata(db, current, next, { publishNow = false } = {}) {
  const definition = {
    kind: current.row.identityKind,
    paperId: current.row.paperId,
    slug: current.row.slug,
    title: next.nextTitle,
    free: next.nextFree,
    durationSeconds: next.nextDurationSeconds,
    origin: current.row.origin,
    sourceKey: current.row.sourceKey ?? null,
    scheme: next.nextScheme,
    questions: current.questions,
  };
  const newVersionId = await sha256Hex(JSON.stringify(definition));
  const now = Date.now();
  const existingVersion = await first(db, 'SELECT state FROM exam_versions WHERE id = ?', newVersionId);

  if (!existingVersion) {
    const chunks = [];
    let chunkRows = [];
    let bytes = 0;
    for (const [position, q] of current.questions.entries()) {
      const entry = [position, q.id, q];
      const size = new TextEncoder().encode(JSON.stringify(entry)).byteLength;
      if (chunkRows.length && bytes + size > 80_000) {
        chunks.push(chunkRows);
        chunkRows = [];
        bytes = 0;
      }
      chunkRows.push(entry);
      bytes += size;
    }
    if (chunkRows.length) chunks.push(chunkRows);

    const statements = [
      db.prepare('INSERT INTO exam_versions (id, kind, paper_id, duration_seconds, scheme, origin, source_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
        .bind(newVersionId, current.row.identityKind, current.row.paperId, next.nextDurationSeconds, JSON.stringify(next.nextScheme), current.row.origin, current.row.sourceKey ?? null, now),
      ...chunks.map(chunk =>
        db.prepare(`INSERT INTO exam_questions (version_id, position, id, content)
          SELECT ?, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]')
          FROM json_each(?) WHERE EXISTS (SELECT 1 FROM exam_versions WHERE id = ? AND state = 'draft')
          ON CONFLICT(version_id, position) DO NOTHING`)
          .bind(newVersionId, JSON.stringify(chunk), newVersionId)
      ),
    ];
    await db.batch(statements);
  }

  if (publishNow) {
    await db.batch([
      db.prepare("UPDATE exam_versions SET state = 'published' WHERE id = ? AND state = 'draft'").bind(newVersionId),
      db.prepare('UPDATE exam_papers SET title = ?, free = ?, active_version = ? WHERE kind = ? AND id = ?')
        .bind(next.nextTitle, next.nextFree ? 1 : 0, newVersionId, current.row.identityKind, current.row.paperId),
      db.prepare('DELETE FROM exam_archives WHERE kind = ? AND paper_id = ?')
        .bind(current.row.identityKind, current.row.paperId),
    ]);
  } else {
    const isArchived = next.nextStatus === 'archived';
    const statements = [
      db.prepare('UPDATE exam_papers SET title = ?, free = ?, active_version = NULL WHERE kind = ? AND id = ?')
        .bind(next.nextTitle, next.nextFree ? 1 : 0, current.row.identityKind, current.row.paperId),
    ];
    if (isArchived) {
      statements.push(
        db.prepare('INSERT INTO exam_archives (kind, paper_id, archived_at) VALUES (?, ?, ?) ON CONFLICT(kind, paper_id) DO NOTHING')
          .bind(current.row.identityKind, current.row.paperId, now)
      );
    } else {
      statements.push(
        db.prepare('DELETE FROM exam_archives WHERE kind = ? AND paper_id = ?')
          .bind(current.row.identityKind, current.row.paperId)
      );
    }
    await db.batch(statements);
  }
  return newVersionId;
}

export async function applyExamBulkBatch(db, { rows = [], idempotencyKey = '', jobId = '', actor = 'admin', batchSize = 10 }) {
  if (!Array.isArray(rows) || !rows.length) {
    throw Object.assign(new Error('No rows provided to apply'), { status: 400 });
  }
  const now = Date.now();

  if (idempotencyKey) {
    const existing = await first(db, 'SELECT * FROM exam_bulk_jobs WHERE idempotency_key = ?', idempotencyKey);
    if (existing && existing.status !== 'running') {
      return {
        jobId: existing.id,
        idempotentReplay: true,
        status: existing.status,
        summary: JSON.parse(existing.summary_json || '{}'),
      };
    }
  }

  // Prevent duplicate concurrent jobs
  const activeJob = await first(
    db,
    "SELECT id, updated_at FROM exam_bulk_jobs WHERE status = 'running' AND id <> ? AND updated_at > ? LIMIT 1",
    jobId || '',
    now - 120_000
  );
  if (activeJob) {
    throw Object.assign(new Error(`Another ExamBulkX sync job (${activeJob.id}) is currently running`), { status: 409 });
  }

  const activeId = jobId || crypto.randomUUID();
  const existingJob = await first(db, 'SELECT * FROM exam_bulk_jobs WHERE id = ?', activeId);
  let cursor = existingJob ? Number(existingJob.cursor || 0) : 0;
  let succeeded = existingJob ? Number(existingJob.succeeded_rows || 0) : 0;
  let failed = existingJob ? Number(existingJob.failed_rows || 0) : 0;
  const results = existingJob ? (JSON.parse(existingJob.summary_json || '{}').results || []) : [];

  if (!existingJob) {
    await run(
      db,
      `INSERT INTO exam_bulk_jobs (id, idempotency_key, status, operation_type, total_rows, processed_rows, succeeded_rows, failed_rows, cursor, payload_json, summary_json, created_by, created_at, updated_at)
       VALUES (?, ?, 'running', 'bulk_sync', ?, 0, 0, 0, 0, ?, '{}', ?, ?, ?)`,
      activeId,
      idempotencyKey || null,
      rows.length,
      JSON.stringify({ batchSize }),
      actor,
      now,
      now
    );
  }

  const canonicalMaps = await loadCanonicalMaps(db);
  const safeBatchSize = Math.max(1, Math.min(50, Number(batchSize) || 10));
  const sliceEnd = Math.min(rows.length, cursor + safeBatchSize);

  for (let i = cursor; i < sliceEnd; i++) {
    const incoming = rows[i] || {};
    const paperId = sanitizeCellText(incoming.paperId || incoming.id || '', 180);
    const identityKind = sanitizeCellText(incoming.identityKind || '', 20) || null;
    const current = paperId ? await loadPaperState(db, paperId, identityKind) : null;
    const evaluation = validateAndComputeNextExam(current, incoming, canonicalMaps);

    if (!evaluation.valid) {
      failed++;
      const errMsg = evaluation.error || 'Validation failed';
      await run(
        db,
        `INSERT INTO exam_bulk_logs (id, job_id, paper_key, operation, status, before_json, after_json, error_message, actor, created_at)
         VALUES (?, ?, ?, ?, 'failed', ?, NULL, ?, ?, ?)`,
        crypto.randomUUID(),
        activeId,
        paperId || `row:${i + 1}`,
        String(incoming.operation || 'UPDATE'),
        current ? JSON.stringify(current.formatted) : null,
        errMsg,
        actor,
        Date.now()
      );
      results.push({ rowIndex: i, paperId, status: 'failed', error: errMsg, code: evaluation.code || null });
      continue;
    }

    // Create backup snapshot before mutation
    await run(
      db,
      `INSERT INTO exam_bulk_backups (id, job_id, kind, paper_id, version_id, snapshot_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      activeId,
      current.row.identityKind,
      current.row.paperId,
      current.row.versionId,
      JSON.stringify({
        title: current.row.title,
        free: current.row.free === 1,
        activeVersion: current.row.activeVersion,
        archivedAt: current.row.archivedAt,
        versionId: current.row.versionId,
        durationSeconds: current.row.durationSeconds,
        scheme: current.scheme,
      }),
      actor,
      Date.now()
    );

    try {
      if (evaluation.operation === 'DELETE') {
        const versionId = current.row.versionId;
        const attemptExists = await first(db, 'SELECT 1 FROM exam_attempts WHERE version_id = ? LIMIT 1', versionId);
        const publishedExists = await first(db, "SELECT 1 FROM exam_versions WHERE kind = ? AND paper_id = ? AND state = 'published' LIMIT 1", current.row.identityKind, current.row.paperId);
        if (attemptExists || publishedExists || current.row.sourceKey) {
          throw new Error('Protected exam has attempts, publication history, or source assets and cannot be deleted');
        }
        const allVersions = await all(db, 'SELECT id FROM exam_versions WHERE kind = ? AND paper_id = ?', current.row.identityKind, current.row.paperId);
        const delStmts = [];
        for (const v of allVersions) {
          delStmts.push(
            db.prepare('INSERT OR IGNORE INTO exam_deleted_drafts(version_id) VALUES (?)').bind(v.id),
            db.prepare('DELETE FROM exam_questions WHERE version_id = ?').bind(v.id),
            db.prepare('DELETE FROM exam_explanations WHERE version_id = ?').bind(v.id),
            db.prepare('DELETE FROM exam_explanation_batches WHERE version_id = ?').bind(v.id),
          );
        }
        delStmts.push(
          db.prepare('DELETE FROM exam_archives WHERE kind = ? AND paper_id = ?').bind(current.row.identityKind, current.row.paperId),
          db.prepare('DELETE FROM exam_versions WHERE kind = ? AND paper_id = ?').bind(current.row.identityKind, current.row.paperId),
          db.prepare('DELETE FROM exam_papers WHERE kind = ? AND id = ? AND active_version IS NULL').bind(current.row.identityKind, current.row.paperId),
        );
        await db.batch(delStmts);
        succeeded++;
        await run(
          db,
          `INSERT INTO exam_bulk_logs (id, job_id, paper_key, operation, status, before_json, after_json, error_message, actor, created_at)
           VALUES (?, ?, ?, 'DELETE', 'success', ?, NULL, NULL, ?, ?)`,
          crypto.randomUUID(),
          activeId,
          paperId,
          JSON.stringify(current.formatted),
          actor,
          Date.now()
        );
        results.push({ rowIndex: i, paperId, status: 'success', operation: 'DELETE', deleted: true });
      } else if (evaluation.changes.length === 0) {
        succeeded++;
        await run(
          db,
          `INSERT INTO exam_bulk_logs (id, job_id, paper_key, operation, status, before_json, after_json, error_message, actor, created_at)
           VALUES (?, ?, ?, ?, 'skipped', ?, ?, NULL, ?, ?)`,
          crypto.randomUUID(),
          activeId,
          paperId,
          evaluation.operation,
          JSON.stringify(current.formatted),
          JSON.stringify(current.formatted),
          actor,
          Date.now()
        );
        results.push({ rowIndex: i, paperId, status: 'skipped', operation: evaluation.operation, versionId: current.row.versionId });
      } else {
        const newVersionId = await writeNewVersionFromMetadata(db, current, evaluation, {
          publishNow: evaluation.nextStatus === 'published',
        });
        succeeded++;
        await run(
          db,
          `INSERT INTO exam_bulk_logs (id, job_id, paper_key, operation, status, before_json, after_json, error_message, actor, created_at)
           VALUES (?, ?, ?, ?, 'success', ?, ?, NULL, ?, ?)`,
          crypto.randomUUID(),
          activeId,
          paperId,
          evaluation.operation,
          JSON.stringify(current.formatted),
          JSON.stringify(evaluation.nextFormatted),
          actor,
          Date.now()
        );
        results.push({
          rowIndex: i,
          paperId,
          status: 'success',
          operation: evaluation.operation,
          versionId: newVersionId,
        });
      }
    } catch (err) {
      failed++;
      await run(
        db,
        `INSERT INTO exam_bulk_logs (id, job_id, paper_key, operation, status, before_json, after_json, error_message, actor, created_at)
         VALUES (?, ?, ?, ?, 'failed', ?, NULL, ?, ?, ?)`,
        crypto.randomUUID(),
        activeId,
        paperId,
        evaluation.operation,
        JSON.stringify(current.formatted),
        err.message,
        actor,
        Date.now()
      );
      results.push({ rowIndex: i, paperId, status: 'failed', error: err.message });
    }
  }

  const nextCursor = sliceEnd;
  const done = nextCursor >= rows.length;
  const finalStatus = done ? (failed === 0 ? 'completed' : succeeded === 0 ? 'failed' : 'partial') : 'running';
  const summary = { results, total: rows.length, processed: nextCursor, succeeded, failed };

  await run(
    db,
    `UPDATE exam_bulk_jobs SET status = ?, processed_rows = ?, succeeded_rows = ?, failed_rows = ?, cursor = ?, summary_json = ?, updated_at = ? WHERE id = ?`,
    finalStatus,
    nextCursor,
    succeeded,
    failed,
    nextCursor,
    JSON.stringify(summary),
    Date.now(),
    activeId
  );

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

export async function rollbackExamBackup(db, { backupId, actor = 'admin' }) {
  const backup = await first(db, 'SELECT * FROM exam_bulk_backups WHERE id = ?', backupId);
  if (!backup) throw Object.assign(new Error('Backup snapshot not found'), { status: 404 });
  const snap = JSON.parse(backup.snapshot_json);
  const current = await loadPaperState(db, backup.paper_id, backup.kind);
  if (!current) throw Object.assign(new Error('Exam no longer exists; deleted papers cannot be restored from metadata backup'), { status: 409 });

  const targetVersion = await first(db, 'SELECT id, state FROM exam_versions WHERE id = ?', snap.versionId);
  const statements = [
    db.prepare('UPDATE exam_papers SET title = ?, free = ?, active_version = ? WHERE kind = ? AND id = ?')
      .bind(snap.title, snap.free ? 1 : 0, targetVersion?.state === 'published' ? snap.activeVersion : null, backup.kind, backup.paper_id),
  ];
  if (snap.archivedAt) {
    statements.push(
      db.prepare('INSERT INTO exam_archives (kind, paper_id, archived_at) VALUES (?, ?, ?) ON CONFLICT(kind, paper_id) DO NOTHING')
        .bind(backup.kind, backup.paper_id, snap.archivedAt)
    );
  } else {
    statements.push(
      db.prepare('DELETE FROM exam_archives WHERE kind = ? AND paper_id = ?').bind(backup.kind, backup.paper_id)
    );
  }
  await db.batch(statements);
  await run(
    db,
    `INSERT INTO exam_bulk_logs (id, job_id, paper_key, operation, status, before_json, after_json, error_message, actor, created_at)
     VALUES (?, ?, ?, 'ROLLBACK', 'rolled_back', ?, ?, NULL, ?, ?)`,
    crypto.randomUUID(),
    backup.job_id,
    backup.paper_id,
    JSON.stringify(current.formatted),
    JSON.stringify(snap),
    actor,
    Date.now()
  );
  return { rolledBack: true, paperId: backup.paper_id, versionId: snap.versionId };
}

export async function getExamBulkHistory(db, limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const [jobs, logs, backups] = await Promise.all([
    all(db, 'SELECT id, status, operation_type, total_rows, processed_rows, succeeded_rows, failed_rows, cursor, created_by, created_at, updated_at FROM exam_bulk_jobs ORDER BY created_at DESC LIMIT ?', safeLimit),
    all(db, 'SELECT id, job_id, paper_key, operation, status, error_message, actor, created_at FROM exam_bulk_logs ORDER BY created_at DESC LIMIT ?', safeLimit),
    all(db, 'SELECT id, job_id, kind, paper_id, version_id, created_by, created_at FROM exam_bulk_backups ORDER BY created_at DESC LIMIT ?', safeLimit),
  ]);
  return { jobs, logs, backups };
}
