const events = {
  visit: ['page_view'],
  search: ['search_query'],
  result: ['mock_complete', 'quiz_complete', 'mock_result_verified', 'quiz_result_verified'],
  file_read: ['file_read'],
  book_read: ['book_read'],
  blog_view: ['blog_view']
};
const allowed = Object.values(events).flat();
const scope = names => 'event_type IN (' + names.map(() => '?').join(',') + ')';
const integer = value => (typeof value === 'number' || typeof value === 'string' && /^\d+$/.test(value)) &&
  Number.isSafeInteger(Number(value)) && Number(value) >= 0;

export const readingSchema = 'reading_v1';

export async function listActivityExclusions(db) {
  const { results } = await db.prepare(`SELECT e.user_id AS uid, e.excluded_at AS excludedAt,
      COALESCE(p.display_name, p.name) AS name, p.email
    FROM sub_activity_exclusions e LEFT JOIN sub_customer_profiles p ON p.user_id=e.user_id
    WHERE e.resumed_at IS NULL ORDER BY e.excluded_at DESC,e.id DESC`).all();
  return results;
}

export async function isActivityExcluded(db, uid) {
  return Boolean(await db.prepare('SELECT 1 FROM sub_activity_exclusions WHERE user_id=? AND resumed_at IS NULL').bind(uid).first());
}

export async function setActivityExclusion(db, { uid, excluded }, now) {
  if (typeof uid !== 'string' || !uid || uid.length > 128 || /[\x00-\x1f\x7f]/.test(uid) ||
      typeof excluded !== 'boolean') return null;
  const update = excluded
    ? db.prepare('INSERT INTO sub_activity_exclusions (user_id,excluded_at) VALUES (?,?) ON CONFLICT DO NOTHING').bind(uid, now)
    : db.prepare('UPDATE sub_activity_exclusions SET resumed_at=MAX(excluded_at,?) WHERE user_id=? AND resumed_at IS NULL').bind(now, uid);
  const { meta } = await update.run();
  return { changed: Number(meta.changes) > 0 };
}

export function readingEvent(event, now) {
  const type = event.resource_type;
  if (!(type === 'book' && event.event_type === 'book_read' || type === 'file' && event.event_type === 'file_read') ||
      typeof event.event_id !== 'string' || !/^reading_[a-z0-9_-]{16,100}$/i.test(event.event_id) ||
      typeof event.session_id !== 'string' || !event.session_id || event.session_id.length > 120 ||
      typeof event.resource_id !== 'string' || !event.resource_id || event.resource_id.length > 160) return null;
  const { opened_at_ms: openedAt, updated_at_ms: updatedAt, closed_at_ms: closedAt, duration_ms: durationMs,
    page_path: path, reading_mode: mode } = event.metadata || {};
  if (![openedAt, updatedAt, durationMs].every(Number.isSafeInteger) ||
      openedAt < 0 || updatedAt < now - 30 * 86400000 || updatedAt > now + 300000 || updatedAt < openedAt ||
      durationMs < 0 || durationMs > updatedAt - openedAt || (closedAt !== null && closedAt !== updatedAt)) return null;
  return {
    opened_at_ms: openedAt, updated_at_ms: updatedAt, closed_at_ms: closedAt, duration_ms: durationMs,
    time_spent: Math.floor(durationMs / 1000),
    page_path: typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path.slice(0, 500) : '',
    reading_mode: mode === 'preview' || mode === 'offline' ? mode : 'full'
  };
}

// Keep the opening timestamp and row identity fixed for activity pagination.
// A late checkpoint may not reopen or shorten a completed session.
export const updateReadingEvent = `ON CONFLICT(event_key) DO UPDATE SET metadata=excluded.metadata
  WHERE sub_activity_events.schema_version='reading_v1'
    AND sub_activity_events.user_id IS excluded.user_id
    AND sub_activity_events.session_id=excluded.session_id
    AND sub_activity_events.event_type=excluded.event_type
    AND sub_activity_events.resource_type=excluded.resource_type
    AND sub_activity_events.resource_id=excluded.resource_id
    AND json_extract(sub_activity_events.metadata,'$.opened_at_ms')=json_extract(excluded.metadata,'$.opened_at_ms')
    AND json_extract(sub_activity_events.metadata,'$.closed_at_ms') IS NULL
    AND json_extract(sub_activity_events.metadata,'$.updated_at_ms')<=json_extract(excluded.metadata,'$.updated_at_ms')
    AND json_extract(sub_activity_events.metadata,'$.duration_ms')<=json_extract(excluded.metadata,'$.duration_ms')
    AND sub_activity_events.metadata<>excluded.metadata
  RETURNING id`;

function filter(input) {
  const { kind = '', uid = '', from = '', to = '', auth = '', q = '' } = input;
  if ((kind && !Object.hasOwn(events, kind)) || !['', 'guest', 'signed-in'].includes(auth) ||
      typeof uid !== 'string' || uid.length > 128 || typeof q !== 'string' || q.length > 120 ||
      (from !== '' && !integer(from)) || (to !== '' && !integer(to)) ||
      (from !== '' && to !== '' && Number(from) > Number(to))) return null;
  const values = [...(kind ? events[kind] : allowed)];
  const conditions = [scope(values)];
  if (uid) { conditions.push('user_id=?'); values.push(uid); }
  if (auth) conditions.push(auth === 'guest' ? 'user_id IS NULL' : 'user_id IS NOT NULL');
  if (from !== '') { conditions.push('timestamp>=?'); values.push(Number(from)); }
  if (to !== '') { conditions.push('timestamp<=?'); values.push(Number(to)); }
  if (q) {
    conditions.push("instr(lower(COALESCE(resource_name,'')||' '||COALESCE(resource_id,'')||' '||COALESCE(user_name,'')||' '||COALESCE(user_id,'')||' '||CASE WHEN json_valid(metadata) THEN COALESCE(json_extract(metadata,'$.page_path'),'') ELSE '' END),lower(?))>0");
    values.push(q);
  }
  return { condition: conditions.join(' AND '), values, narrowed: Boolean(kind || uid || auth || q || from !== '' || to !== '') };
}

export async function activityPage(db, input) {
  const selection = filter(input);
  const { snapshot, before, beforeId } = input;
  if (!selection || (snapshot != null && !integer(snapshot)) ||
      (before != null && (!integer(before) || !integer(beforeId)))) return null;
  const watermark = snapshot == null
    ? (await db.prepare('SELECT COALESCE(MAX(rowid),0) AS value FROM sub_activity_events').first()).value
    : Number(snapshot);
  const base = selection.condition + ' AND rowid<=?';
  const args = [...selection.values, watermark];
  const cursor = before == null ? '' : ' AND (timestamp,rowid)<(?,?)';
  const [count, data] = await Promise.all([
    before == null ? db.prepare('SELECT COUNT(*) AS total FROM sub_activity_events WHERE ' + base).bind(...args).first() : null,
    db.prepare('SELECT rowid AS cursor,id,event_type,schema_version,user_id,user_name,resource_type,resource_id,resource_name,metadata,timestamp FROM sub_activity_events WHERE '
      + base + cursor + ' ORDER BY timestamp DESC,rowid DESC LIMIT 51')
      .bind(...args, ...(before == null ? [] : [Number(before), Number(beforeId)])).all()
  ]);
  const items = data.results.slice(0, 50).map(row => {
    let detail;
    try { detail = JSON.parse(row.metadata) || {}; } catch { detail = {}; }
    const bookPath = row.resource_type === 'book' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.resource_id || '') ? '/books/' + row.resource_id : '';
    const reading = row.schema_version === readingSchema && Number.isSafeInteger(detail.opened_at_ms) ? {
      openedAt: detail.opened_at_ms, closedAt: detail.closed_at_ms, durationMs: detail.duration_ms,
      updatedAt: detail.updated_at_ms, mode: detail.reading_mode
    } : null;
    return {
      id: row.id, cursor: row.cursor, kind: Object.keys(events).find(key => events[key].includes(row.event_type)),
      createdAt: row.timestamp, userId: row.user_id, name: row.user_name, guest: !row.user_id,
      path: detail.page_path || bookPath || (row.resource_type === 'mock' ? '/mock-test-results' : row.resource_type === 'quiz' ? '/quiz-results' : ''),
      detail: detail.search_query || row.resource_name || row.resource_id || detail.page_title || '',
      value: reading ? null : detail.result_count ?? detail.time_spent ?? null,
      ...(reading ? { reading } : {}),
      score: Number.isFinite(detail.score) ? { score: detail.score, maxMarks: detail.max_marks } : null
    };
  });
  const last = items.at(-1);
  return { items, total: count?.total, snapshot: watermark, next: data.results.length > 50 ? { before: last.createdAt, beforeId: last.cursor } : null };
}

export async function deleteActivity(db, input) {
  const { id, filters, snapshot, confirm } = input;
  if (id != null) {
    if (typeof id !== 'string' || !/^evt_[a-z0-9_-]{1,100}$/i.test(id)) return null;
    const result = await db.prepare('DELETE FROM sub_activity_events WHERE id=? AND ' + scope(allowed))
      .bind(id, ...allowed).run();
    return { deleted: result.meta.changes };
  }
  if (confirm !== 'DELETE' || !filters || !integer(snapshot)) return null;
  const selection = filter(filters);
  if (!selection?.narrowed) return null;
  const result = await db.prepare('DELETE FROM sub_activity_events WHERE ' + selection.condition + ' AND rowid<=?')
    .bind(...selection.values, Number(snapshot)).run();
  return { deleted: result.meta.changes };
}
