import { canHighlight, matchingHighlights, maxHighlights, passageBlocks, passageText, validAnchoredNotes } from './highlights.mjs';
import { progressActivity, recordBookActivity } from './activity.mjs';

const validId = /^[a-zA-Z0-9_-]{1,80}$/;
const validBookId = /^[a-f0-9-]{36}$/i;
const maps = ['viewed','completed','reading','bookmarks','difficult','questionBookmarks','notes','anchoredNotes','questions','highlights'];
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

export function progressPatch(input, book, reject) {
  if (!isObject(input) || Object.keys(input).some(key => !['saved','last', ...maps].includes(key))) {
    reject(422, 'Invalid progress update');
  }
  const patch = {};
  if ('saved' in input) {
    if (typeof input.saved !== 'boolean') reject(422, 'Saved status must be boolean');
    patch.saved = input.saved;
  }
  const topics = new Map();
  const questions = new Set();
  const passages = new Map();
  if ('last' in input || maps.some(field => field in input)) {
    for (const unit of book.units) for (const topic of unit.topics) {
      topics.set(topic.id, unit.id);
      for (const block of topic.blocks) {
        if (['question', 'mcq'].includes(block.type)) questions.add(block.id);
        if ('highlights' in input || 'anchoredNotes' in input) for (const passage of passageBlocks(block)) {
          if (canHighlight(passage)) passages.set(passage.id, passageText(passage));
        }
      }
    }
  }
  if ('last' in input) {
    const location = input.last;
    if (!isObject(location) || typeof location.unitId !== 'string' || topics.get(location.topicId) !== location.unitId) {
      reject(422, 'Unknown reading location');
    }
    patch.last = { unitId: location.unitId, topicId: location.topicId };
  }
  let count = 0;
  for (const field of maps) {
    if (!(field in input)) continue;
    if (!isObject(input[field])) reject(422, 'Invalid ' + field);
    const allowed = ['difficult','questionBookmarks','questions'].includes(field) ? questions : ['highlights','anchoredNotes'].includes(field) ? passages : topics;
    const entries = Object.entries(input[field]);
    count += entries.length;
    if (count > 150) reject(422, 'Too many progress updates');
    patch[field] = Object.fromEntries(entries.map(([id, value]) => {
      if (!validId.test(id) || (value !== null && !allowed.has(id))) reject(422, 'Unknown progress location');
      if (value !== null && field === 'highlights') {
        if (!Array.isArray(value) || !value.length || value.length > maxHighlights ||
            matchingHighlights(passages.get(id), value).length !== value.length) reject(422, 'Highlights do not match the current passage');
        return [id, value.map(({ start, end, quote, color }) => ({ start, end, quote, ...(color ? { color } : {}) }))];
      }
      if (value !== null && field === 'anchoredNotes' &&
          (!Array.isArray(value) || !value.length || !validAnchoredNotes(passages.get(id), value))) reject(422, 'Notes do not match the current passage');
      if (field === 'reading') {
        if (!Number.isInteger(value) || value < 1 || value > 100) reject(422, 'Invalid topic reading progress');
        return [id, value];
      }
      if (value !== null && (field === 'notes' ? typeof value !== 'string' || value.length > 4000 :
          field === 'questionBookmarks' ? typeof value !== 'boolean' : field === 'anchoredNotes' ? false : value !== true)) {
        reject(422, 'Invalid value for ' + field);
      }
      return [id, field === 'anchoredNotes' && value !== null
        ? value.map(({ start, end, quote, note }) => ({ start, end, quote, note })) : value];
    }));
  }
  return patch;
}

export async function accountBookRows(query, uid, { view, after = '', before = '9999-12-31 23:59:59', limit = 25, unfinished = false }) {
  const topics = "json_each(COALESCE(v.reader_manifest,v.content),'$.units') u, json_each(u.value,'$.topics') t";
  const topicId = "json_extract(t.value,'$.id')";
  const completed = `json_extract(p.state,'$.completed."'||${topicId}||'"')=1`;
  const readingPoints = `CASE WHEN ${completed} THEN 100 ELSE COALESCE(json_extract(p.state,'$.reading."'||${topicId}||'"'),0) END`;
  const filter = view === 'continue' ? "json_type(p.state,'$.last')='object'" : view === 'completed' ?
    `EXISTS (SELECT 1 FROM ${topics}) AND NOT EXISTS (SELECT 1 FROM ${topics} WHERE COALESCE(${completed},0)<>1)` :
    "json_extract(p.state,'$.saved')=1";
  const remaining = unfinished ? `AND EXISTS (SELECT 1 FROM ${topics} WHERE (${readingPoints})<100)` : '';
  const resumeTopic = "json_extract(p.state,'$.last.topicId')";
  const resumeUnit = unfinished ? `(SELECT json_extract(u.value,'$.id') FROM ${topics} WHERE ${topicId}=${resumeTopic} LIMIT 1)` :
    "json_extract(p.state,'$.last.unitId')";
  const { results } = await query(`SELECT b.id,b.slug,v.title,p.updated_at,b.reading_access,v.category,v.version,
    c.asset_id AS coverAssetId,json_extract(v.metadata,'$.author') AS author,
    (SELECT count(*) FROM ${topics}) AS topics,
    (SELECT count(*) FROM ${topics} WHERE ${completed}) AS completedTopics,
    (SELECT COALESCE(SUM(${readingPoints}),0) FROM ${topics}) AS readingPoints,
    (SELECT count(*) FROM json_each(p.state,'$.notes')) AS notes,
    (SELECT count(*) FROM json_each(p.state,'$.bookmarks') WHERE value=1) AS bookmarks,
    (SELECT count(*) FROM json_each(p.state,'$.highlights') h, json_each(h.value)) AS highlights,
    ${resumeUnit} AS resumeUnit,${resumeTopic} AS resumeTopic
    FROM books_account_progress p
    JOIN books_catalog b ON b.id=p.book_id JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    LEFT JOIN books_cover_refs c ON c.book_id=b.id AND c.version=v.version
    WHERE p.uid=? AND ${filter} ${remaining} AND (p.updated_at < ? OR (p.updated_at=? AND p.book_id>?))
    AND b.status='published' ORDER BY p.updated_at DESC,p.book_id LIMIT ?`,
    uid, before, before, after, limit).all();
  return results;
}

export async function accountProgressRoute({ action, url, query, body, identity, reject, reply, authorizedBook }) {
  if (action === 'my-books') {
    const view = url.searchParams.get('view') || 'saved';
    if (!['saved','continue','completed'].includes(view)) reject(400, 'Invalid book library view');
    const after = url.searchParams.get('after') || '';
    const before = url.searchParams.get('before') || '';
    if ((after && !validBookId.test(after)) || (before && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(before)) || Boolean(after) !== Boolean(before)) {
      reject(400, 'Invalid saved books cursor');
    }
    const results = await accountBookRows(query, identity.uid, { view, after, before: before || undefined });
    const books = results.slice(0, 24);
    const last = books.at(-1);
    return reply({ books, next: results.length > 24 ? { after: last.id, before: last.updated_at } : null });
  }
  const id = body?.id ?? url.searchParams.get('id');
  if (typeof id !== 'string' || !validBookId.test(id)) reject(400, 'Invalid book ID');
  const book = await authorizedBook(id);
  const lookup = () => query('SELECT state,revision FROM books_account_progress WHERE uid=? AND book_id=?', identity.uid, id).first();
  if (action === 'progress-get') {
    const row = await lookup();
    return reply({ progress: row ? JSON.parse(row.state) : {}, revision: row?.revision ?? 0 });
  }
  if (!Number.isSafeInteger(body.revision) || body.revision < 0) reject(422, 'Invalid progress revision');
  const validated = progressPatch(body.patch, book, reject);
  if (validated.reading && body.revision > 0) {
    const previous = await lookup();
    if (previous?.revision !== body.revision) reject(409, 'Progress changed on another device');
    const reading = JSON.parse(previous.state).reading ?? {};
    for (const [id, percent] of Object.entries(validated.reading)) {
      validated.reading[id] = Math.max(percent, reading[id] ?? 0);
    }
  }
  const patch = JSON.stringify(validated);
  if (new TextEncoder().encode(patch).byteLength > 64 * 1024) reject(413, 'Progress update exceeds 64 KiB');
  let row;
  try {
    row = body.revision === 0
      ? await query(`INSERT INTO books_account_progress(uid,book_id,state)
          VALUES(?,?,json_patch('{}',?)) ON CONFLICT DO NOTHING RETURNING state,revision`, identity.uid, id, patch).first()
      : await query(`UPDATE books_account_progress SET state=json_patch(state,?),revision=revision+1,updated_at=CURRENT_TIMESTAMP
          WHERE uid=? AND book_id=? AND revision=? RETURNING state,revision`, patch, identity.uid, id, body.revision).first();
  } catch (error) {
    if (error.message.includes('CHECK constraint failed')) reject(413, 'Book progress exceeds its storage limit');
    throw error;
  }
  if (!row) reject(409, 'Progress changed on another device');
  await recordBookActivity(query, id, identity.uid, progressActivity(validated, body.mode === 'offline'));
  return reply({ progress: JSON.parse(row.state), revision: row.revision });
}
