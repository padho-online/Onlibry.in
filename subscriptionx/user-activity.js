const events = {
  visit: ['page_view'],
  search: ['search_query'],
  result: ['mock_complete', 'quiz_complete', 'mock_result_verified', 'quiz_result_verified'],
  file_read: ['file_read'],
  book_read: ['book_read']
};
const allowed = Object.values(events).flat();
const scope = names => 'event_type IN (' + names.map(() => '?').join(',') + ')';
const integer = value => (typeof value === 'number' || typeof value === 'string' && /^\d+$/.test(value)) &&
  Number.isSafeInteger(Number(value)) && Number(value) >= 0;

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
    db.prepare('SELECT rowid AS cursor,id,event_type,user_id,user_name,resource_type,resource_id,resource_name,metadata,timestamp FROM sub_activity_events WHERE '
      + base + cursor + ' ORDER BY timestamp DESC,rowid DESC LIMIT 51')
      .bind(...args, ...(before == null ? [] : [Number(before), Number(beforeId)])).all()
  ]);
  const items = data.results.slice(0, 50).map(row => {
    let detail;
    try { detail = JSON.parse(row.metadata) || {}; } catch { detail = {}; }
    const bookPath = row.resource_type === 'book' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.resource_id || '') ? '/books/' + row.resource_id : '';
    return {
      id: row.id, cursor: row.cursor, kind: Object.keys(events).find(key => events[key].includes(row.event_type)),
      createdAt: row.timestamp, userId: row.user_id, name: row.user_name, guest: !row.user_id,
      path: detail.page_path || bookPath || (row.resource_type === 'mock' ? '/mock-test-results' : row.resource_type === 'quiz' ? '/quiz-results' : ''),
      detail: detail.search_query || row.resource_name || row.resource_id || detail.page_title || '',
      value: detail.result_count ?? detail.time_spent ?? null,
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
