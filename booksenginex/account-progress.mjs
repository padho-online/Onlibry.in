const validId = /^[a-zA-Z0-9_-]{1,80}$/;
const validBookId = /^[a-f0-9-]{36}$/i;
const maps = ['viewed','completed','bookmarks','difficult','notes','questions'];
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
  if ('last' in input || maps.some(field => field in input)) {
    for (const unit of book.units) for (const topic of unit.topics) {
      topics.set(topic.id, unit.id);
      for (const block of topic.blocks) if (['question', 'mcq'].includes(block.type)) questions.add(block.id);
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
    const allowed = ['difficult','questions'].includes(field) ? questions : topics;
    const entries = Object.entries(input[field]);
    count += entries.length;
    if (count > 150) reject(422, 'Too many progress updates');
    patch[field] = Object.fromEntries(entries.map(([id, value]) => {
      if (!validId.test(id) || (value !== null && !allowed.has(id))) reject(422, 'Unknown progress location');
      if (value !== null && (field === 'notes' ? typeof value !== 'string' || value.length > 4000 : value !== true)) {
        reject(422, 'Invalid value for ' + field);
      }
      return [id, value];
    }));
  }
  return patch;
}

export async function accountProgressRoute({ action, url, query, body, identity, reject, reply }) {
  if (action === 'my-books') {
    const after = url.searchParams.get('after') || '';
    const before = url.searchParams.get('before') || '';
    if ((after && !validBookId.test(after)) || (before && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(before)) || Boolean(after) !== Boolean(before)) {
      reject(400, 'Invalid saved books cursor');
    }
    const { results } = await query(`SELECT b.id,b.slug,v.title,p.updated_at FROM books_account_progress p
      JOIN books_catalog b ON b.id=p.book_id JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
      WHERE p.uid=? AND json_extract(p.state,'$.saved')=1 AND (p.updated_at < ? OR (p.updated_at=? AND p.book_id>?))
      AND b.status='published' AND b.reading_access='free' ORDER BY p.updated_at DESC,p.book_id LIMIT 25`,
      identity.uid, before || '9999-12-31 23:59:59', before || '9999-12-31 23:59:59', after).all();
    const books = results.slice(0, 24);
    const last = books.at(-1);
    return reply({ books, next: results.length > 24 ? { after: last.id, before: last.updated_at } : null });
  }
  const id = body?.id ?? url.searchParams.get('id');
  if (typeof id !== 'string' || !validBookId.test(id)) reject(400, 'Invalid book ID');
  const book = await query(`SELECT v.content FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    WHERE b.id=? AND b.status='published' AND b.reading_access='free'`, id).first();
  if (!book) reject(404, 'Book not found');
  const lookup = () => query('SELECT state,revision FROM books_account_progress WHERE uid=? AND book_id=?', identity.uid, id).first();
  if (action === 'progress-get') {
    const row = await lookup();
    return reply({ progress: row ? JSON.parse(row.state) : {}, revision: row?.revision ?? 0 });
  }
  if (!Number.isSafeInteger(body.revision) || body.revision < 0) reject(422, 'Invalid progress revision');
  const patch = JSON.stringify(progressPatch(body.patch, JSON.parse(book.content), reject));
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
  return reply({ progress: JSON.parse(row.state), revision: row.revision });
}
