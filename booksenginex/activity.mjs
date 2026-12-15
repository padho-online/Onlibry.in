export const bookActivityLabels = {
  book_open: 'Book opens', topic_read: 'Topics read', completed: 'Topics completed',
  questions: 'Questions completed', bookmarks: 'Bookmarks added', study: 'Study interactions',
  pdf_ready: 'PDF versions prepared', pdf_download: 'PDF downloads', offline_copy: 'Offline copies',
  offline_sync: 'Offline syncs', issue_report: 'Topics reported',
};

export async function recordBookActivity(query, bookId, uid, events) {
  if (!uid || !events.length) return;
  try {
    const day = new Date().toISOString().slice(0,10);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([bookId, day, uid])));
    const actor = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    await query(`INSERT INTO books_activity_events(book_id,day,kind,actor,location)
      SELECT ?,?,json_extract(value,'$[0]'),?,json_extract(value,'$[1]') FROM json_each(?) WHERE 1
      ON CONFLICT DO NOTHING`, bookId, day, actor, JSON.stringify(events)).run();
  } catch (error) {
    console.warn('Books activity write failed', error.name);
  }
}

export function progressActivity(patch, offline) {
  const events = [];
  for (const field of ['completed','questions','bookmarks','difficult','questionBookmarks','notes','anchoredNotes','highlights']) {
    for (const [id, value] of Object.entries(patch[field] ?? {})) {
      if (value === null) continue;
      const kind = ['difficult','notes','anchoredNotes','highlights'].includes(field) ? 'study' : field;
      events.push([kind, id]);
    }
  }
  if (offline && Object.keys(patch).length) events.push(['offline_sync', '']);
  return events;
}

export async function bookActivitySummary(query, id) {
  const { results } = await query(`SELECT kind,SUM(total) AS total FROM books_activity_daily
    WHERE book_id=? AND day>=date('now','-29 days') AND day<=date('now') GROUP BY kind`, id).all();
  return Object.fromEntries(results.map(row => [row.kind, row.total]));
}
