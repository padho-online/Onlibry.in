export async function reportBookIssue({ book, topic, identity, message, query }) {
  const stamp = new TextEncoder().encode(JSON.stringify([identity.uid,book.id,book.version,topic.id,message]));
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', stamp)), byte => byte.toString(16).padStart(2,'0')).join('');
  const key = 'book-report:' + id;
  const now = Date.now();
  const inserted = await query(`INSERT INTO sub_admin_inbox
    (kind,actor_key,user_id,title,message,feedback_type,submission_key,created_at)
    SELECT 'feedback',?,?,?,?, 'book_issue',?,?
    WHERE (SELECT COUNT(*) FROM sub_admin_inbox WHERE actor_key=? AND feedback_type='book_issue' AND created_at>=?) < 5
    ON CONFLICT(submission_key) DO NOTHING`,
    identity.uid, identity.uid, book.title, `${book.slug} / v${book.version} / ${topic.title}\n\n${message}`, key, now,
    identity.uid, now - 86400000).run();
  return inserted.meta.changes > 0 || Boolean(await query('SELECT 1 FROM sub_admin_inbox WHERE submission_key=?', key).first());
}
