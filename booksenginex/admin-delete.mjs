const commerce = `(
  EXISTS (SELECT 1 FROM sub_purchase_reservations WHERE resource_type='book' AND resource_id=b.id)
  OR EXISTS (SELECT 1 FROM sub_orders WHERE item_type='individual' AND item_id='book:'||b.id)
  OR (b.published_version IS NOT NULL AND EXISTS (SELECT 1 FROM sub_orders o, json_each(o.snapshot,'$.items') item
    WHERE o.item_type='individual' AND o.item_id LIKE 'cart:%'
      AND json_extract(item.value,'$.type')='book' AND json_extract(item.value,'$.id')=b.id))
  OR (b.published_version IS NOT NULL AND EXISTS (
    SELECT 1 FROM sub_entitlement_rules r WHERE r.book_permissions>0 AND (
      EXISTS (SELECT 1 FROM json_each(r.conditions) c, json_each(c.value,'$.values') v
        WHERE json_extract(c.value,'$.field')='book_id' AND v.value=b.id)
      OR (r.status='active' AND (r.expires_at IS NULL OR r.expires_at>?2)
        AND NOT (r.condition_operator='AND' AND EXISTS (SELECT 1 FROM json_each(r.conditions) c
          WHERE json_extract(c.value,'$.field')='book_id'
            AND json_extract(c.value,'$.operator') IN ('equals','in')
            AND NOT EXISTS (SELECT 1 FROM json_each(c.value,'$.values') v WHERE lower(v.value)=lower(b.id)))))
    )
  ))
)`;
const activePdf = "EXISTS (SELECT 1 FROM books_pdf_jobs WHERE book_id=b.id AND state='rendering' AND due_at>?2)";
const readerData = 'EXISTS (SELECT 1 FROM books_account_progress WHERE book_id=b.id)';

export async function bookDeletion({ action, book, body, query, db, reply, reject }) {
  const { id, slug, title, revision, status, content } = book;
  const now = Date.now();
  if (action === 'delete-impact') {
    const impact = await query(`SELECT ${commerce} AS commercial, ${activePdf} AS rendering, ${readerData} AS readerData,
      (SELECT count(*) FROM books_versions WHERE book_id=b.id) AS versions,
      (SELECT count(*) FROM books_pdf_jobs WHERE book_id=b.id AND state='ready') AS pdfs
      FROM books_catalog b WHERE id=?1`, id, now).first();
    if (!impact) reject(404, 'Book not found');
    return reply({ ...impact, id, slug, title, revision, status,
      units: content.units.length, topics: content.units.reduce((total, unit) => total + unit.topics.length, 0),
      questions: content.units.reduce((total, unit) => total + unit.topics.reduce((count, topic) =>
        count + topic.blocks.filter(block => ['question', 'mcq'].includes(block.type)).length, 0), 0),
    });
  }
  if (body.confirmation !== slug) reject(422, 'Enter the exact book slug to confirm deletion');
  // Each statement rechecks the same book, revision and dependencies within one D1 transaction.
  // Never delete storage shared by multiple books, or any SubscriptionX record.
  const eligible = `EXISTS (SELECT 1 FROM books_catalog b WHERE b.id=?1 AND b.revision=?3
    AND b.status<>'published' AND NOT ${commerce} AND NOT ${activePdf} AND NOT ${readerData})`;
  const tables = ['books_pdf_jobs', 'books_collection_refs', 'books_media_refs', 'books_cover_refs',
    'books_activity_events', 'books_activity_daily', 'books_discovery', 'books_versions'];
  const results = await db.batch([
    ...tables.map(table => query(`DELETE FROM ${table} WHERE book_id=?1 AND ${eligible}`, id, now, revision)),
    query(`DELETE FROM books_catalog WHERE id=?1 AND ${eligible}`, id, now, revision),
  ]);
  if (!results.at(-1).meta.changes) reject(409, 'This book changed or has protected dependencies. Refresh the deletion review.');
  return reply({ deleted: true });
}
