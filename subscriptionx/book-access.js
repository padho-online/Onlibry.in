import { bookPurchasePrice, hasBookPermission } from '../booksenginex/permissions.mjs';

export function publishedBook(db, id) {
  return db.prepare(`SELECT b.id,b.slug,b.reading_access,b.sale_price_paise,b.purchase_permissions,v.title,v.category,v.version,v.metadata
    FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
    WHERE b.id=? AND b.status='published'`).bind(id).first();
}

export async function evaluateBookAccess(db, { book, userId, generation, scopeMatches, conditionMatches, now = Date.now() }) {
  const { subject, subcategory, tags, year, course, university, examination, language } = JSON.parse(book.metadata);
  const resource = {
    type: 'book', id: book.id, title: book.title, category: book.category, subject, subcategory, tags, year,
    course, university, examination, language,
    free: book.reading_access === 'free',
  };
  const fromJson = value => {
    try { return JSON.parse(value) ?? []; }
    catch { return []; }
  };
  const expiry = key => {
    const matches = grants.filter(key);
    if (!matches.length) return { allowed: false, expiresAt: null };
    return { allowed: true, expiresAt: matches.some(row => row.expires_at === null)
      ? null : Math.max(...matches.map(row => row.expires_at)) };
  };
  let grants = [];
  if (userId) {
    const { results } = await db.prepare(`SELECT resource_type,resource_id,excluded_content,0 AS book_permissions,ad_free,expires_at,
      NULL AS conditions,NULL AS condition_operator FROM sub_entitlements
      WHERE user_id=?1 AND generation=?2 AND status='active' AND starts_at<=?3 AND (expires_at IS NULL OR expires_at>?3)
        AND ad_free=1 AND resource_type IN ('all_website','ad_free')
      UNION ALL
      SELECT NULL,NULL,excluded_content,book_permissions,ad_free,expires_at,conditions,condition_operator FROM sub_entitlement_rules
      WHERE user_id=?1 AND generation=?2 AND status='active' AND starts_at<=?3 AND (expires_at IS NULL OR expires_at>?3)
        AND book_permissions IS NOT NULL`).bind(userId, generation, now).all();
    grants = results.filter(row => {
      if (scopeMatches(resource, fromJson(row.excluded_content))) return false;
      if (row.conditions !== null) return conditionMatches(fromJson(row.conditions), row.condition_operator, resource);
      return row.resource_type !== 'ad_free' || row.resource_id === '*' || scopeMatches(resource, fromJson(row.resource_id));
    });
  }
  const capability = key => expiry(row => hasBookPermission(row.book_permissions, key));
  const read = resource.free ? { allowed: true, expiresAt: null } : capability('read');
  const reason = read.allowed ? (resource.free ? 'free_content' : 'active_entitlement')
    : (userId ? 'subscription_required' : 'login_required');
  return { allowed: read.allowed, reason, expiresAt: read.expiresAt, read, pdf: capability('pdf'),
    offline: capability('offline'), ads: expiry(row => row.ad_free === 1), pricePaise: bookPurchasePrice(book),
    version: book.version, readingAccess: book.reading_access };
}
